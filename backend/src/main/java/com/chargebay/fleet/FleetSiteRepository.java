package com.chargebay.fleet;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FleetSiteRepository extends JpaRepository<FleetSite, UUID> {
    boolean existsByFleetIdAndSiteId(UUID fleetId, UUID siteId);
}
