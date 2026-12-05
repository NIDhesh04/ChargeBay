package com.chargebay.ocpp;

import com.chargebay.api.Contracts.*;
import com.fasterxml.jackson.databind.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;

@Testcontainers
@org.springframework.test.annotation.DirtiesContext
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "chargebay.simulator.enabled=false")
@ActiveProfiles("demo")
@org.springframework.context.annotation.Import(GatewayTest.Events.class)
class GatewayTest {
    @Container static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url",postgres::getJdbcUrl);
        registry.add("spring.datasource.username",postgres::getUsername);
        registry.add("spring.datasource.password",postgres::getPassword);
    }

    static class Events {
        final Queue<OcppFrame> frames = new ConcurrentLinkedQueue<>();
        @EventListener void record(OcppFrameEvent event) { frames.add(event.data()); }
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired ObjectMapper mapper;
    @Autowired Commands commands;
    @Autowired Events events;
    @Autowired Maintenance maintenance;
    @Autowired LoadManager manager;
    @Autowired Reconciliation recovery;
    @Autowired com.chargebay.resilience.Uptime uptime;

    int start(Client cp,String tag,String timestamp) throws Exception {
        cp.available();
        int tx = cp.call("StartTransaction",Map.of("connectorId",1,"idTag",tag,"meterStart",100,
                "timestamp",timestamp)).get("transactionId").intValue();
        assertThat(tx).isPositive();
        return tx;
    }

    UUID session(int tx) {
        return db.queryForObject("select id from charging_sessions where ocpp_transaction_id=?",UUID.class,tx);
    }

    HttpResponse<byte[]> request(String method,String route,String token) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+route))
                .header("Authorization","Bearer "+token).method(method,HttpRequest.BodyPublishers.noBody())
                .build(),HttpResponse.BodyHandlers.ofByteArray());
    }

    @Test void peakToOvernightBillingAndStatements() throws Exception {
        try (var cp = new Client("GGM-AC-02")) {
            int tx = start(cp,tag,"2026-12-05T16:00:00Z"); // 21:30 IST
            cp.call("StatusNotification",Map.of("connectorId",1,"status","Finishing","errorCode","NoError",
                    "timestamp","2026-12-05T17:10:00Z"));
            cp.call("StatusNotification",Map.of("connectorId",1,"status","Available","errorCode","NoError",
                    "timestamp","2026-12-05T17:45:00Z"));
            cp.call("StopTransaction",Map.of("transactionId",tx,"meterStop",9100,"timestamp","2026-12-05T17:30:00Z"));
            var id = session(tx);
            var row = db.queryForMap("select * from invoices where session_id=?",id);
            assertThat(row.get("idle_minutes")).isEqualTo(5);
            assertThat(db.queryForList("""
                    select slab||':'||energy_kwh::text from invoice_lines where invoice_id=? order by slab
                    """,String.class,row.get("id"))).containsExactly("OFF_PEAK:6.0000","PEAK:3.0000");
            String url = "/fleets/"+row.get("fleet_id")+"/invoices/"+row.get("cycle")+"/";
            String jwt = login("manager");
            var csv = request("GET",url+"csv",jwt);
            assertThat(csv.statusCode()).isEqualTo(200);
            assertThat(new String(csv.body(),java.nio.charset.StandardCharsets.UTF_8))
                    .contains("9.000,114.00,10.00,11.16,11.16,146.32\r\n");
            var pdf = request("GET",url+"pdf",jwt);
            assertThat(pdf.statusCode()).isEqualTo(200);
            var reader = new org.openpdf.text.pdf.PdfReader(pdf.body());
            assertThat(reader.getNumberOfPages()).isPositive();
            reader.close();
            assertThat(request("GET",url+"pdf",login("manager2")).statusCode()).isEqualTo(403);
        }
    }

    @Test void orphanClosureIsScopedAndIrreversible() throws Exception {
        try (var cp = new Client("MNS-AC-01")) {
            int tx = start(cp,"NCR-1046","2026-12-05T06:00:00Z");
            cp.call("MeterValues",Map.of("connectorId",1,"transactionId",tx,"meterValue",
                    List.of(Map.of("timestamp","2026-12-05T06:10:00Z","sampledValue",List.of(Map.of("value","1100"))))));
            UUID id = session(tx);
            db.update("update chargers set last_heartbeat_at=now()-interval '91 seconds' where charge_point_id='MNS-AC-01'");
            maintenance.heartbeatWatchdog();
            assertThat(db.queryForObject("select status from chargers where charge_point_id='MNS-AC-01'",String.class)).isEqualTo("OFFLINE");
            recovery.reconcile(id,true);
            assertThat(db.queryForObject("select status from charging_sessions where id=?",String.class,id)).isEqualTo("ORPHANED");
            String route = "/sessions/"+id+"/reconcile";
            assertThat(request("POST",route,login("manager2")).statusCode()).isEqualTo(403);
            var admin = login("admin");
            var reply = request("POST",route,admin);
            assertThat(reply.statusCode()).isEqualTo(200);
            var detail = mapper.readValue(reply.body(),SessionDetail.class);
            assertThat(detail.status()).isEqualTo(SessionStatus.RECONCILED);
            assertThat(detail.energyKwh()).isEqualTo("1.000");
            assertThat(detail.meterReadings().getLast().meterWh()).isEqualTo(1100L);
            cp.call("StopTransaction",Map.of("transactionId",tx,"meterStop",3100,"timestamp","2026-12-05T06:20:00Z"));
            assertThat(mapper.readValue(request("POST",route,admin).body(),SessionDetail.class)).isEqualTo(detail);

            int next = start(cp,"NCR-1046","2026-12-06T06:00:00Z");
            db.update("update chargers set last_heartbeat_at=now()-interval '20 minutes' where charge_point_id='MNS-AC-01'");
            maintenance.heartbeatWatchdog();
            db.update("update chargers set offline_since=now()-interval '15 minutes' where charge_point_id='MNS-AC-01'");
            new OrphanPolicy(db,recovery).closeExpired();
            assertThat(recovery.reconcile(session(next),false).energyKwh()).isEqualTo("0.000");
        }
    }

    @Test void uptimeClipsBoundariesAndWeightsKnownTime() {
        var site = UUID.randomUUID();
        db.update("insert into sites (id,name,city,sanctioned_limit_kw) values (?,'SLA','Delhi',200)",site);
        var a=UUID.randomUUID();
        var b=UUID.randomUUID();
        for (var id : List.of(a,b))
            db.update("insert into chargers(id,site_id,charge_point_id,charger_type,max_kw,status) values (?,?,?,'AC',22,'OFFLINE')",
                    id,site,id.toString());
        var lo = java.time.Instant.parse("2025-01-01T00:00:00Z");
        var hi = lo.plusSeconds(100);
        assertThat(uptime.site(site,lo,hi)).isNull();
        String insert="insert into charger_uptime_events(charger_id,new_status,changed_at) values (?,?,?)";
        db.update(insert,a,"RESERVED",java.sql.Timestamp.from(lo.minusSeconds(20)));
        db.update(insert,a,"FAULTED",java.sql.Timestamp.from(lo.plusSeconds(40)));
        db.update(insert,a,"OFFLINE",java.sql.Timestamp.from(lo.plusSeconds(40)));
        db.update(insert,a,"AVAILABLE",java.sql.Timestamp.from(hi));
        db.update(insert,b,"SUSPENDED_EVSE",java.sql.Timestamp.from(lo.plusSeconds(50)));
        assertThat(uptime.charger(a,lo,hi)).isEqualByComparingTo("40");
        assertThat(uptime.charger(b,lo,hi)).isEqualByComparingTo("100");
        assertThat(uptime.site(site,lo,hi)).isEqualByComparingTo("60");
        assertThat(com.chargebay.resilience.Uptime.downtime(uptime.site(site,lo,hi))).isEqualByComparingTo("40");
    }

    int watts(JsonNode command) {
        return command.at("/3/csChargingProfiles/chargingSchedule/chargingSchedulePeriod/0/limit").intValue();
    }

    @Test void gridPauseRequiresConfirmationAndResumesAfterHold() throws Exception {
        UUID site=UUID.fromString("10000000-0000-4000-8000-000000000001");
        try (var dc=new Client("GGM-DC-02"); var ac=new Client("GGM-AC-03")) {
            int dcTx=start(dc,tag,"2026-12-05T06:00:00Z");
            int acTx=start(ac,"NCR-1046","2026-12-05T06:00:00Z");
            db.update("update sites set sanctioned_limit_kw=15 where id=?",site);
            var pause=ac.command("SetChargingProfile");
            assertThat(watts(pause)).isZero();
            ac.reply(pause,"Accepted");
            assertThat(manager.load(site).pausedConnectors()).isEmpty();
            ac.call("StatusNotification",Map.of("connectorId",1,"errorCode","NoError","status","SuspendedEVSE",
                    "timestamp","2026-12-05T06:01:00Z"));
            var throttle=dc.command("SetChargingProfile");
            assertThat(watts(throttle)).isEqualTo(13500);
            dc.reply(throttle,"Accepted");
            var load=mapper.readValue(request("GET","/sites/"+site+"/load",login("manager")).body(),Load.class);
            assertThat(load.pausedConnectors()).hasSize(1);
            assertThat(load.pausedConnectors().getFirst().pausedByLoadManager()).isTrue();
            assertThat(db.queryForObject("select status from charging_sessions where id=?",String.class,session(acTx))).isEqualTo("ACTIVE");
            ac.call("StatusNotification",Map.of("connectorId",1,"errorCode","NoError","status","Finishing",
                    "timestamp","2026-12-05T06:02:00Z"));
            ac.call("StatusNotification",Map.of("connectorId",1,"errorCode","NoError","status","SuspendedEVSE",
                    "timestamp","2026-12-05T06:25:00Z"));

            // Advance persisted timers without holding a socket open for a full minute.
            db.update("update charging_sessions set paused_at=now()-interval '61 seconds',profile_sent_at=now()-interval '61 seconds' where id=?",session(acTx));
            db.update("update sites set sanctioned_limit_kw=30 where id=?",site);
            var rejected=ac.command("SetChargingProfile");
            ac.reply(rejected,"Rejected");
            await().untilAsserted(() -> assertThat(db.queryForObject(
                    "select pending_watts is null and paused_by_load_manager from charging_sessions where id=?",
                    Boolean.class,session(acTx))).isTrue());
            db.update("update charging_sessions set profile_sent_at=now()-interval '11 seconds' where id=?",session(acTx));
            var resume=ac.command("SetChargingProfile");
            assertThat(watts(resume)).isEqualTo(13500);
            ac.reply(resume,"Accepted");
            ac.call("StatusNotification",Map.of("connectorId",1,"errorCode","NoError","status","Charging",
                    "timestamp","2026-12-05T06:30:00Z"));
            await().untilAsserted(() -> assertThat(db.queryForObject("select paused_by_load_manager from charging_sessions where id=?",
                    Boolean.class,session(acTx))).isFalse());
            assertThat(manager.load(site).pausedConnectors()).isEmpty();
            ac.call("StopTransaction",Map.of("transactionId",acTx,"timestamp","2026-12-05T07:00:00Z","meterStop",100));
            dc.call("StopTransaction",Map.of("transactionId",dcTx,"timestamp","2026-12-05T07:00:00Z","meterStop",100));
            assertThat(db.queryForObject("select idle_minutes from invoices where session_id=?",Integer.class,session(acTx))).isZero();
        } finally {
            db.update("update sites set sanctioned_limit_kw=200 where id=?",site);
        }
    }
    static final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
    static final UUID charger = UUID.fromString("10000000-0000-4000-8000-000000000002");
    static final UUID car = UUID.fromString("10000000-0000-4000-8000-000000000003");
    static final String path = "/chargers/"+charger+"/";
    static final String tag = "NCR-1042";

    URI uri(String point) { return URI.create("ws://localhost:"+port+"/ocpp/"+point); }

    class Client implements WebSocket.Listener, AutoCloseable {
        final BlockingQueue<String> incoming = new LinkedBlockingQueue<>();
        final StringBuilder buffer = new StringBuilder();
        final WebSocket socket;

        Client(String point) {
            socket = http.newWebSocketBuilder().subprotocols("ocpp1.6").buildAsync(uri(point),this).join();
            assertThat(socket.getSubprotocol()).isEqualTo("ocpp1.6");
        }
        public CompletionStage<?> onText(WebSocket ws,CharSequence chunk,boolean last) {
            buffer.append(chunk);
            if (last) {
                incoming.add(buffer.toString());
                buffer.setLength(0);
            }
            ws.request(1);
            return null;
        }
        void send(Object frame) throws Exception { socket.sendText(mapper.writeValueAsString(frame),true).join(); }
        JsonNode next() throws Exception {
            var frame = incoming.poll(8,TimeUnit.SECONDS);
            assertThat(frame).as("next WebSocket frame").isNotNull();
            return mapper.readTree(frame);
        }
        JsonNode call(String action,Object payload) throws Exception {
            String id = UUID.randomUUID().toString();
            send(List.of(2,id,action,payload));
            var reply = next();
            assertThat(reply.get(0).intValue()).as(reply.toString()).isEqualTo(3);
            assertThat(reply.get(1).asText()).isEqualTo(id);
            return reply.get(2);
        }
        JsonNode command(String action) throws Exception {
            var request = next();
            assertThat(request.get(0).asInt()).isEqualTo(2);
            assertThat(request.get(2).asText()).isEqualTo(action);
            return request;
        }
        void reply(JsonNode command,String status) throws Exception {
            send(List.of(3,command.get(1),Map.of("status",status)));
        }
        void available() throws Exception {
            call("StatusNotification",Map.of("connectorId",1,"status","Available","errorCode","NoError"));
        }
        public void close() { socket.abort(); }
    }

    CompletableFuture<HttpResponse<String>> post(String url,String jwt,Object body) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+url))
                .timeout(Duration.ofSeconds(25)).header("Content-Type","application/json");
        if (jwt!=null) builder.header("Authorization","Bearer "+jwt);
        return http.sendAsync(builder.POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build(),HttpResponse.BodyHandlers.ofString());
    }
    String login(String name) throws Exception {
        var response = post("/auth/login",null,new LoginRequest(name+"@example.in","example-only")).join();
        return mapper.readTree(response.body()).get("accessToken").asText();
    }
    String state() { return db.queryForObject("select status from connectors where charger_id=?",String.class,charger); }

    @Test void upgradeGate() {
        for (var entry : Map.of("unknown",403,"GGM-DC-01",400).entrySet()) {
            var builder = http.newWebSocketBuilder();
            if (entry.getValue()==403) builder.subprotocols("ocpp1.6");
            var failure = catchThrowable(() -> builder.buildAsync(uri(entry.getKey()),new WebSocket.Listener() {}).join());
            assertThat(failure).hasCauseInstanceOf(WebSocketHandshakeException.class);
            assertThat(((WebSocketHandshakeException)failure.getCause()).getResponse().statusCode()).isEqualTo(entry.getValue());
        }
    }

    @Test void remoteStartRaceAndLifecycle() throws Exception {
        String jwt = login("asha");
        try (var cp = new Client("GGM-DC-01")) {
            assertThat(cp.call("BootNotification",Map.of("chargePointVendor","ChargeBay","chargePointModel","DC60"))
                    .get("interval").intValue()).isEqualTo(30);
            assertThat(cp.call("Heartbeat",Map.of()).has("currentTime")).isTrue();
            cp.available();
            assertThat(cp.call("Authorize",Map.of("idTag",tag)).at("/idTagInfo/status").asText()).isEqualTo("Accepted");
            cp.send(List.of(2,"bad","Heartbeat",List.of()));
            assertThat(cp.next().get(2).asText()).isEqualTo("FormationViolation");

            var body = new RemoteStartRequest(1,car);
            assertThat(post(path+"remote-start",login("manager2"),body).join().statusCode()).isEqualTo(403);
            var results = new ArrayList<CompletableFuture<HttpResponse<String>>>();
            for (int i=0;i<20;i++) results.add(post(path+"remote-start",jwt,body));
            var request = cp.command("RemoteStartTransaction");
            assertThat(request.at("/3/idTag").asText()).isEqualTo(tag);
            assertThat(state()).isEqualTo("RESERVING");
            cp.available();
            assertThat(state()).isEqualTo("RESERVING");
            cp.reply(request,"Accepted");
            var responses = results.stream().map(CompletableFuture::join).toList();
            assertThat(responses.stream().filter(r -> r.statusCode()==200).count()).isOne();
            assertThat(responses.stream().filter(r -> r.statusCode()==409 && r.body().contains("CONNECTOR_BUSY")).count()).isEqualTo(19);
            assertThat(db.queryForObject("select count(*) from charging_sessions where charger_id=?",Integer.class,charger)).isZero();

            var start = Map.of("connectorId",1,"idTag",tag,"meterStart",52000,"timestamp","2026-12-05T06:00:00Z");
            int tx = cp.call("StartTransaction",start).get("transactionId").asInt();
            assertThat(tx).isGreaterThanOrEqualTo(10000);
            assertThat(cp.call("StartTransaction",start).get("transactionId").asInt()).isEqualTo(tx);
            var session = db.queryForObject("select id from charging_sessions where charger_id=?",UUID.class,charger);
            cp.call("MeterValues",Map.of("connectorId",1,"transactionId",tx,"meterValue",
                    List.of(Map.of("timestamp","2026-12-05T06:05:00Z","sampledValue",List.of(
                            Map.of("value","57","unit","kWh"),
                            Map.of("measurand","Power.Active.Import","unit","W","value","60000"),
                            Map.of("measurand","SoC","unit","Percent","value","55"))))));
            var profile = CompletableFuture.supplyAsync(() -> commands.setChargingProfile(session,0));
            var frame = cp.command("SetChargingProfile");
            assertThat(frame.at("/3/csChargingProfiles/chargingSchedule/chargingSchedulePeriod/0/limit").intValue()).isZero();
            cp.reply(frame,"Accepted");
            assertThat(profile.join().result()).isEqualTo(CommandResult.Accepted);
            var remote = post(path+"remote-stop",jwt,new RemoteStopRequest(session));
            cp.reply(cp.command("RemoteStopTransaction"),"Accepted");
            assertThat(remote.join().statusCode()).isEqualTo(200);
            var stop = Map.of("transactionId",tx,"meterStop",62000,"timestamp","2026-12-05T06:10:00Z");
            for (int i=0;i<6;i++) assertThat(cp.call("StopTransaction",stop).at("/idTagInfo/status").asText()).isEqualTo("Accepted");
            assertThat(db.queryForList("select status from charging_sessions where charger_id=?",String.class,charger))
                    .containsExactly("COMPLETED");
            assertThat(db.queryForList("select kind from meter_readings where session_id=? order by ingestion_order",String.class,session))
                    .containsExactly("START","SAMPLE","STOP");
            assertThat(db.queryForObject("select power_kw from meter_readings where session_id=? and kind='SAMPLE'",Integer.class,session)).isEqualTo(60);
            assertThat(db.queryForObject("select total_inr from invoices where session_id=?",java.math.BigDecimal.class,session))
                    .isEqualByComparingTo("159.30");
            await().untilAsserted(() -> assertThat(events.frames).anyMatch(f -> "RemoteStartTransaction".equals(f.action())
                    && f.direction()==OcppDirection.INBOUND && f.latencyMs()!=null));
            assertThat(db.queryForObject("select count(*) from charger_uptime_events where charger_id=?",Integer.class,charger)).isPositive();
        }
    }

    @Test void rejectedAndTimedOutClaimsAreReleased() throws Exception {
        var admin = login("admin");
        try (var cp = new Client("GGM-DC-01"); var other = new Client("GGM-AC-01")) {
            cp.available();
            var body = new RemoteStartRequest(1,car);
            var rejected = post(path+"remote-start",admin,body);
            var request = cp.command("RemoteStartTransaction");
            other.reply(request,"Accepted");
            other.call("Heartbeat",Map.of());
            cp.reply(request,"Rejected");
            assertThat(rejected.join().statusCode()).isEqualTo(422);
            assertThat(state()).isEqualTo("AVAILABLE");
            var timeout = post(path+"remote-start",admin,body);
            cp.command("RemoteStartTransaction");
            assertThat(timeout.join().statusCode()).isEqualTo(504);
            assertThat(state()).isEqualTo("AVAILABLE");

            var reset = post(path+"commands/reset",admin,Map.of("type","Soft"));
            var cmd = cp.command("Reset");
            cp.send(List.of(4,cmd.get(1),"InternalError","failed",Map.of()));
            assertThat(reset.join().statusCode()).isEqualTo(502);
            var unlock = post(path+"commands/unlock",admin,Map.of("connectorNo",1));
            cp.reply(cp.command("UnlockConnector"),"Unlocked");
            assertThat(unlock.join().statusCode()).isEqualTo(200);

            var pending = post(path+"remote-start",admin,body);
            cp.reply(cp.command("RemoteStartTransaction"),"Accepted");
            assertThat(pending.join().statusCode()).isEqualTo(200);
            assertThat(cp.call("StartTransaction",Map.of("connectorId",1,"idTag","NCR-1043",
                    "meterStart",100,"timestamp","2026-12-05T06:00:00Z"))
                    .at("/idTagInfo/status").asText()).isEqualTo("Blocked");
            assertThat(state()).isEqualTo("RESERVING");
            db.update("update connectors set claim_expires_at=now()-interval '1 second' where charger_id=?",charger);
            maintenance.expireClaims();
            assertThat(state()).isEqualTo("AVAILABLE");
        }
    }

    @Test void delayedStopAfterReconnectSplitsShortSessionAtPeak() throws Exception {
        int tx;
        try (var cp = new Client("MNS-DC-01")) {
            cp.available();
            tx = cp.call("StartTransaction",Map.of("connectorId",1,"idTag","NCR-1046","meterStart",100,
                    "timestamp","2026-12-05T12:29:00Z")).get("transactionId").asInt();
        }
        db.update("update chargers set last_heartbeat_at=now()-interval '91 seconds' where charge_point_id='MNS-DC-01'");
        maintenance.heartbeatWatchdog();
        assertThat(db.queryForObject("select status from charging_sessions where ocpp_transaction_id=?",String.class,tx)).isEqualTo("ORPHANED");
        try (var cp = new Client("MNS-DC-01")) {
            cp.call("StopTransaction",Map.of("transactionId",tx,"meterStop",2100,"timestamp","2026-12-05T12:31:00Z"));
            assertThat(db.queryForObject("""
                    select energy_inr from invoices i join charging_sessions s on i.session_id=s.id
                    where ocpp_transaction_id=? and s.status='COMPLETED'
                    """,java.math.BigDecimal.class,tx)).isEqualByComparingTo("29.50");
        }
    }
}
