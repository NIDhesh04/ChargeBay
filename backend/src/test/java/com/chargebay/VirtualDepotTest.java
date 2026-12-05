package com.chargebay;

import com.chargebay.api.Contracts.*;
import com.fasterxml.jackson.databind.*;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;

@Testcontainers
@DirtiesContext
@ActiveProfiles("demo")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class VirtualDepotTest {
    @Container static final PostgreSQLContainer<?> pg=new PostgreSQLContainer<>("postgres:16-alpine");
    @DynamicPropertySource
    static void database(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url",pg::getJdbcUrl);
        properties.add("spring.datasource.username",pg::getUsername);
        properties.add("spring.datasource.password",pg::getPassword);
    }

    private static final String CHARGER="10000000-0000-4000-8000-000000000002";
    private static final String SITE="10000000-0000-4000-8000-000000000001";
    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired ObjectMapper mapper;
    final HttpClient http=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    HttpRequest.Builder request(String path,String jwt) {
        var request=HttpRequest.newBuilder(URI.create("http://localhost:"+port+"/api/v1"+path))
                .timeout(Duration.ofSeconds(8));
        if (jwt!=null) request.header("Authorization","Bearer "+jwt);
        return request;
    }

    HttpResponse<String> get(String path,String jwt) throws Exception {
        return http.send(request(path,jwt).GET().build(),HttpResponse.BodyHandlers.ofString());
    }

    HttpResponse<String> post(String path,String jwt,Object payload) throws Exception {
        var request=request(path,jwt);
        var body=HttpRequest.BodyPublishers.noBody();
        if (payload!=null) {
            request.header("Content-Type","application/json");
            body=HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload));
        }
        return http.send(request.POST(body).build(),HttpResponse.BodyHandlers.ofString());
    }

    <T> T exact(String body, Class<T> type) throws IOException {
        T dto=mapper.readValue(body,type);
        assertThat(mapper.readTree(body)).isEqualTo(mapper.readTree(mapper.writeValueAsBytes(dto)));
        return dto;
    }

    JsonNode page(HttpResponse<String> response,Class<?> row) throws Exception {
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        var json=mapper.readTree(response.body());
        assertThat(json.properties().stream().map(Map.Entry::getKey))
                .containsExactlyInAnyOrder("content","page","size","totalElements","totalPages");
        assertThat(json.path("content").isArray()).isTrue();
        for (var item:json.path("content")) exact(item.toString(),row);
        return json;
    }

    LoginResponse login(String name) throws Exception {
        var response=post("/auth/login",null,new LoginRequest(name+"@example.in","example-only"));
        assertThat(response.statusCode()).isEqualTo(200);
        return exact(response.body(),LoginResponse.class);
    }

    void scenario(String action,String jwt) throws Exception {
        var response=post("/simulator/scenarios/"+action,jwt,null);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(202);
        exact(response.body(),ScenarioResponse.class);
        assertThat(mapper.readTree(response.body()).path("action").asText()).isEqualTo(action);
    }

    record Event(String name,String json) {}
    class Stream implements AutoCloseable {
        final Queue<Event> events=new ConcurrentLinkedQueue<>();
        final InputStream body;
        final Thread reader;
        final String path;

        Stream(String jwt) throws Exception {
            var token=exact(post("/auth/stream-token",jwt,null).body(),StreamTokenResponse.class);
            path="/stream?ticket="+token.streamToken();
            var response=http.send(request(path,null).GET().build(),HttpResponse.BodyHandlers.ofInputStream());
            assertThat(response.statusCode()).isEqualTo(200);
            body=response.body();
            reader=Thread.startVirtualThread(() -> {
                try (var lines=new BufferedReader(new InputStreamReader(body,StandardCharsets.UTF_8))) {
                    String name=null, data=null;
                    for (String line; (line=lines.readLine())!=null;) {
                        if (line.startsWith("event:")) name=line.substring(6);
                        else if (line.startsWith("data:")) data=line.substring(5);
                        else if (line.startsWith(":")) events.add(new Event("comment",line));
                        else if (line.isBlank() && name!=null && data!=null) {
                            events.add(new Event(name,data));
                            name=data=null;
                        }
                    }
                } catch (IOException closed) { /* closing subscription */ }
            });
        }

        boolean saw(String type) { return events.stream().anyMatch(e -> e.name.equals(type)); }
        Set<UUID> meters() throws Exception {
            var ids=new HashSet<UUID>();
            for (var e : events) if (e.name.equals("METER_UPDATE")) ids.add(exact(e.json,MeterUpdate.class).sessionId());
            return ids;
        }
        public void close() throws IOException { body.close(); reader.interrupt(); }
    }

    long logs(String action) {
        return db.queryForObject("select count(*) from ocpp_message_logs where charger_id=?::uuid and action=?",
                Long.class,CHARGER,action);
    }

    @Test void realSimulatorFilteredStreamsAndWireContracts() throws Exception {
        var admin=login("admin");
        var manager=login("manager");
        var driver=login("asha");
        var a=admin.accessToken();
        var m=manager.accessToken();
        var d=driver.accessToken();
        assertThat(mapper.readTree(get("/fleets",a).body()).size()).isEqualTo(2);
        assertThat(mapper.readTree(get("/fleets",m).body()).size()).isOne();
        assertThat(get("/portal",d).statusCode()).isEqualTo(403);
        assertThat(mapper.readTree(get("/portal",m).body()).path("sites").size()).isOne();
        assertThat(page(get("/sites",m),Site.class).path("totalElements").intValue()).isOne();
        assertThat(page(get("/sites",d),Site.class).path("totalElements").intValue()).isEqualTo(2);
        await().atMost(Duration.ofSeconds(15)).untilAsserted(() -> {
            assertThat(page(get("/chargers?status=AVAILABLE",d),Charger.class)
                    .path("totalElements").asInt()).isEqualTo(7);
            var booted = db.queryForList("""
                    select c.charge_point_id from chargers c join ocpp_message_logs l on l.charger_id=c.id
                    where l.direction='INBOUND' and l.action='BootNotification'
                    and l.frame->3->>'chargePointModel'='Virtual Depot'
                    """,String.class);
            assertThat(booted).containsExactlyInAnyOrder("GGM-DC-01","GGM-DC-02","GGM-AC-01","GGM-AC-02",
                    "GGM-AC-03","MNS-DC-01","MNS-AC-01");
            assertThat(db.queryForObject("""
                    select count(distinct charger_id) from ocpp_message_logs where direction='INBOUND'
                    and action='StatusNotification' and frame->3->>'status'='Available'
                    """,Long.class)).isEqualTo(7);
        });
        assertThat(page(get("/chargers?siteId="+SITE+"&status=AVAILABLE&size=2",m),Charger.class)
                .path("content").size()).isEqualTo(2);
        assertThat(page(get("/driver/vehicles",d),Vehicle.class).path("totalElements").intValue()).isPositive();
        assertThat(exact(get("/driver/active-session",d).body(),ActiveSessionResponse.class).session()).isNull();
        page(get("/fleets/"+manager.fleetId()+"/matrix",m),MatrixRow.class);
        page(get("/fleets/"+manager.fleetId()+"/invoices",m),FleetInvoice.class);
        assertThat(get("/sites?page=1&page=2",m).statusCode()).isEqualTo(400);
        assertThat(post("/simulator/scenarios/start-dc",m,null).statusCode()).isEqualTo(403);

        try (var adminStream=new Stream(a); var managerStream=new Stream(m); var driverStream=new Stream(d)) {
            assertThat(get(managerStream.path,null).statusCode()).isEqualTo(401);
            scenario("start-dc",a);
            await().atMost(Duration.ofSeconds(12)).until(() -> logs("MeterValues")>=2 && managerStream.saw("METER_UPDATE"));
            var active=exact(get("/driver/active-session",d).body(),ActiveSessionResponse.class).session();
            assertThat(active).isNotNull();
            assertThat(active.powerKw()).isEqualTo("36.000");
            var metadata=mapper.readTree(get("/portal",a).body());
            assertThat(metadata.path("virtualPoints").toString()).contains("GGM-DC-01");
            assertThat(metadata.path("eligible").toString()).doesNotContain(active.vehicle().vehicleId().toString());
            assertThat(active.meterReadings()).isNotEmpty();
            exact(get("/sessions/"+active.sessionId(),m).body(),SessionDetail.class);
            page(get("/sessions?status=ACTIVE&vehicleId="+active.vehicle().vehicleId(),m),Session.class);
            assertThat(get("/chargers/"+CHARGER+"/logs",m).statusCode()).isEqualTo(403);
            page(get("/chargers/"+CHARGER+"/logs?action=BootNotification",a),OcppFrame.class);

            scenario("drop-4g",a);
            Thread.sleep(500); // Let queued disconnect drain before recording the last meter count.
            long count=logs("MeterValues");
            Thread.sleep(2400);
            assertThat(logs("MeterValues")).isEqualTo(count);
            scenario("peak-load",a);
            await().atMost(Duration.ofSeconds(25)).untilAsserted(() -> {
                assertThat(logs("SetChargingProfile")).isPositive();
                var foreign=db.queryForList("select id from charging_sessions where fleet_id<>? and status='ACTIVE'",UUID.class,manager.fleetId());
                assertThat(foreign).hasSize(2);
                assertThat(adminStream.meters()).containsAll(foreign);
                assertThat(adminStream.saw("OCPP_FRAME")).isTrue();
                assertThat(managerStream.saw("LOAD_UPDATE")).isTrue();
                assertThat(managerStream.meters()).doesNotContainAnyElementsOf(foreign);
                assertThat(managerStream.saw("OCPP_FRAME")).isFalse();
                assertThat(driverStream.saw("LOAD_UPDATE")).isFalse();
                assertThat(driverStream.meters()).isNotEmpty();
                assertThat(driverStream.meters()).containsOnlyElementsOf(db.queryForList(
                        "select id from charging_sessions where driver_id=?",UUID.class,driver.userId()));
            });
            scenario("fault",a);
            await().untilAsserted(() -> assertThat(page(get("/chargers/"+CHARGER+
                    "/logs?direction=INBOUND&errorsOnly=true&errorCode=GroundFailure",a),
                    OcppFrame.class).path("totalElements").asLong()).isPositive());
            await().atMost(Duration.ofSeconds(10)).until(() -> adminStream.saw("OPS_ALERT"));
            assertThat(managerStream.saw("OPS_ALERT")).isFalse();
            for (var event:adminStream.events) {
                switch (event.name) {
                    case "OCPP_FRAME" -> exact(event.json,OcppFrame.class);
                    case "OPS_ALERT" -> exact(event.json,OpsAlert.class);
                    case "LOAD_UPDATE" -> exact(event.json,Load.class);
                    default -> { }
                }
            }
            assertThat(driverStream.events.stream().filter(e -> e.name.equals("CHARGER_STATUS")).toList()).isNotEmpty()
                    .allSatisfy(e -> {
                        var state=exact(e.json,Charger.class);
                        assertThat(state.errorCode()).isNull();
                        assertThat(state.uptimePct()).isNull();
                    });
            await().atMost(Duration.ofSeconds(18)).until(() -> managerStream.events.stream()
                    .filter(e -> e.json.equals(": keepalive")).count()>=2);
            scenario("recover-all",a);
            await().atMost(Duration.ofSeconds(15)).until(() ->
                    db.queryForObject("select count(*) from charging_sessions where status='ACTIVE'",Long.class)==0);
            var load=get("/sites/"+SITE+"/load",m);
            assertThat(load.statusCode()).isEqualTo(200);
            exact(load.body(),Load.class);
            assertThat(logs("BootNotification")).isGreaterThanOrEqualTo(2);
            assertThat(logs("StopTransaction")).isPositive();
            var statements=mapper.readTree(get("/fleets/"+manager.fleetId()+"/statements",m).body());
            assertThat(statements.get(0).path("cgstInr").isTextual()).isTrue();
        }
    }
}
