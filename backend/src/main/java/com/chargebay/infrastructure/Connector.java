package com.chargebay.infrastructure;

import com.chargebay.api.Contracts.ConnectorStatus;
import com.chargebay.api.Contracts.ConnectorType;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "connectors")
public class Connector {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID chargerId;
    public Integer connectorNo;
    @Enumerated(EnumType.STRING)
    public ConnectorType connectorType;
    @Column(precision = 12, scale = 4)
    public BigDecimal minKw;
    public int voltage = 230;
    public int phases = 3;
    @Enumerated(EnumType.STRING)
    public ConnectorStatus status;
    @Version
    public Long version;
    public UUID claimId;
    public UUID claimVehicleId;
    public UUID claimDriverId;
    public String expectedTag;
    public Instant claimExpiresAt;
}
