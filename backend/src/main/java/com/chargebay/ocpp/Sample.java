package com.chargebay.ocpp;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.*;
import java.time.Instant;
import java.util.Set;
import static com.chargebay.ocpp.Frames.*;

record Sample(Instant at,Long wh,BigDecimal kw,BigDecimal soc) {
    boolean empty() { return wh==null && kw==null && soc==null; }

    static Sample parse(JsonNode row) {
        var at = timestamp(row);
        var values = row.path("sampledValue");
        require(values.isArray() && !values.isEmpty(),"sampledValue");
        Long wh = null;
        BigDecimal kw = null, soc = null;
        for (var sample : values) {
            String raw = text(sample,"value",65536);
            String name = sample.path("measurand").asText("Energy.Active.Import.Register");
            if (sample.has("phase") || !sample.path("format").asText("Raw").equals("Raw") ||
                    !Set.of("Energy.Active.Import.Register","Power.Active.Import","SoC").contains(name)) continue;
            require(raw.matches("[+]?[0-9]{1,12}([.][0-9]{1,12})?"),"Invalid measurement");
            var value = new BigDecimal(raw);
            switch (name) {
                case "Energy.Active.Import.Register" -> {
                    String unit = sample.path("unit").asText("Wh");
                    require(unit.equals("Wh") || unit.equals("kWh"),"Energy unit");
                    wh = value.movePointRight(unit.equals("kWh")?3:0).setScale(0,RoundingMode.HALF_UP).longValueExact();
                    require(wh<=Integer.MAX_VALUE,"Meter range");
                }
                case "Power.Active.Import" -> {
                    String unit = sample.path("unit").asText("W");
                    require(unit.equals("W") || unit.equals("kW"),"Power unit");
                    kw = value.movePointLeft(unit.equals("W")?3:0).setScale(4,RoundingMode.HALF_UP);
                    require(kw.precision()<=12,"Power range");
                }
                case "SoC" -> {
                    require(sample.path("unit").asText("Percent").equals("Percent") &&
                            value.compareTo(BigDecimal.valueOf(100))<=0,"SoC");
                    soc = value.setScale(2,RoundingMode.HALF_UP);
                }
            }
        }
        return new Sample(at,wh,kw,soc);
    }
}
