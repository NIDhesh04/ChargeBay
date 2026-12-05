package com.chargebay.ocpp;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;

final class Frames {
    private static final java.util.Map<String, java.util.Set<String>> FIELDS = java.util.Map.of(
            "BootNotification", java.util.Set.of("chargePointVendor","chargePointModel","chargePointSerialNumber",
                    "chargeBoxSerialNumber","firmwareVersion","iccid","imsi","meterType","meterSerialNumber"),
            "Heartbeat", java.util.Set.of(),
            "StatusNotification", java.util.Set.of("connectorId","status","errorCode","info","timestamp","vendorId","vendorErrorCode"),
            "Authorize", java.util.Set.of("idTag"),
            "StartTransaction", java.util.Set.of("connectorId","idTag","timestamp","meterStart","reservationId"),
            "MeterValues", java.util.Set.of("connectorId","transactionId","meterValue"),
            "StopTransaction", java.util.Set.of("idTag","transactionId","timestamp","meterStop","reason","transactionData"));

    static void validate(String action, JsonNode payload) {
        var allowed = FIELDS.get(action);
        if (allowed==null) throw new Fault("NotImplemented","Unknown action");
        payload.fields().forEachRemaining(field -> {
            require(allowed.contains(field.getKey()),"Unexpected property");
            var value = field.getValue();
            boolean valid = switch (field.getKey()) {
                case "connectorId","transactionId","meterStart","meterStop","reservationId" -> value.isInt();
                case "transactionData","meterValue" -> value.isArray();
                default -> value.isTextual();
            };
            if (!valid) throw new Fault("TypeConstraintViolation",field.getKey());
        });
    }

    static class Fault extends RuntimeException {
        final String code;
        Fault(String code, String message) { super(message); this.code = code; }
    }

    static void require(boolean ok, String message) {
        if (!ok) throw new Fault("PropertyConstraintViolation",message);
    }

    static String text(JsonNode p, String name, int max) {
        var value = p.path(name);
        require(value.isTextual() && !value.asText().isBlank() && value.asText().length() <= max,name);
        return value.textValue();
    }

    static int integer(JsonNode p, String name, int min) {
        var value = p.path(name);
        require(value.isIntegralNumber() && value.canConvertToInt() && value.intValue() >= min,name);
        return value.intValue();
    }

    static Instant timestamp(JsonNode p) {
        try {
            var instant = Instant.parse(text(p,"timestamp",40)).truncatedTo(java.time.temporal.ChronoUnit.MICROS);
            require(instant.isAfter(Instant.EPOCH) && instant.isBefore(Instant.parse("2100-01-01T00:00:00Z")),"timestamp");
            return instant;
        } catch (java.time.DateTimeException invalid) {
            throw new Fault("PropertyConstraintViolation","timestamp");
        }
    }

    static boolean hasId(JsonNode f) {
        return f.isArray() && f.path(1).isTextual() && !f.get(1).asText().isBlank()
                && f.get(1).asText().length() <= 36;
    }

    static boolean valid(JsonNode f) {
        if (!hasId(f) || !f.path(0).isInt()) return false;
        return switch (f.get(0).intValue()) {
            case 2 -> f.size()==4 && f.get(2).isTextual() && !f.get(2).asText().isBlank() && f.get(3).isObject();
            case 3 -> f.size()==3 && f.get(2).isObject();
            case 4 -> f.size()==5 && f.get(2).isTextual() && !f.get(2).asText().isBlank()
                    && f.get(3).isTextual() && f.get(4).isObject();
            default -> false;
        };
    }
}
