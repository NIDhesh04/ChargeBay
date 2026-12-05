package com.chargebay.fleet;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "vehicles")
public class Vehicle {
    public boolean supportsCcs2 = true;
    public boolean supportsType2 = true;

    public boolean supports(com.chargebay.api.Contracts.ConnectorType type) {
        return switch (type) {
            case TYPE2 -> supportsType2;
            case CCS2 -> supportsCcs2;
        };
    }
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID fleetId;
    public UUID driverId;
    public String registration;
    public String rfidTag;
}
