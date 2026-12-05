package com.chargebay;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.security.StreamTickets;
import com.fasterxml.jackson.databind.*;
import java.time.*;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.*;
import org.springframework.test.web.servlet.*;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@Testcontainers
@org.springframework.test.annotation.DirtiesContext
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("demo")
class FoundationTest {
    @Container static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JwtDecoder decoder;
    @Autowired Flyway flyway;
    @Autowired JdbcTemplate db;
    @Autowired StreamTickets tickets;
    @Autowired jakarta.persistence.EntityManager entities;

    @Test
    @org.springframework.transaction.annotation.Transactional
    void persistedSessionAndInvoice() throws Exception {
        var connector = entities.createQuery("from Connector c where c.chargerId = :id",
                        com.chargebay.infrastructure.Connector.class)
                .setParameter("id", java.util.UUID.fromString("10000000-0000-4000-8000-000000000002"))
                .getSingleResult();
        long version = connector.version;
        connector.status = ConnectorStatus.AVAILABLE;
        entities.flush();
        assertThat(connector.version).isEqualTo(version + 1);
        var vehicle = entities.createQuery("from Vehicle where registration = 'HR-55-EV-1042'",
                com.chargebay.fleet.Vehicle.class).getSingleResult();
        var session = new com.chargebay.session.ChargingSession();
        session.chargerId = connector.chargerId;
        session.connectorId = connector.id;
        session.vehicleId = vehicle.id;
        session.driverId = vehicle.driverId;
        session.fleetId = vehicle.fleetId;
        session.idempotencyKey = "test";
        session.status = SessionStatus.COMPLETED;
        session.startedAt = Instant.parse("2026-12-05T06:00:00Z");
        session.endedAt = session.startedAt.plusSeconds(600);
        session.meterStartWh = 52000L;
        session.meterStopWh = 62000L;
        session.kwhDelivered = java.math.BigDecimal.TEN;
        session.totalAmountInr = new java.math.BigDecimal("159.30");
        entities.persist(session);
        entities.flush();
        assertThat(session.ocppTransactionId).isGreaterThanOrEqualTo(10000);
        var invoice = new com.chargebay.billing.Invoice();
        invoice.sessionId = session.id;
        invoice.fleetId = session.fleetId;
        invoice.cycle = "2026-12";
        invoice.issuedAt = session.endedAt;
        invoice.energyKwh = session.kwhDelivered;
        invoice.energyInr = new java.math.BigDecimal("135");
        invoice.idleMinutes = 0;
        invoice.idleInr = java.math.BigDecimal.ZERO;
        invoice.cgstInr = invoice.sgstInr = new java.math.BigDecimal("12.15");
        invoice.totalInr = session.totalAmountInr;
        entities.persist(invoice);
        entities.flush();
        mvc.perform(get("/api/v1/fleets/{id}/invoices", vehicle.fleetId)
                        .header("Authorization","Bearer "+login("manager").get("accessToken").asText()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content[0].energyKwh").value("10.000"))
                .andExpect(jsonPath("$.content[0].totalInr").value("159.30"));
    }

    @Test
    void publishedFixturesRoundTrip() throws Exception {
        var pages = java.util.Map.of("SitesResponse", Site.class, "ChargersResponse", Charger.class,
                "LogsResponse", OcppFrame.class, "SessionsResponse", Session.class,
                "MatrixResponse", MatrixRow.class, "InvoicesResponse", FleetInvoice.class,
                "VehiclesResponse", Vehicle.class);
        String spec = java.nio.file.Files.readString(java.nio.file.Path.of("../docs/CONTRACTS.md"));
        var fixtures = java.util.regex.Pattern.compile("(?s)### (\\w+)\\s+```json\\s+(.*?)```").matcher(spec);
        int count = 0;
        while (fixtures.find()) {
            String name = fixtures.group(1);
            JavaType type = pages.containsKey(name)
                    ? mapper.getTypeFactory().constructParametricType(PageResponse.class, pages.get(name))
                    : mapper.constructType(name.equals("ProblemDetail") ? org.springframework.http.ProblemDetail.class
                            : Class.forName("com.chargebay.api.Contracts$" + name));
            Object dto = mapper.readValue(fixtures.group(2), type);
            assertThat(mapper.readTree(mapper.writeValueAsBytes(dto))).as(name)
                    .isEqualTo(mapper.readTree(fixtures.group(2)));
            count++;
        }
        assertThat(count).isGreaterThanOrEqualTo(22);
    }

    @Test
    void migrations() {
        flyway.validate();
        assertThat(flyway.info().applied()).hasSize(8);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
        assertThat(db.queryForObject("show server_version", String.class)).startsWith("16.");
        assertThat(db.queryForObject("select start_value from pg_sequences where sequencename='ocpp_tx_seq'", Long.class)).isEqualTo(10000L);
        assertThat(db.queryForObject("select count(*) from vehicles", Integer.class)).isEqualTo(8);
        assertThat(db.queryForObject("select count(*) from fleets", Integer.class)).isEqualTo(2);
        assertThat(db.queryForObject("select count(*) from sites", Integer.class)).isEqualTo(2);
        assertThat(db.queryForObject("select count(*) from tariff_rules", Integer.class)).isEqualTo(3);
    }

    JsonNode login(String name) throws Exception {
        var result = mvc.perform(post("/api/v1/auth/login").contentType("application/json")
                .content(mapper.writeValueAsBytes(new LoginRequest(name+"@example.in","example-only"))))
                .andExpect(status().isOk()).andReturn();
        return mapper.readTree(result.getResponse().getContentAsByteArray());
    }

    @ParameterizedTest
    @CsvSource({"admin,CPO_ADMIN","manager,FLEET_MANAGER","asha,DRIVER"})
    void signedIdentityAndSingleUseTicket(String name, String role) throws Exception {
        var body = login(name);
        var jwt = decoder.decode(body.get("accessToken").asText());
        assertThat(jwt.getSubject()).isEqualTo(body.get("userId").asText());
        assertThat(jwt.getClaimAsString("role")).isEqualTo(role);
        assertThat(body.get("role").asText()).isEqualTo(role);
        assertThat(jwt.getClaimAsString("fleetId")).isEqualTo(body.get("fleetId").textValue());
        assertThat(jwt.getExpiresAt()).isEqualTo(jwt.getIssuedAt().plusSeconds(3600));
        var before = Instant.now();
        var response = mvc.perform(post("/api/v1/auth/stream-token")
                .header("Authorization","Bearer "+jwt.getTokenValue())).andExpect(status().isOk()).andReturn();
        var ticket = mapper.readValue(response.getResponse().getContentAsByteArray(), StreamTokenResponse.class);
        assertThat(ticket.expiresAt()).isBetween(before.plusSeconds(59), Instant.now().plusSeconds(60));
        assertThat(tickets.redeem(ticket.streamToken()).userId().toString()).isEqualTo(jwt.getSubject());
        assertThatThrownBy(() -> tickets.redeem(ticket.streamToken())).isInstanceOf(Failure.class);
    }

    @Test
    void fleetIsolation() throws Exception {
        var manager = login("manager");
        var bearer = "Bearer "+manager.get("accessToken").asText();
        String foreign = "/api/v1/fleets/"+login("manager2").get("fleetId").asText()+"/invoices";
        mvc.perform(get("/api/v1/fleets/{id}/invoices",manager.get("fleetId").asText()).header("Authorization",bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isArray());
        mvc.perform(get(foreign+"?size=10").header("Authorization",bearer))
                .andExpect(status().isForbidden()).andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.errorCode").value("CROSS_TENANT_FORBIDDEN"))
                .andExpect(jsonPath("$.status").value(403)).andExpect(jsonPath("$.title").value("Forbidden"))
                .andExpect(jsonPath("$.type").value("about:blank")).andExpect(jsonPath("$.detail").isString())
                .andExpect(jsonPath("$.instance").value(foreign));
        mvc.perform(get(foreign).header("Authorization","Bearer "+login("asha").get("accessToken").asText()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.errorCode").value("FORBIDDEN"));
        mvc.perform(get(foreign).header("Authorization","Bearer "+login("admin").get("accessToken").asText()))
                .andExpect(status().isOk());
    }

    @Test
    void invalidInputs() throws Exception {
        mvc.perform(post("/api/v1/auth/stream-token").header("Authorization","Bearer invalid"))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.errorCode").value("UNAUTHENTICATED"));
        mvc.perform(post("/api/v1/auth/login").contentType("application/json").content("""
                {"email":"asha@example.in","password":123}
                """)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("INVALID_REQUEST"));
        mvc.perform(post("/api/v1/auth/login").contentType("application/json").content("""
                {"email":"asha@example.in","password":"wrong"}
                """)).andExpect(status().isUnauthorized());
    }
}
