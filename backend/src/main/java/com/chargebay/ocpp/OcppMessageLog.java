package com.chargebay.ocpp;

import com.chargebay.api.Contracts.OcppDirection;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "ocpp_message_logs")
public class OcppMessageLog {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    public UUID id;
    public UUID chargerId;
    @Enumerated(EnumType.STRING)
    public OcppDirection direction;
    public String action;
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.JSON)
    public JsonNode frame;
    public String errorCode;
    public Long latencyMs;
    public Instant createdAt = Instant.now();
}
