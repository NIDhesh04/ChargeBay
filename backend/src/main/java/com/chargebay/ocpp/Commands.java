package com.chargebay.ocpp;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.fleet.Vehicle;
import com.chargebay.infrastructure.Charger;
import com.chargebay.infrastructure.Connector;
import com.chargebay.session.ChargingSession;
import com.chargebay.security.TenantGuard;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static com.chargebay.api.Contracts.ErrorCode.*;

@Service
public class Commands {
    private record Call(String point, String action, Map<String,Object> payload) {}
    private final StationState state;
    private final CorrelationManager gateway;
    private final TenantGuard guard;
    private final TransactionTemplate tx;
    @PersistenceContext EntityManager db;

    Commands(StationState state, CorrelationManager gateway, TenantGuard guard, PlatformTransactionManager manager) {
        this.state = state;
        this.gateway = gateway;
        this.guard = guard;
        this.tx = new TransactionTemplate(manager);
        tx.setPropagationBehavior(org.springframework.transaction.TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    private Charger station(UUID id) {
        var station = state.lock(id);
        if (guard.current().role()==Role.FLEET_MANAGER) guard.site(station.siteId);
        return station;
    }

    private Connector bay(Charger station, int number) {
        var bay = state.bay(station,number);
        if (bay == null) throw new Failure(NOT_FOUND);
        return bay;
    }

    CommandResponse start(UUID id, RemoteStartRequest request) {
        UUID command = UUID.randomUUID();
        var call = tx.execute(t -> {
            var station = station(id);
            var vehicle = db.find(Vehicle.class,request.vehicleId(),LockModeType.PESSIMISTIC_WRITE);
            if (vehicle == null) throw new Failure(NOT_FOUND);
            guard.ownership(vehicle.fleetId,vehicle.driverId);
            var bay = bay(station,request.connectorNo());
            state.expire(bay);
            if (station.status==ChargerStatus.OFFLINE || bay.status==ConnectorStatus.OFFLINE)
                throw new Failure(CHARGER_OFFLINE);
            if (state.blocked(station) || bay.claimId!=null || bay.status!=ConnectorStatus.AVAILABLE ||
                    state.active(bay)!=null) throw new Failure(CONNECTOR_BUSY);
            if (vehicle.rfidTag.isBlank() || !vehicle.supports(bay.connectorType)) throw new Failure(INVALID_REQUEST);
            if (state.busy(vehicle,bay)) throw new Failure(SESSION_CONFLICT);
            bay.status = ConnectorStatus.RESERVING;
            bay.claimId = command;
            bay.claimVehicleId = vehicle.id;
            bay.claimDriverId = vehicle.driverId;
            bay.expectedTag = vehicle.rfidTag;
            bay.claimExpiresAt = Instant.now().plusSeconds(30);
            db.flush();
            state.refresh(station,false);
            return new Call(station.chargePointId,"RemoteStartTransaction",
                    Map.of("connectorId",bay.connectorNo,"idTag",vehicle.rfidTag));
        });
        try {
            return send(command,call);
        } catch (RuntimeException failed) {
            tx.executeWithoutResult(t -> {
                var station = state.lock(id);
                var bay = bay(station,request.connectorNo());
                if (command.equals(bay.claimId)) {
                    state.clear(bay);
                    state.refresh(station,false);
                }
            });
            throw failed;
        }
    }

    CommandResponse stop(UUID id, RemoteStopRequest request) {
        var call = tx.execute(t -> {
            var station = station(id);
            var session = db.find(ChargingSession.class,request.sessionId());
            if (session==null) throw new Failure(NOT_FOUND);
            guard.ownership(session.fleetId,session.driverId);
            var current = db.find(Vehicle.class,session.vehicleId);
            guard.ownership(current.fleetId,current.driverId);
            if (!session.chargerId.equals(id) || session.status!=SessionStatus.ACTIVE)
                throw new Failure(SESSION_CONFLICT);
            return new Call(station.chargePointId,"RemoteStopTransaction",
                    Map.of("transactionId",session.ocppTransactionId));
        });
        return send(UUID.randomUUID(),call);
    }

    CommandResponse admin(UUID id, ResetRequest reset, UnlockRequest unlock) {
        if (guard.current().role()!=Role.CPO_ADMIN) throw new Failure(FORBIDDEN);
        var call = tx.execute(t -> {
            var station = state.lock(id);
            if (reset!=null) return new Call(station.chargePointId,"Reset",Map.of("type",reset.type().name()));
            return new Call(station.chargePointId,"UnlockConnector",
                    Map.of("connectorId",bay(station,unlock.connectorNo()).connectorNo));
        });
        return send(UUID.randomUUID(),call);
    }

    // Internal load-manager API. A stable profile ID and stack level replace the previous limit.
    public CommandResponse setChargingProfile(UUID sessionId, int watts) {
        if (watts < 0) throw new Failure(INVALID_REQUEST);
        var call = tx.execute(t -> {
            var session = db.find(ChargingSession.class,sessionId);
            if (session==null) throw new Failure(NOT_FOUND);
            if (session.status!=SessionStatus.ACTIVE) throw new Failure(SESSION_CONFLICT);
            var station = db.find(Charger.class,session.chargerId);
            var bay = db.find(Connector.class,session.connectorId);
            if (watts > station.maxKw.movePointRight(3).longValue() ||
                    (watts>0 && watts<LoadManager.minimum(station,bay))) throw new Failure(INVALID_REQUEST);
            var schedule = Map.of("chargingRateUnit","W","chargingSchedulePeriod",
                    List.of(Map.of("startPeriod",0,"limit",watts)));
            var profile = Map.of("chargingProfileId",session.ocppTransactionId,"transactionId",session.ocppTransactionId,
                    "stackLevel",0,"chargingProfilePurpose","TxProfile","chargingProfileKind","Relative",
                    "chargingSchedule",schedule);
            return new Call(station.chargePointId,"SetChargingProfile",
                    Map.of("connectorId",bay.connectorNo,"csChargingProfiles",profile));
        });
        return send(UUID.randomUUID(),call);
    }

    private CommandResponse send(UUID id, Call call) {
        var reply = gateway.call(call.point,id,call.action,call.payload);
        String status = reply.path("status").asText();
        if (reply.size()!=1) throw new Failure(COMMAND_FAILED);
        boolean unlock = call.action.equals("UnlockConnector");
        if (status.equals(unlock?"Unlocked":"Accepted")) return new CommandResponse(id,CommandResult.Accepted);
        if ((unlock && Set.of("NotSupported","UnlockFailed").contains(status)) ||
                (!unlock && status.equals("Rejected")) ||
                (call.action.equals("SetChargingProfile") && status.equals("NotSupported")))
            throw new Failure(COMMAND_REJECTED);
        throw new Failure(COMMAND_FAILED);
    }
}
