package com.chargebay.ocpp;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OcppMessageLogRepository extends JpaRepository<OcppMessageLog, UUID> {}
