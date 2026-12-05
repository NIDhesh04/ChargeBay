package com.chargebay.ocpp;

import com.chargebay.infrastructure.*;
import com.chargebay.api.Contracts.ChargerStatus;
import com.chargebay.api.Contracts.ConnectorStatus;
import com.chargebay.api.Contracts.SessionStatus;
import com.chargebay.api.Contracts.ReadingKind;
import com.chargebay.fleet.Vehicle;
import com.chargebay.session.*;
import com.chargebay.billing.Settlement;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static com.chargebay.ocpp.Frames.*;

@Service
public class ActionRouter {
    private final StationState state;
    private final Settlement settlement;
    private final org.springframework.context.ApplicationEventPublisher events;
    @PersistenceContext EntityManager db;

    ActionRouter(StationState state, Settlement settlement, org.springframework.context.ApplicationEventPublisher events) {
        this.state = state;
        this.settlement = settlement;
        this.events = events;
    }

    @Transactional
    public Object route(UUID chargerId, String action, JsonNode p) {
        validate(action,p);
        var station = state.lock(chargerId);
        return switch (action) {
            case "BootNotification" -> {
                text(p,"chargePointVendor",20);
                text(p,"chargePointModel",20);
                station.lastHeartbeatAt = Instant.now();
                state.refresh(station,true);
                yield Map.of("status","Accepted","interval",30,"currentTime",station.lastHeartbeatAt);
            }
            case "Heartbeat" -> {
                require(p.isEmpty(),"Heartbeat");
                station.lastHeartbeatAt = Instant.now();
                yield Map.of("currentTime",station.lastHeartbeatAt);
            }
            case "StatusNotification" -> status(station,p);
            case "Authorize" -> info(vehicle(text(p,"idTag",20))==null?"Invalid":"Accepted");
            case "StartTransaction" -> start(station,p);
            case "MeterValues" -> meter(station,p);
            case "StopTransaction" -> stop(station,p);
            default -> throw new Fault("NotImplemented","Unknown action");
        };
    }

    private Connector bay(Charger station,int number) {
        var bay = state.bay(station,number);
        require(bay!=null,"Unknown connector");
        return bay;
    }

    private Object status(Charger station, JsonNode p) {
        int number = integer(p,"connectorId",0);
        String error = text(p,"errorCode",64);
        var at = p.has("timestamp") ? timestamp(p) : Instant.now();
        var status = switch (text(p,"status",32)) {
            case "Available" -> ChargerStatus.AVAILABLE;
            case "Preparing" -> ChargerStatus.PREPARING;
            case "Charging" -> ChargerStatus.CHARGING;
            case "SuspendedEV" -> ChargerStatus.SUSPENDED_EV;
            case "SuspendedEVSE" -> ChargerStatus.SUSPENDED_EVSE;
            case "Finishing" -> ChargerStatus.FINISHING;
            case "Reserved" -> ChargerStatus.RESERVED;
            case "Unavailable" -> ChargerStatus.UNAVAILABLE;
            case "Faulted" -> ChargerStatus.FAULTED;
            default -> throw new Fault("PropertyConstraintViolation","status");
        };
        if (station.lastHeartbeatAt==null || station.stationStatus==ChargerStatus.OFFLINE)
            station.lastHeartbeatAt = Instant.now();
        if (station.stationStatus==ChargerStatus.OFFLINE) station.stationStatus = null;
        if (number==0) {
            require(Set.of(ChargerStatus.AVAILABLE,ChargerStatus.UNAVAILABLE,ChargerStatus.FAULTED).contains(status),"station status");
            station.stationStatus = status;
        } else {
            var bay = bay(station,number);
            state.expire(bay);
            var session = state.active(bay);
            if (session!=null && !at.isBefore(session.startedAt)) {
                if (session.lastStatusAt!=null && at.isBefore(session.lastStatusAt)) return Map.of();
                session.lastStatusAt = at;
                session.statusReceivedAt = Instant.now();
                session.updatedAt = session.statusReceivedAt;
                settlement.finishing(session,at,status==ChargerStatus.FINISHING && !session.pausedByLoadManager);
            }
            bay.status = bay.claimId!=null && status!=ChargerStatus.FAULTED && status!=ChargerStatus.UNAVAILABLE
                    ? ConnectorStatus.RESERVING : ConnectorStatus.valueOf(status.name());
        }
        station.errorCode = error.equals("NoError")?null:error;
        state.refresh(station,true);
        if (status==ChargerStatus.FAULTED)
            state.alert(station,null,com.chargebay.api.Contracts.AlertType.FAULT);
        return Map.of();
    }

    private Vehicle vehicle(String tag) {
        return db.createQuery("from Vehicle where rfidTag=:tag",Vehicle.class).setParameter("tag",tag)
                .setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList().stream().findFirst().orElse(null);
    }

    private Object info(String status) { return Map.of("idTagInfo",Map.of("status",status)); }
    private Object started(int id,String status) {
        return Map.of("transactionId",id,"idTagInfo",Map.of("status",status));
    }

    private Object start(Charger station, JsonNode p) {
        var bay = bay(station,integer(p,"connectorId",1));
        String tag = text(p,"idTag",20);
        Instant at = timestamp(p);
        long wh = integer(p,"meterStart",0);
        String key = bay.id+":"+at+":"+wh+":"+tag;
        var previous = db.createQuery("from ChargingSession where idempotencyKey=:key",ChargingSession.class)
                .setParameter("key",key).getResultList();
        if (!previous.isEmpty()) return started(previous.getFirst().ocppTransactionId,"Accepted");

        var vehicle = vehicle(tag);
        if (vehicle==null) return started(-1,"Invalid");
        state.expire(bay);
        if (!vehicle.supports(bay.connectorType) || state.blocked(station) ||
                !Set.of(ConnectorStatus.AVAILABLE,ConnectorStatus.PREPARING,ConnectorStatus.RESERVING,
                        ConnectorStatus.CHARGING).contains(bay.status)) return started(-1,"Blocked");
        if (bay.claimId!=null && (!tag.equals(bay.expectedTag) || !vehicle.id.equals(bay.claimVehicleId)
                || !Objects.equals(vehicle.driverId,bay.claimDriverId))) return started(-1,"Blocked");
        if (state.active(bay)!=null || state.busy(vehicle,bay)) return started(-1,"ConcurrentTx");

        state.clear(bay);
        bay.status = ConnectorStatus.CHARGING;
        var session = new ChargingSession();
        session.idempotencyKey = key;
        session.chargerId = station.id;
        session.connectorId = bay.id;
        session.vehicleId = vehicle.id;
        session.vehicleRegistration = vehicle.registration;
        session.driverId = vehicle.driverId;
        if (vehicle.driverId!=null)
            session.driverDisplayName=db.find(com.chargebay.fleet.UserAccount.class,vehicle.driverId).displayName;
        session.fleetId = vehicle.fleetId;
        session.startedAt = at;
        session.status = SessionStatus.ACTIVE;
        session.meterStartWh = wh;
        db.persist(session);
        db.flush();
        reading(session,ReadingKind.START,at,wh,null,null);
        state.refresh(station,false);
        return started(session.ocppTransactionId,"Accepted");
    }

    private ChargingSession transaction(Charger station,JsonNode p) {
        return db.createQuery("from ChargingSession where chargerId=:station and ocppTransactionId=:tx",
                ChargingSession.class).setParameter("station",station.id).setParameter("tx",integer(p,"transactionId",0))
                .setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList().stream().findFirst()
                .orElseThrow(() -> new Fault("PropertyConstraintViolation","Unknown transaction"));
    }

    private MeterReading last(ChargingSession session) {
        return db.createQuery("""
                from MeterReading where sessionId=:session order by recordedAt desc, ingestionOrder desc
                """,MeterReading.class).setParameter("session",session.id).setMaxResults(1).getSingleResult();
    }

    private MeterReading reading(ChargingSession session, ReadingKind kind, Instant at,long wh,BigDecimal kw,BigDecimal soc) {
        var row = new MeterReading();
        row.sessionId = session.id;
        row.kind = kind;
        row.recordedAt = at;
        row.meterWh = wh;
        row.powerKw = kw;
        row.socPct = soc;
        db.persist(row);
        if (soc!=null) {
            if (session.startSocPct==null) session.startSocPct = soc;
            session.endSocPct = soc;
        }
        session.updatedAt = Instant.now();
        session.kwhDelivered = BigDecimal.valueOf(wh-session.meterStartWh,3);
        return row;
    }

    private Object meter(Charger station,JsonNode p) {
        int connector = integer(p,"connectorId",0);
        var bay = connector==0?null:bay(station,connector);
        var session = p.has("transactionId")?transaction(station,p):null;
        if (session!=null) require(bay!=null && session.connectorId.equals(bay.id),"Wrong connector");
        samples(session,p.path("meterValue"));
        if (session!=null && session.status==SessionStatus.ACTIVE)
            events.publishEvent(new com.chargebay.stream.MeterCommitted(session.id));
        return Map.of();
    }

    private void samples(ChargingSession session,JsonNode values) {
        require(values.isArray() && !values.isEmpty(),"meterValue");
        for (var value : values) {
            var sample = Sample.parse(value);
            // Never attach unscoped station measurements to a possibly different driver's session.
            if (session==null || session.status==SessionStatus.COMPLETED || session.status==SessionStatus.RECONCILED
                    || sample.empty()) continue;
            var prev = last(session);
            long wh = sample.wh()==null?prev.meterWh:sample.wh();
            if (sample.at().isBefore(prev.recordedAt) || wh<prev.meterWh) continue;
            reading(session,ReadingKind.SAMPLE,sample.at(),wh,sample.kw(),sample.soc()).measuredEnergy = sample.wh()!=null;
        }
    }

    private Object stop(Charger station,JsonNode p) {
        var session = transaction(station,p);
        if (session.status==SessionStatus.COMPLETED || session.status==SessionStatus.RECONCILED)
            return info("Accepted");
        var at = timestamp(p);
        long wh = integer(p,"meterStop",0);
        if (p.has("transactionData") && !p.path("transactionData").isEmpty()) samples(session,p.get("transactionData"));
        var prev = last(session);
        require(!at.isBefore(prev.recordedAt) && wh>=prev.meterWh,"Invalid stop boundary");
        reading(session,ReadingKind.STOP,at,wh,null,session.endSocPct);
        var bay = db.find(Connector.class,session.connectorId);
        // A delayed orphan stop cannot release a newer transaction or reservation.
        if (session.status==SessionStatus.ACTIVE && Set.of(ConnectorStatus.CHARGING,ConnectorStatus.SUSPENDED_EV,
                ConnectorStatus.SUSPENDED_EVSE,ConnectorStatus.PREPARING).contains(bay.status))
            bay.status = ConnectorStatus.FINISHING;
        session.meterStopWh = wh;
        session.endedAt = at;
        session.status = SessionStatus.COMPLETED;
        session.pausedByLoadManager = false;
        session.pausedAt = null;
        session.pendingWatts = null;
        settlement.close(session);
        state.refresh(station,false);
        return info("Accepted");
    }
}
