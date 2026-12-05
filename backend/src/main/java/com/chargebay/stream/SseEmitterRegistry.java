package com.chargebay.stream;

import com.chargebay.api.Contracts.*;
import com.chargebay.security.*;
import jakarta.annotation.PreDestroy;
import java.time.Clock;
import java.util.Set;
import java.util.concurrent.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import static com.chargebay.api.Contracts.Role.*;

@Component
public class SseEmitterRegistry {
    private record Subscription(SseEmitter emitter, Principal principal, BlockingQueue<DepotEvent> events) {}
    private final Set<Subscription> subscriptions=ConcurrentHashMap.newKeySet();
    private final ExecutorService writers=Executors.newVirtualThreadPerTaskExecutor();
    private final TenantGuard guard;
    private final JdbcTemplate sql;
    private final Clock clock;

    SseEmitterRegistry(TenantGuard guard,JdbcTemplate sql,Clock clock) {
        this.guard=guard;
        this.sql=sql;
        this.clock=clock;
    }

    public SseEmitter subscribe(Principal principal) {
        long ttl=Math.max(1,java.time.Duration.between(clock.instant(),principal.expiresAt()).toMillis());
        var emitter=new SseEmitter(ttl);
        var subscription=new Subscription(emitter,principal,new ArrayBlockingQueue<>(256));
        emitter.onCompletion(() -> subscriptions.remove(subscription));
        emitter.onTimeout(() -> subscriptions.remove(subscription));
        emitter.onError(ex -> subscriptions.remove(subscription));
        subscriptions.add(subscription);
        writers.submit(() -> write(subscription));
        return emitter;
    }

    public void dispatch(DepotEvent e) {
        for (var sub : subscriptions) {
            var role=sub.principal.role();
            if (role!=CPO_ADMIN && (e instanceof OcppFrameEvent || e instanceof OpsAlertEvent)) continue;
            if (role==DRIVER && e instanceof LoadEvent) continue;
            if (!sub.events.offer(e)) close(sub);
        }
    }

    private void write(Subscription sub) {
        try {
            long nextKeepalive=System.nanoTime();
            while (subscriptions.contains(sub)) {
                var principal=guard.verify(sub.principal);
                long remaining=nextKeepalive-System.nanoTime();
                if (remaining<=0) {
                    sub.emitter.send(SseEmitter.event().comment(" keepalive"));
                    nextKeepalive=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);
                    continue;
                }
                var event=sub.events.poll(remaining,TimeUnit.NANOSECONDS);
                if (event==null || !subscriptions.contains(sub)) continue;
                principal=guard.verify(sub.principal);
                var data=visible(principal,event);
                if (data!=null) sub.emitter.send(SseEmitter.event().name(event.event())
                        .data(data,org.springframework.http.MediaType.APPLICATION_JSON));
            }
        } catch (InterruptedException stopping) {
            Thread.currentThread().interrupt();
        } catch (java.io.IOException | IllegalStateException | com.chargebay.api.GlobalExceptionHandler.Failure closed) {
            // Connection closed or authorization revoked.
        } finally { close(sub); }
    }

    private Object visible(Principal p,DepotEvent event) {
        if (p.role()==CPO_ADMIN) return event.data();
        return switch (event) {
            case OcppFrameEvent ignored -> null;
            case OpsAlertEvent ignored -> null;
            case LoadEvent load -> p.role()==FLEET_MANAGER && assigned(p,load.data().siteId())?load.data():null;
            case ChargerEvent state -> {
                var c=state.data();
                if (p.role()==DRIVER)
                    yield new Charger(c.chargerId(),c.siteId(),c.chargePointId(),c.chargerType(),c.maxKw(),
                            c.status(),c.connectors(),null,null,c.updatedAt());
                yield assigned(p,c.siteId())?c:null;
            }
            case MeterUpdateEvent m -> {
                String scope=p.role()==DRIVER?" and driver_id=? and status='ACTIVE'":"";
                Object[] params=p.role()==DRIVER
                        ?new Object[]{m.data().sessionId(),p.fleetId(),p.userId()}
                        :new Object[]{m.data().sessionId(),p.fleetId()};
                yield Boolean.TRUE.equals(sql.queryForObject("select exists(select 1 from charging_sessions "+
                        "where id=? and fleet_id=?"+scope+")",Boolean.class,params))?m.data():null;
            }
        };
    }

    private boolean assigned(Principal p,java.util.UUID site) {
        return Boolean.TRUE.equals(sql.queryForObject(
                "select exists(select 1 from fleet_sites where fleet_id=? and site_id=?)",
                Boolean.class,p.fleetId(),site));
    }
    private void close(Subscription sub) {
        if (subscriptions.remove(sub)) sub.emitter.complete();
    }
    @org.springframework.context.event.EventListener(org.springframework.context.event.ContextClosedEvent.class)
    @PreDestroy void stop() {
        subscriptions.forEach(this::close);
        writers.shutdownNow();
    }
}
