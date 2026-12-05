package com.chargebay.infrastructure;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.util.UUID;

@Entity
@Table(name = "sites")
public class Site {
    public boolean loadControlled;
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public String name;
    public String city;
    @Column(precision = 12, scale = 4)
    public BigDecimal sanctionedLimitKw;
}
