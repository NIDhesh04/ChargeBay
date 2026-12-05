package com.chargebay.billing;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "invoices")
@org.hibernate.annotations.Immutable
public class Invoice {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID sessionId;
    public UUID fleetId;
    public String cycle;
    public Instant issuedAt = Instant.now();
    @Column(precision = 12, scale = 4)
    public BigDecimal energyKwh;
    @Column(precision = 12, scale = 4)
    public BigDecimal energyInr;
    public Integer idleMinutes;
    @Column(precision = 12, scale = 4)
    public BigDecimal idleInr;
    @Column(precision = 12, scale = 4)
    public BigDecimal cgstInr;
    @Column(precision = 12, scale = 4)
    public BigDecimal sgstInr;
    @Column(precision = 12, scale = 4)
    public BigDecimal totalInr;
}
