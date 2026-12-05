package com.chargebay.billing;

import com.chargebay.api.Contracts.TariffSlab;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.UUID;

@Entity
@Table(name = "tariff_rules")
public class TariffRule {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    @Enumerated(EnumType.STRING)
    public TariffSlab slab;
    public LocalTime startLocal;
    public LocalTime endLocal;
    @Column(precision = 12, scale = 4)
    public BigDecimal rateInr;
}
