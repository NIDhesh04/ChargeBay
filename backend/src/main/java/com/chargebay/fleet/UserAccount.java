package com.chargebay.fleet;

import com.chargebay.api.Contracts.Role;
import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "users")
public class UserAccount {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public String email;
    public String passwordHash;
    public String displayName;
    @Enumerated(EnumType.STRING)
    public Role role;
    public UUID fleetId;
}
