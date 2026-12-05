package com.chargebay.fleet;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "fleets")
public class Fleet {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public String name;
}
