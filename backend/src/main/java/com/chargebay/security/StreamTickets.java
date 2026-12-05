package com.chargebay.security;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import java.security.SecureRandom;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

@Service
public class StreamTickets {
    private record Ticket(Principal principal, Instant expiresAt) {}

    private final ConcurrentHashMap<String, Ticket> pending = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final TenantGuard guard;
    private final Clock clock;

    public StreamTickets(TenantGuard guard, Clock clock) {
        this.guard = guard;
        this.clock = clock;
    }

    public StreamTokenResponse issue() {
        var user = guard.current();
        var now = clock.instant().truncatedTo(ChronoUnit.MICROS);
        pending.values().removeIf(ticket -> !ticket.expiresAt().isAfter(now));
        var expires = now.plusSeconds(60);
        if (expires.isAfter(user.expiresAt())) expires = user.expiresAt();
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        var token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        pending.put(token, new Ticket(user, expires));
        return new StreamTokenResponse(token, expires);
    }

    public Principal redeem(String token) {
        var ticket = token == null ? null : pending.remove(token);
        if (ticket == null || !ticket.expiresAt().isAfter(clock.instant()))
            throw new Failure(ErrorCode.INVALID_TICKET);
        return guard.verify(ticket.principal());
    }
}
