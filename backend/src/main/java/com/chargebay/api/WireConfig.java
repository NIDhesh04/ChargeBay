package com.chargebay.api;

import com.fasterxml.jackson.databind.cfg.*;
import com.fasterxml.jackson.databind.type.LogicalType;
import java.time.Clock;
import org.springframework.boot.autoconfigure.jackson.Jackson2ObjectMapperBuilderCustomizer;
import org.springframework.context.annotation.*;

@Configuration
public class WireConfig {
    @Bean Clock clock() { return Clock.systemUTC(); }

    @Bean Jackson2ObjectMapperBuilderCustomizer strictStrings() {
        return builder -> builder.deserializerByType(java.util.UUID.class,
                new com.fasterxml.jackson.databind.JsonDeserializer<java.util.UUID>() {
                    @Override
                    public java.util.UUID deserialize(com.fasterxml.jackson.core.JsonParser parser,
                            com.fasterxml.jackson.databind.DeserializationContext context) throws java.io.IOException {
                        String value = parser.getValueAsString();
                        if (value == null || !value.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"))
                            return context.reportInputMismatch(java.util.UUID.class,"Expected canonical UUID");
                        return java.util.UUID.fromString(value);
                    }
                }).serializerByType(java.time.Instant.class,
                new com.fasterxml.jackson.databind.JsonSerializer<java.time.Instant>() {
                    @Override
                    public void serialize(java.time.Instant instant, com.fasterxml.jackson.core.JsonGenerator out,
                                          com.fasterxml.jackson.databind.SerializerProvider provider)
                            throws java.io.IOException {
                        out.writeString(instant.truncatedTo(java.time.temporal.ChronoUnit.MICROS).toString());
                    }
                }).postConfigurer(mapper -> {
            var strings = mapper.coercionConfigFor(LogicalType.Textual);
            for (var shape : new CoercionInputShape[]{CoercionInputShape.Integer,
                    CoercionInputShape.Float, CoercionInputShape.Boolean}) {
                strings.setCoercion(shape, CoercionAction.Fail);
            }
        });
    }
}
