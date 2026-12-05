package com.chargebay.security;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.fleet.UserAccountRepository;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(value = "/api/v1/auth", produces = "application/json")
public class AuthController {
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummy = passwords.encode("unknown account");
    private final UserAccountRepository users;
    private final JwtEncoder encoder;
    private final StreamTickets tickets;

    public AuthController(UserAccountRepository users, JwtEncoder encoder, StreamTickets tickets) {
        this.users = users;
        this.encoder = encoder;
        this.tickets = tickets;
    }

    @PostMapping(value = "/login", consumes = "application/json")
    LoginResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request) {
        if (request.getQueryString() != null) throw new Failure(ErrorCode.INVALID_REQUEST);
        var user = users.findByEmail(body.email().toLowerCase(Locale.ROOT)).orElse(null);
        if (body.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72 ||
                !passwords.matches(body.password(), user == null ? dummy : user.passwordHash) || user == null)
            throw new Failure(ErrorCode.UNAUTHENTICATED);
        var now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        var expires = now.plusSeconds(3600);
        var claims = JwtClaimsSet.builder().issuer("chargebay").subject(user.id.toString())
                .issuedAt(now).expiresAt(expires).claim("role", user.role.name());
        if (user.fleetId != null) claims.claim("fleetId", user.fleetId.toString());
        var jwt = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims.build()));
        return new LoginResponse(jwt.getTokenValue(), expires, user.id, user.role, user.fleetId, user.displayName);
    }

    @PostMapping("/stream-token")
    StreamTokenResponse ticket(HttpServletRequest request) throws java.io.IOException {
        if (request.getQueryString() != null || request.getInputStream().read() != -1)
            throw new Failure(ErrorCode.INVALID_REQUEST);
        return tickets.issue();
    }
}
