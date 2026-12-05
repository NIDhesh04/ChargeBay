package com.chargebay.ocpp;

import com.chargebay.infrastructure.*;
import com.chargebay.session.ChargingSession;
import com.chargebay.fleet.*;
import com.chargebay.api.Contracts.ChargerStatus;
import com.chargebay.api.Contracts.ConnectorStatus;
import com.chargebay.api.Contracts.SessionStatus;
import com.chargebay.api.Contracts;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import jakarta.persistence.*;
import java.time.*;
import java.util.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.chargebay.api.Contracts.ChargerStatus.*;
import static jakarta.persistence.LockModeType.PESSIMISTIC_WRITE;

@Service
class StationState {
    @PersistenceContext EntityManager db;
    private final ApplicationEventPublisher events;
    private static final List<ChargerStatus> PRIORITY = List.of(CHARGING, AVAILABLE, PREPARING,
            SUSPENDED_EV, SUSPENDED_EVSE, FINISHING, RESERVED, FAULTED, UNAVAILABLE, OFFLINE);

    StationState(ApplicationEventPublisher events) { this.events = events; }

    // All station writers acquire this lock first. Never hold it across socket I/O.
    Charger lock(UUID id) {
        var station = db.find(Charger.class,id,PESSIMISTIC_WRITE);
        if (station == null) throw new Failure(Contracts.ErrorCode.NOT_FOUND);
        return station;
    }

    List<Connector> bays(Charger station) {
        return db.createQuery("from Connector where chargerId=:id order by connectorNo",Connector.class)
                .setParameter("id",station.id).getResultList();
    }

    Connector bay(Charger station,int number) {
        return bays(station).stream().filter(c -> c.connectorNo==number).findFirst().orElse(null);
    }

    ChargingSession active(Connector bay) {
        return db.createQuery("from ChargingSession where connectorId=:id and status='ACTIVE'",ChargingSession.class)
                .setParameter("id",bay.id).getResultList().stream().findFirst().orElse(null);
    }

    boolean busy(Vehicle vehicle, Connector bay) {
        // Vehicle already locked by caller. Different vehicles can share a driver.
        if (vehicle.driverId != null) db.find(UserAccount.class,vehicle.driverId,PESSIMISTIC_WRITE);
        return db.createQuery("""
                select count(*) from ChargingSession where status='ACTIVE'
                and (vehicleId=:vehicle or driverId=:driver)
                """,Long.class).setParameter("vehicle",vehicle.id).setParameter("driver",vehicle.driverId)
                .getSingleResult() > 0 ||
                db.createQuery("""
                select count(*) from Connector where id<>:bay
                and (claimVehicleId=:vehicle or claimDriverId=:driver)
                """,Long.class).setParameter("bay",bay.id).setParameter("vehicle",vehicle.id)
                .setParameter("driver",vehicle.driverId).getSingleResult() > 0;
    }

    void clear(Connector bay) {
        bay.claimId = bay.claimVehicleId = bay.claimDriverId = null;
        bay.expectedTag = null;
        bay.claimExpiresAt = null;
        if (bay.status == ConnectorStatus.RESERVING) bay.status = ConnectorStatus.AVAILABLE;
    }

    void expire(Connector bay) {
        if (bay.claimExpiresAt != null && !bay.claimExpiresAt.isAfter(Instant.now())) clear(bay);
    }

    boolean blocked(Charger station) {
        return station.stationStatus == FAULTED || station.stationStatus == UNAVAILABLE ||
                station.stationStatus == OFFLINE;
    }

    void refresh(Charger station, boolean notification) {
        var status = blocked(station) ? station.stationStatus : bays(station).stream()
                .map(c -> c.status == ConnectorStatus.RESERVING ? PREPARING : ChargerStatus.valueOf(c.status.name()))
                .min(Comparator.comparingInt(PRIORITY::indexOf)).orElse(UNAVAILABLE);
        station.updatedAt = Instant.now();
        if (status!=OFFLINE) station.offlineSince = null;
        else if (station.offlineSince==null) station.offlineSince = station.updatedAt;
        if (status != station.status || notification) {
            var event = new ChargerUptimeEvent();
            event.chargerId = station.id;
            event.previousStatus = station.status;
            event.newStatus = status;
            event.changedAt = station.updatedAt;
            db.persist(event);
            station.status = status;
        }
    }

    void alert(Charger station, UUID session, Contracts.AlertType type) {
        events.publishEvent(new com.chargebay.stream.AlertCommitted(new Contracts.OpsAlertEvent(new Contracts.OpsAlert(UUID.randomUUID(),
                station.siteId,station.id,session,Contracts.AlertSeverity.WARNING,type,
                station.chargePointId+" "+type,Instant.now()))));
    }

    @Transactional
    public void maintain(UUID id, boolean watchdog) {
        var station = lock(id);
        boolean offline = watchdog && station.status != OFFLINE && station.lastHeartbeatAt != null
                && station.lastHeartbeatAt.isBefore(Instant.now().minusSeconds(90));
        if (offline) {
            station.stationStatus = OFFLINE;
            alert(station,null,Contracts.AlertType.OFFLINE);
        }
        for (var bay : bays(station)) {
            expire(bay);
            if (!offline) continue;
            clear(bay);
            bay.status = ConnectorStatus.OFFLINE;
            var session = active(bay);
            if (session != null) {
                session.status = SessionStatus.ORPHANED;
                session.pendingWatts = null;
                session.pausedByLoadManager = false;
                session.pausedAt = null;
                session.updatedAt = Instant.now();
                alert(station, session.id, Contracts.AlertType.ORPHAN_SESSION);
            }
        }
        refresh(station,false);
    }
}
