package com.chargebay.billing;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TariffRuleRepository extends JpaRepository<TariffRule, UUID> {}
