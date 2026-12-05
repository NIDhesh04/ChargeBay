package com.chargebay.ocpp;

import com.chargebay.api.Contracts;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.billing.*;
import com.chargebay.fleet.*;
import com.chargebay.infrastructure.*;
import com.chargebay.session.*;
import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.chargebay.api.Contracts.decimal;
import static com.chargebay.api.Contracts.ErrorCode.*;
import static com.chargebay.api.Contracts.SessionStatus.*;

@Service
public class Reconciliation {
    @PersistenceContext EntityManager db;
    private final StationState state;
    private final Settlement settlement;
    private final com.chargebay.session.SessionViews views;

    Reconciliation(StationState state, Settlement settlement, com.chargebay.session.SessionViews views) {
        this.state = state;
        this.settlement = settlement;
        this.views = views;
    }

    @Transactional
    public Contracts.SessionDetail reconcile(UUID id, boolean automatic) {
        // Match the gateway's lock order. Don't cache session state before acquiring the station lock.
        var chargerId = db.createQuery("select chargerId from ChargingSession where id=:id",UUID.class)
                .setParameter("id",id).getResultList().stream().findFirst().orElseThrow(() -> new Failure(NOT_FOUND));
        var station = state.lock(chargerId);
        var s = db.find(ChargingSession.class,id,LockModeType.PESSIMISTIC_WRITE);
        if (automatic && (s.status!=ORPHANED || station.status!=Contracts.ChargerStatus.OFFLINE ||
                station.offlineSince==null || station.offlineSince.isAfter(Instant.now().minusSeconds(900)) ||
                (station.lastHeartbeatAt!=null && station.lastHeartbeatAt.isAfter(Instant.now().minusSeconds(900)))))
            return null;
        if (s.status!=ORPHANED && s.status!=RECONCILED) throw new Failure(SESSION_CONFLICT);
        var bay = db.find(Connector.class,s.connectorId);
        if (s.status==ORPHANED) {
            var last = db.createQuery("""
                    from MeterReading where sessionId=:id and measuredEnergy=true and meterWh>=:start
                    order by recordedAt desc, ingestionOrder desc
                    """,MeterReading.class).setParameter("id",id).setParameter("start",s.meterStartWh)
                    .setMaxResults(1).getSingleResult();
            var stop = new MeterReading();
            stop.sessionId = id;
            stop.kind = Contracts.ReadingKind.STOP;
            stop.recordedAt = last.recordedAt;
            stop.meterWh = last.meterWh;
            stop.socPct = s.endSocPct;
            db.persist(stop);
            s.meterStopWh = last.meterWh;
            s.endedAt = last.recordedAt;
            s.kwhDelivered = BigDecimal.valueOf(last.meterWh-s.meterStartWh,3);
            s.updatedAt = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
            s.status = RECONCILED;
            s.pausedByLoadManager = false;
            s.pausedAt = null;
            s.pendingWatts = null;
            // The watchdog released the old claim. Never overwrite a new claim or reported hardware state.
            settlement.close(s);
        }
        return automatic ? null : views.detail(s);
    }

}
