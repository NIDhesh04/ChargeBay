package com.chargebay.simulator;

import com.chargebay.api.Contracts.SimulatorScenario;
import com.fasterxml.jackson.databind.*;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.annotation.Profile;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@Component
@Profile("demo")
@ConditionalOnProperty(name="chargebay.simulator.enabled",matchIfMissing=true,havingValue="true")
public class VirtualDepot {
    public List<String> virtualPoints() {
        return bays.stream().filter(b -> b.link != null && !b.linkClosed()).map(b -> b.point).toList();
    }
    private final ObjectMapper json;
    private final org.springframework.context.ApplicationContext context;
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final ScheduledExecutorService work=Executors.newSingleThreadScheduledExecutor();
    private final List<Bay> gurugram=List.of(new Bay("GGM-DC-01","NCR-1042",60),
            new Bay("GGM-DC-02","NCR-1043",60),new Bay("GGM-AC-01","NCR-1044",22),
            new Bay("GGM-AC-02","NCR-1046",22),new Bay("GGM-AC-03","NCR-1047",22));
    private final List<Bay> bays=java.util.stream.Stream.concat(gurugram.stream(),
            java.util.stream.Stream.of(new Bay("MNS-DC-01","NCR-1048",60),
                    new Bay("MNS-AC-01","NCR-1049",22))).toList();
    private boolean peak;
    private record RestartSession(int transactionId, int meterWh, Integer limitWatts, Instant stopAt) {}

    @EventListener
    void startDemoLinks(ApplicationReadyEvent event) {
        if (event.getApplicationContext()!=context ||
                !(context instanceof ServletWebServerApplicationContext server) || server.getWebServer()==null) return;
        var db=context.getBean(org.springframework.jdbc.core.JdbcTemplate.class);
        work.execute(() -> bays.forEach(b -> safely(() -> {
            if (b.link!=null) return;
            var rows=db.query("""
                    select s.ocpp_transaction_id, m.meter_wh, s.applied_watts,
                        case when c.last_heartbeat_at>now()-interval '90 seconds'
                             then null else m.recorded_at end as stop_at
                    from charging_sessions s join chargers c on c.id=s.charger_id
                    join lateral (
                        select meter_wh, recorded_at from meter_readings where session_id=s.id
                        order by recorded_at desc, ingestion_order desc limit 1
                    ) m on true
                    where c.charge_point_id=? and s.status='ACTIVE'
                    and (select frame->3->>'chargePointModel' from ocpp_message_logs
                         where charger_id=c.id and direction='INBOUND' and action='BootNotification'
                         order by created_at desc limit 1)='Virtual Depot'
                    """,(rs, row) -> {
                        var stopAt=rs.getObject("stop_at",OffsetDateTime.class);
                        return new RestartSession(rs.getInt("ocpp_transaction_id"),rs.getInt("meter_wh"),
                                rs.getObject("applied_watts",Integer.class),stopAt==null?null:stopAt.toInstant());
                    },b.point);
            b.connect(rows.size()==1?rows.getFirst():null);
        })));
    }

    VirtualDepot(ObjectMapper json,org.springframework.context.ApplicationContext context) {
        this.json=json;
        this.context=context;
    }

    @jakarta.annotation.PostConstruct
    void timers() {
        work.scheduleWithFixedDelay(() -> bays.forEach(b -> safely(b::tick)),2,2,TimeUnit.SECONDS);
    }

    @jakarta.annotation.PreDestroy
    void close() {
        work.shutdownNow();
        bays.forEach(Bay::disconnect);
        http.shutdownNow();
    }

    void enqueue(SimulatorScenario action) {
        work.execute(() -> safely(() -> {
            var primary=bays.getFirst();
            switch (action) {
                case START_DC -> { primary.connect(); primary.start(primary.tag); }
                case DROP_4G -> primary.disconnect();
                case fault -> {
                    primary.connect();
                    primary.fault=true;
                    primary.status("Faulted","GroundFailure");
                }
                case PEAK_LOAD -> {
                    peak=true;
                    for (var b : gurugram) safely(() -> {
                        b.restore();
                        b.start(b.tag);
                        b.tick();
                    });
                }
                case RECOVER_ALL -> {
                    peak=false;
                    for (var b : bays) safely(b::restore);
                    for (var b : bays) safely(b::stop);
                }
            }
        }));
    }

    private void safely(Runnable action) {
        try { action.run(); }
        catch (RuntimeException ex) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("Virtual Depot action failed",ex); }
    }

    private final class Bay {
        final String point;
        final String tag;
        final int maxKw;
        volatile Link link;
        boolean linkClosed() {
            var current=link;
            return current==null || current.socket.isInputClosed() || current.socket.isOutputClosed();
        }
        int tx;
        int wh;
        int limit;
        boolean fault;
        Instant heartbeat=Instant.EPOCH;
        Instant sampled=Instant.now();

        Bay(String point,String tag,int maxKw) {
            this.point=point;
            this.tag=tag;
            this.maxKw=maxKw;
            this.limit=maxKw*1000;
        }

        void connect() { connect(null); }

        void connect(RestartSession session) {
            if (link!=null && !link.socket.isOutputClosed() && !link.socket.isInputClosed()) return;
            var next=new Link(this);
            var server=(ServletWebServerApplicationContext)context;
            next.socket=http.newWebSocketBuilder().subprotocols("ocpp1.6")
                    .buildAsync(URI.create("ws://127.0.0.1:"+server.getWebServer().getPort()+"/ocpp/"+point),next)
                    .orTimeout(5,TimeUnit.SECONDS).join();
            link=next;
            try {
                call("BootNotification",Map.of("chargePointVendor","ChargeBay","chargePointModel","Virtual Depot"));
                if (session!=null) {
                    tx=session.transactionId();
                    wh=session.meterWh();
                    if (session.limitWatts()!=null) limit=session.limitWatts();
                    sampled=Instant.now();
                    // Close stale demo sessions at their last recorded boundary without adding energy.
                    if (session.stopAt()!=null) finishTransaction(session.stopAt());
                }
                tick();
                status(tx==0?"Available":limit==0?"SuspendedEVSE":"Charging","NoError");
            } catch (RuntimeException failure) {
                disconnect();
                throw failure;
            }
        }

        void disconnect() {
            var old=link;
            link=null;
            if (old!=null) old.socket.abort();
        }

        void restore() {
            boolean wasDisconnected=link==null || link.socket.isInputClosed() || link.socket.isOutputClosed();
            connect();
            if (wasDisconnected) stop(); // Submit a delayed stop to close any orphan.
            fault=false;
            status(tx==0?"Available":limit==0?"SuspendedEVSE":"Charging","NoError");
        }

        void start(String idTag) {
            if (tx!=0 || fault) return;
            var reply=call("StartTransaction",Map.of("connectorId",1,"idTag",idTag,"meterStart",wh,"timestamp",Instant.now()));
            if (!reply.at("/idTagInfo/status").asText().equals("Accepted")) return;
            tx=reply.path("transactionId").intValue();
            sampled=Instant.now();
            status("Charging","NoError");
        }

        void stop() {
            if (tx==0) return;
            finishTransaction(Instant.now());
            status(fault?"Faulted":"Available",fault?"GroundFailure":"NoError");
        }

        void finishTransaction(Instant at) {
            call("StopTransaction",Map.of("transactionId",tx,"meterStop",wh,"timestamp",at));
            tx=0;
            limit=maxKw*1000;
        }

        void status(String status,String code) {
            call("StatusNotification",Map.of("connectorId",1,"status",status,"errorCode",code,"timestamp",Instant.now()));
        }

        void tick() {
            var current=link;
            if (current==null || current.socket.isOutputClosed() || current.socket.isInputClosed()) return;
            var now=Instant.now();
            if (Duration.between(heartbeat,now).toSeconds()>=30) {
                call("Heartbeat",Map.of());
                heartbeat=now;
            }
            if (tx==0) return;
            int watts=fault?0:Math.min(limit,(peak?maxKw:Math.min(maxKw,36))*1000);
            long elapsed=Math.min(3000,Math.max(0,Duration.between(sampled,now).toMillis()));
            wh=Math.addExact(wh,(int)(watts*elapsed/3_600_000L));
            sampled=now;
            call("MeterValues",Map.of("connectorId",1,"transactionId",tx,"meterValue",
                    List.of(Map.of("timestamp",now,"sampledValue",List.of(Map.of("value",Integer.toString(wh)),
                            Map.of("measurand","Power.Active.Import","unit","W","value",Integer.toString(watts)),
                            Map.of("measurand","SoC","unit","Percent","value",Integer.toString(Math.min(100,35+wh/1000))))))));
        }

        JsonNode call(String action,Object payload) {
            var current=link;
            var id=UUID.randomUUID().toString();
            var response=new CompletableFuture<JsonNode>();
            current.pending.put(id,response);
            try {
                current.send(List.of(2,id,action,payload));
                return response.orTimeout(4,TimeUnit.SECONDS).join();
            } finally { current.pending.remove(id); }
        }

        void command(Link source,JsonNode frame) {
            if (source!=link) return;
            String id=frame.get(1).asText();
            var body=frame.get(3);
            switch (frame.get(2).asText()) {
                case "RemoteStartTransaction" -> {
                    boolean ok=tx==0 && !fault && !body.path("idTag").asText().isBlank();
                    source.reply(id,ok?"Accepted":"Rejected");
                    if (ok) start(body.path("idTag").asText());
                }
                case "RemoteStopTransaction" -> {
                    boolean ok=tx!=0 && tx==body.path("transactionId").asInt();
                    source.reply(id,ok?"Accepted":"Rejected");
                    if (ok) stop();
                }
                case "Reset" -> { source.reply(id,"Accepted"); stop(); restore(); }
                case "UnlockConnector" -> source.reply(id,tx==0?"Unlocked":"UnlockFailed");
                case "SetChargingProfile" -> {
                    var profile=body.path("csChargingProfiles");
                    int watts=profile.at("/chargingSchedule/chargingSchedulePeriod/0/limit").asInt(-1);
                    boolean ok=tx!=0 && !fault && tx==profile.path("transactionId").asInt() && watts>=0 && watts<=maxKw*1000;
                    source.reply(id,ok?"Accepted":"Rejected");
                    if (ok) {
                        limit=watts;
                        status(watts==0?"SuspendedEVSE":"Charging","NoError");
                        tick();
                    }
                }
                default -> source.send(List.of(4,id,"NotImplemented","Unknown action",Map.of()));
            }
        }
    }

    private final class Link implements WebSocket.Listener {
        final Bay bay;
        final Map<String,CompletableFuture<JsonNode>> pending=new ConcurrentHashMap<>();
        final StringBuilder text=new StringBuilder();
        WebSocket socket;
        Link(Bay bay) { this.bay=bay; }

        @Override public CompletionStage<?> onText(WebSocket ws,CharSequence fragment,boolean last) {
            try {
                text.append(fragment);
                if (last) {
                    var frame=json.readTree(text.toString());
                    text.setLength(0);
                    if (frame.get(0).asInt()==2) work.execute(() -> safely(() -> bay.command(this,frame)));
                    else {
                        var waiting=pending.get(frame.get(1).asText());
                        if (waiting!=null) {
                            if (frame.get(0).asInt()==3) waiting.complete(frame.get(2));
                            else waiting.completeExceptionally(new IllegalStateException(frame.get(2).asText()));
                        }
                    }
                }
            } catch (com.fasterxml.jackson.core.JsonProcessingException invalid) {
                ws.abort();
            } finally { ws.request(1); }
            return null;
        }
        void reply(String id,String status) { send(List.of(3,id,Map.of("status",status))); }
        void send(Object frame) {
            try { socket.sendText(json.writeValueAsString(frame),true).orTimeout(4,TimeUnit.SECONDS).join(); }
            catch (com.fasterxml.jackson.core.JsonProcessingException invalid) { throw new IllegalStateException(invalid); }
        }
    }
}
