package com.chargebay.session;

import com.chargebay.api.Contracts.ReadingKind;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "meter_readings")
public class MeterReading {
    public boolean measuredEnergy = true;
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID sessionId;
    public Instant recordedAt;
    @org.hibernate.annotations.Generated
    public Long ingestionOrder;
    @Enumerated(EnumType.STRING)
    public ReadingKind kind;
    public Long meterWh;
    @Column(precision = 12, scale = 4)
    public BigDecimal powerKw;
    @Column(precision = 5, scale = 2)
    public BigDecimal socPct;
}
