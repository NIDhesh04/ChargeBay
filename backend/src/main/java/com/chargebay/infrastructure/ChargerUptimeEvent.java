package com.chargebay.infrastructure;

import com.chargebay.api.Contracts.ChargerStatus;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "charger_uptime_events")
public class ChargerUptimeEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID chargerId;
    @Enumerated(EnumType.STRING)
    public ChargerStatus previousStatus;
    @Enumerated(EnumType.STRING)
    public ChargerStatus newStatus;
    public Instant changedAt = Instant.now();
}
