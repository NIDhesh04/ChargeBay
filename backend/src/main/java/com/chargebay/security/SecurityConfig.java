package com.chargebay.security;

import com.chargebay.api.Contracts.ErrorCode;
import com.chargebay.api.GlobalExceptionHandler;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.security.SecureRandom;
import java.time.*;
import java.util.Base64;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.server.resource.authentication.*;
import org.springframework.security.web.*;

@Configuration
public class SecurityConfig {
    @Bean
    SecretKey key(@Value("${chargebay.jwt-secret}") String encoded, Environment environment) {
        byte[] key;
        if (encoded.isBlank() && environment.matchesProfiles("demo")) {
            key = new byte[32];
            new SecureRandom().nextBytes(key);
        } else {
            key = Base64.getDecoder().decode(encoded);
            if (key.length < 32) throw new IllegalStateException("JWT_SECRET requires at least 32 random bytes in Base64");
        }
        return new SecretKeySpec(key, "HmacSHA256");
    }

    @Bean
    JwtEncoder encoder(SecretKey key) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(key));
    }

    @Bean
    JwtDecoder decoder(SecretKey key) {
        var decoder = NimbusJwtDecoder.withSecretKey(key).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(new JwtIssuerValidator("chargebay"),
                new JwtTimestampValidator(Duration.ZERO), jwt -> {
                    try {
                        Principal.from(jwt);
                        if (jwt.getExpiresAt().isAfter(Instant.now())) return OAuth2TokenValidatorResult.success();
                    } catch (RuntimeException invalid) {
                        // Missing or malformed claims must fail authentication.
                    }
                    return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token"));
                }));
        return decoder;
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http, ObjectMapper mapper) throws Exception {
        AuthenticationEntryPoint unauthorized = (req, res, ex) ->
                write(mapper, req, res, ErrorCode.UNAUTHENTICATED);
        org.springframework.security.web.access.AccessDeniedHandler denied = (req, res, ex) ->
                write(mapper, req, res, ErrorCode.FORBIDDEN);
        var authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName("role");
        authorities.setAuthorityPrefix("ROLE_");
        var converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(authorities);
        return http.csrf(c -> c.disable())
                .cors(org.springframework.security.config.Customizer.withDefaults())
                .headers(h -> h.cacheControl(c -> c.disable()))
                .addFilterBefore(new org.springframework.web.filter.OncePerRequestFilter() {
                    @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,
                            jakarta.servlet.FilterChain chain) throws IOException,jakarta.servlet.ServletException {
                        if (req.getRequestURI().startsWith("/api/v1/")) res.setHeader("Cache-Control","no-store");
                        chain.doFilter(req,res);
                    }
                },org.springframework.security.web.header.HeaderWriterFilter.class)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                    .requestMatchers(HttpMethod.GET, "/ocpp/**").permitAll()
                    .requestMatchers(HttpMethod.GET, "/api/v1/stream", "/api/v1/health").permitAll()
                    .requestMatchers(HttpMethod.POST, "/api/v1/auth/login").permitAll()
                    .requestMatchers("/api/v1/portal", "/api/v1/fleets", "/api/v1/fleets/**", "/api/v1/sites/*/load").hasAnyRole("CPO_ADMIN","FLEET_MANAGER")
                    .requestMatchers("/api/v1/driver/**").hasRole("DRIVER")
                    .requestMatchers("/api/v1/simulator/**", "/api/v1/chargers/*/logs",
                        "/api/v1/chargers/*/commands/**", "/api/v1/sessions/*/reconcile").hasRole("CPO_ADMIN")
                    .anyRequest().authenticated())
                .exceptionHandling(e -> e.authenticationEntryPoint(unauthorized).accessDeniedHandler(denied))
                .oauth2ResourceServer(o -> o.authenticationEntryPoint(unauthorized).accessDeniedHandler(denied)
                    .jwt(j -> j.jwtAuthenticationConverter(converter)))
                .build();
    }

    private static void write(ObjectMapper mapper, HttpServletRequest req, HttpServletResponse res,
                              ErrorCode code) throws IOException {
        var body = GlobalExceptionHandler.problem(code, req.getRequestURI());
        res.setStatus(body.getStatus());
        res.setContentType("application/problem+json");
        mapper.writeValue(res.getOutputStream(), body);
    }
}
