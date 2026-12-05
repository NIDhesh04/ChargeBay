package com.chargebay.session;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ChargingSessionRepository extends JpaRepository<ChargingSession, UUID> {}
