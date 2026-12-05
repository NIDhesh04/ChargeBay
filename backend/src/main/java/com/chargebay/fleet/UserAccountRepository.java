package com.chargebay.fleet;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserAccountRepository extends JpaRepository<UserAccount, UUID> {
    java.util.Optional<UserAccount> findByEmail(String email);
}
