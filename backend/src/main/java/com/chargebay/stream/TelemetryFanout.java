package com.chargebay.stream;

import com.chargebay.api.Contracts.*;
import com.chargebay.session.*;
import jakarta.persistence.*;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
class TelemetryFanout {
    @PersistenceContext EntityManager db;
    private final SessionViews views;
    private final SseEmitterRegistry registry;
    TelemetryFanout(SessionViews views,SseEmitterRegistry registry) {
        this.views=views;
        this.registry=registry;
    }
    @EventListener void event(DepotEvent event) { registry.dispatch(event); }
    @TransactionalEventListener void alert(AlertCommitted alert) { registry.dispatch(alert.event()); }

    @TransactionalEventListener
    @Transactional(readOnly=true,propagation=Propagation.REQUIRES_NEW)
    public void meter(MeterCommitted message) {
        var session=db.find(ChargingSession.class,message.sessionId());
        if (session!=null) registry.dispatch(new MeterUpdateEvent(views.meter(session)));
    }
}
