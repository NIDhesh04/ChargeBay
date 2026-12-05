package com.chargebay.fleet;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FleetRepository extends JpaRepository<Fleet, UUID> {}
