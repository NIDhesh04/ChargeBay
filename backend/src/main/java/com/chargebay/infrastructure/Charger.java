package com.chargebay.infrastructure;

import com.chargebay.api.Contracts.ChargerStatus;
import com.chargebay.api.Contracts.ChargerType;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "chargers")
public class Charger {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID siteId;
    public String chargePointId;
    @Enumerated(EnumType.STRING)
    public ChargerType chargerType;
    @Column(precision = 12, scale = 4)
    public BigDecimal maxKw;
    @Enumerated(EnumType.STRING)
    public ChargerStatus status;
    @Enumerated(EnumType.STRING)
    public ChargerStatus stationStatus;
    public Instant offlineSince;
    public Instant lastHeartbeatAt;
    public String errorCode;
    public Instant updatedAt = Instant.now();
}
