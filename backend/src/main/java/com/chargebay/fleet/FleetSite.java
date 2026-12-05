package com.chargebay.fleet;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "fleet_sites")
public class FleetSite {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID fleetId;
    public UUID siteId;
}
