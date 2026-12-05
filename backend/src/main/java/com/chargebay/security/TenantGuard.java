package com.chargebay.security;

import static com.chargebay.api.Contracts.ErrorCode.*;
import static com.chargebay.api.Contracts.Role.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.fleet.*;
import java.time.Instant;
import java.util.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;

@Component
public class TenantGuard {
    private final UserAccountRepository accounts;
    private final FleetSiteRepository assignments;

    public TenantGuard(UserAccountRepository accounts, FleetSiteRepository assignments) {
        this.accounts = accounts;
        this.assignments = assignments;
    }

    public Principal current() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof Jwt jwt)) throw new Failure(UNAUTHENTICATED);
        return verify(Principal.from(jwt));
    }

    public Principal verify(Principal principal) {
        var user = accounts.findById(principal.userId()).orElseThrow(() -> new Failure(UNAUTHENTICATED));
        if (!principal.expiresAt().isAfter(Instant.now()) || principal.role() != user.role ||
                !Objects.equals(principal.fleetId(), user.fleetId)) throw new Failure(UNAUTHENTICATED);
        return principal;
    }

    public UUID fleet(UUID requested) {
        var user = current();
        if (user.role() == DRIVER) throw new Failure(FORBIDDEN);
        if (user.role() == CPO_ADMIN) return requested;
        if (!user.fleetId().equals(requested)) throw new Failure(CROSS_TENANT_FORBIDDEN);
        return user.fleetId();
    }

    public void site(UUID siteId) {
        var user = current();
        if (user.role() == DRIVER) throw new Failure(FORBIDDEN);
        if (user.role() == FLEET_MANAGER && !assignments.existsByFleetIdAndSiteId(user.fleetId(), siteId))
            throw new Failure(CROSS_TENANT_FORBIDDEN);
    }

    // Supply IDs from the persisted vehicle assignment or session snapshot.
    public void ownership(UUID fleetId, UUID driverId) {
        var user = current();
        if (user.role() == CPO_ADMIN) return;
        if (!user.fleetId().equals(fleetId)) throw new Failure(CROSS_TENANT_FORBIDDEN);
        if (user.role() == DRIVER && !user.userId().equals(driverId)) throw new Failure(FORBIDDEN);
    }
}
