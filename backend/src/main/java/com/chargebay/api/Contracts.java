package com.chargebay.api;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class Contracts {
    private Contracts() {}

    public static String decimal(BigDecimal value, int scale) {
        if (value == null) return null;
        if (value.signum() < 0) throw new IllegalArgumentException("Negative quantity");
        return value.setScale(scale, RoundingMode.HALF_UP).toPlainString();
    }

    public enum Role {
        CPO_ADMIN, FLEET_MANAGER, DRIVER
    }

    public enum ChargerType {
        AC, DC
    }

    public enum ConnectorType {
        TYPE2, CCS2
    }

    public enum ChargerStatus {
        AVAILABLE, PREPARING, CHARGING, SUSPENDED_EV, SUSPENDED_EVSE, FINISHING, RESERVED, UNAVAILABLE, FAULTED, OFFLINE
    }

    public enum ConnectorStatus {
        AVAILABLE, PREPARING, CHARGING, SUSPENDED_EV, SUSPENDED_EVSE, FINISHING, RESERVED, UNAVAILABLE, FAULTED, OFFLINE, RESERVING
    }

    public enum SessionStatus {
        ACTIVE, ORPHANED, COMPLETED, RECONCILED
    }

    public enum OcppDirection {
        INBOUND, OUTBOUND
    }

    public enum AlertSeverity {
        INFO, WARNING, CRITICAL
    }

    public enum AlertType {
        OFFLINE, ORPHAN_SESSION, FAULT
    }

    public enum TariffSlab {
        OFF_PEAK, STANDARD, PEAK
    }

    public enum SimulatorScenario {
        @JsonProperty("start-dc") START_DC, @JsonProperty("drop-4g") DROP_4G, fault, @JsonProperty("peak-load") PEAK_LOAD, @JsonProperty("recover-all") RECOVER_ALL
    }

    public enum ErrorCode {
        INVALID_REQUEST, UNAUTHENTICATED, INVALID_TICKET, FORBIDDEN, CROSS_TENANT_FORBIDDEN, NOT_FOUND, CONNECTOR_BUSY, SESSION_CONFLICT, CHARGER_OFFLINE, COMMAND_REJECTED, COMMAND_FAILED, COMMAND_TIMEOUT, INTERNAL_ERROR, METHOD_NOT_ALLOWED, UNSUPPORTED_MEDIA_TYPE, NOT_ACCEPTABLE
    }

    public enum ReadingKind {
        START, SAMPLE, STOP
    }

    public enum ResetType {
        Soft, Hard
    }

    public enum CommandResult {
        Accepted
    }

    public record PageQuery(
            Integer page,
            Integer size) {}

    public record PageResponse<T>(
            List<T> content,
            Integer page,
            Integer size,
            Long totalElements,
            Long totalPages) {}

    public record LoginRequest(
            @NotBlank String email,
            @NotEmpty String password) {}

    public record LoginResponse(
            String accessToken,
            Instant expiresAt,
            UUID userId,
            Role role,
            UUID fleetId,
            String displayName) {}

    public record StreamTokenResponse(
            String streamToken,
            Instant expiresAt) {}

    public record StreamQuery(
            String ticket) {}

    public record Site(
            UUID siteId,
            String name,
            String city) {}

    public record GridPause(
            UUID chargerId,
            Integer connectorNo,
            ConnectorStatus status,
            boolean pausedByLoadManager,
            Instant pausedAt) {
        public GridPause {
            if (status != ConnectorStatus.SUSPENDED_EVSE) throw new IllegalArgumentException("Invalid grid pause");
            if (!pausedByLoadManager) throw new IllegalArgumentException("pausedByLoadManager must be true");
        }
    }

    public record Load(
            List<GridPause> pausedConnectors,
            UUID siteId,
            String currentKw,
            String sanctionedKw,
            List<UUID> throttledChargerIds,
            BigDecimal uptimePct,
            Instant updatedAt) {
        public Load {
            currentKw = decimal(new BigDecimal(currentKw), 3);
            sanctionedKw = decimal(new BigDecimal(sanctionedKw), 3);
        }
    }

    public record ChargersQuery(
            Integer page,
            Integer size,
            UUID siteId,
            ChargerStatus status) {}

    public record Connector(
            Integer connectorNo,
            ConnectorType connectorType,
            ConnectorStatus status) {}

    public record Charger(
            UUID chargerId,
            UUID siteId,
            String chargePointId,
            ChargerType chargerType,
            String maxKw,
            ChargerStatus status,
            List<Connector> connectors,
            String errorCode,
            BigDecimal uptimePct,
            Instant updatedAt) {
        public Charger {
            maxKw = decimal(new BigDecimal(maxKw), 3);
        }
    }

    public record LogsQuery(
            OcppDirection direction,
            Boolean errorsOnly,
            Integer page,
            Integer size,
            String action,
            String errorCode) {}

    public record OcppFrame(
            UUID logId,
            UUID chargerId,
            String chargePointId,
            OcppDirection direction,
            String action,
            List<JsonNode> frame,
            String errorCode,
            Long latencyMs,
            Instant createdAt) {}

    public record RemoteStartRequest(
            @NotNull @Positive Integer connectorNo,
            @NotNull UUID vehicleId) {}

    public record RemoteStopRequest(
            @NotNull UUID sessionId) {}

    public record ResetRequest(
            @NotNull ResetType type) {}

    public record UnlockRequest(
            @NotNull @Positive Integer connectorNo) {}

    public record CommandResponse(
            UUID commandId,
            CommandResult result) {}

    public record Vehicle(
            UUID vehicleId,
            String registration,
            UUID fleetId,
            UUID driverId,
            String driverName) {}

    public record SessionsQuery(
            Integer page,
            Integer size,
            SessionStatus status,
            UUID fleetId,
            UUID siteId,
            UUID vehicleId,
            UUID chargerId) {}

    public record MeterUpdate(
            UUID sessionId,
            String powerKw,
            String energyKwh,
            BigDecimal socPct,
            String runningCostInr,
            Instant updatedAt) {
        public MeterUpdate {
            powerKw = powerKw == null ? null : decimal(new BigDecimal(powerKw), 3);
            energyKwh = decimal(new BigDecimal(energyKwh), 3);
            runningCostInr = decimal(new BigDecimal(runningCostInr), 2);
        }
    }

    public record Session(
            UUID sessionId,
            String powerKw,
            String energyKwh,
            BigDecimal socPct,
            String runningCostInr,
            Instant updatedAt,
            UUID siteId,
            String siteName,
            UUID chargerId,
            Integer connectorNo,
            Vehicle vehicle,
            SessionStatus status,
            Instant startedAt,
            Instant endedAt,
            Long durationSeconds,
            BigDecimal startSocPct,
            String averageKw) {
        public Session {
            powerKw = powerKw == null ? null : decimal(new BigDecimal(powerKw), 3);
            energyKwh = decimal(new BigDecimal(energyKwh), 3);
            runningCostInr = decimal(new BigDecimal(runningCostInr), 2);
            averageKw = averageKw == null ? null : decimal(new BigDecimal(averageKw), 3);
        }
    }

    public record MeterReading(
            Instant recordedAt,
            ReadingKind kind,
            Long meterWh,
            String powerKw,
            BigDecimal socPct) {
        public MeterReading {
            powerKw = powerKw == null ? null : decimal(new BigDecimal(powerKw), 3);
        }
    }

    public record TariffLine(
            TariffSlab slab,
            String rateInr,
            String energyKwh,
            String amountInr) {
        public TariffLine {
            rateInr = decimal(new BigDecimal(rateInr), 2);
            energyKwh = decimal(new BigDecimal(energyKwh), 3);
            amountInr = decimal(new BigDecimal(amountInr), 2);
        }
    }

    public record Receipt(
            UUID invoiceId,
            String cycle,
            Instant issuedAt,
            List<TariffLine> lines,
            String energyInr,
            Integer idleMinutes,
            String idleInr,
            String cgstInr,
            String sgstInr,
            String totalInr) {
        public Receipt {
            energyInr = decimal(new BigDecimal(energyInr), 2);
            idleInr = decimal(new BigDecimal(idleInr), 2);
            cgstInr = decimal(new BigDecimal(cgstInr), 2);
            sgstInr = decimal(new BigDecimal(sgstInr), 2);
            totalInr = decimal(new BigDecimal(totalInr), 2);
        }
    }

    public record SessionDetail(
            UUID sessionId,
            String powerKw,
            String energyKwh,
            BigDecimal socPct,
            String runningCostInr,
            Instant updatedAt,
            UUID siteId,
            String siteName,
            UUID chargerId,
            Integer connectorNo,
            Vehicle vehicle,
            SessionStatus status,
            Instant startedAt,
            Instant endedAt,
            Long durationSeconds,
            BigDecimal startSocPct,
            String averageKw,
            List<MeterReading> meterReadings,
            Receipt receipt) {
        public SessionDetail {
            powerKw = powerKw == null ? null : decimal(new BigDecimal(powerKw), 3);
            energyKwh = decimal(new BigDecimal(energyKwh), 3);
            runningCostInr = decimal(new BigDecimal(runningCostInr), 2);
            averageKw = averageKw == null ? null : decimal(new BigDecimal(averageKw), 3);
        }
    }

    public record MatrixRow(
            Vehicle vehicle,
            Session latestSession) {}

    public record FleetInvoice(
            UUID fleetId,
            String cycle,
            Long sessionCount,
            String energyKwh,
            String totalInr) {
        public FleetInvoice {
            energyKwh = decimal(new BigDecimal(energyKwh), 3);
            totalInr = decimal(new BigDecimal(totalInr), 2);
        }
    }

    public record ScenarioResponse(
            SimulatorScenario action,
            boolean accepted) {
        public ScenarioResponse {
            if (!accepted) throw new IllegalArgumentException("accepted must be true");
        }
    }

    public record ActiveSessionResponse(
            SessionDetail session, boolean pausedByLoadManager) {}

    public record OpsAlert(
            UUID alertId,
            UUID siteId,
            UUID chargerId,
            UUID sessionId,
            AlertSeverity severity,
            AlertType type,
            String message,
            Instant createdAt) {}

    public sealed interface DepotEvent { String event(); Object data(); }
    public record ChargerEvent(Charger data) implements DepotEvent {
        public String event() { return "CHARGER_STATUS"; }
    }
    public record MeterUpdateEvent(MeterUpdate data) implements DepotEvent {
        public String event() { return "METER_UPDATE"; }
    }
    public record LoadEvent(Load data) implements DepotEvent {
        public String event() { return "LOAD_UPDATE"; }
    }
    public record OcppFrameEvent(OcppFrame data) implements DepotEvent {
        public String event() { return "OCPP_FRAME"; }
    }
    public record OpsAlertEvent(OpsAlert data) implements DepotEvent {
        public String event() { return "OPS_ALERT"; }
    }
}
