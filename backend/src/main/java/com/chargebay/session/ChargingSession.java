package com.chargebay.session;

import com.chargebay.api.Contracts.SessionStatus;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "charging_sessions")
public class ChargingSession {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID chargerId;
    public UUID connectorId;
    public UUID fleetId;
    public UUID vehicleId;
    public String vehicleRegistration;
    public UUID driverId;
    public String driverDisplayName;
    @org.hibernate.annotations.Generated
    public Integer ocppTransactionId;
    public String idempotencyKey;
    @Enumerated(EnumType.STRING)
    public SessionStatus status;
    public Instant startedAt;
    public Instant endedAt;
    public Instant finishingSince;
    public long finishingMillis;
    public Instant updatedAt = Instant.now();
    public Instant pausedAt;
    public Integer appliedWatts;
    public Integer pendingWatts;
    public Instant profileSentAt;
    public boolean profileAccepted;
    public Instant statusReceivedAt;
    public Instant lastStatusAt;
    public boolean pausedByLoadManager;
    @Column(precision = 5, scale = 2)
    public BigDecimal startSocPct;
    @Column(precision = 5, scale = 2)
    public BigDecimal endSocPct;
    public Long meterStartWh;
    public Long meterStopWh;
    @Column(precision = 12, scale = 4)
    public BigDecimal kwhDelivered = BigDecimal.ZERO;
    @Column(precision = 12, scale = 4)
    public BigDecimal totalAmountInr = BigDecimal.ZERO;
}
