package com.chargebay.billing;

import com.chargebay.api.Contracts.TariffSlab;
import jakarta.persistence.*;
import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "invoice_lines")
@org.hibernate.annotations.Immutable
public class InvoiceLine {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID invoiceId;
    @Enumerated(EnumType.STRING)
    public TariffSlab slab;
    @Column(precision = 12, scale = 4)
    public BigDecimal rateInr;
    @Column(precision = 12, scale = 4)
    public BigDecimal energyKwh;
    @Column(precision = 12, scale = 4)
    public BigDecimal amountInr;
}
