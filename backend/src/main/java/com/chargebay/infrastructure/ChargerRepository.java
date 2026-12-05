package com.chargebay.infrastructure;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ChargerRepository extends JpaRepository<Charger, UUID> {
    java.util.Optional<Charger> findByChargePointId(String chargePointId);
}
