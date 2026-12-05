package com.chargebay.security;

import com.chargebay.api.Contracts.Role;
import java.time.Instant;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

public record Principal(UUID userId, Role role, UUID fleetId, Instant expiresAt) {
    static Principal from(Jwt jwt) {
        var role = Role.valueOf(jwt.getClaimAsString("role"));
        String fleet = jwt.getClaimAsString("fleetId");
        if ((role == Role.CPO_ADMIN) != (fleet == null)) throw new IllegalArgumentException("Invalid scope");
        return new Principal(UUID.fromString(jwt.getSubject()), role,
                fleet == null ? null : UUID.fromString(fleet), jwt.getExpiresAt());
    }
}
