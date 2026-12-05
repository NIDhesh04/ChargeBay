package com.chargebay.ocpp;

import com.chargebay.api.Contracts.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.concurrent.*;
import jakarta.annotation.PreDestroy;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

@Component
class WireLog {
    private final OcppMessageLogRepository logs;
    private final ApplicationEventPublisher events;
    private final ExecutorService writer = new ThreadPoolExecutor(1,1,0,TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(512), new ThreadPoolExecutor.CallerRunsPolicy());

    WireLog(OcppMessageLogRepository logs, ApplicationEventPublisher events) {
        this.logs = logs;
        this.events = events;
    }

    void record(SessionRegistry.Link link, OcppDirection direction, JsonNode frame, String action, Long latency) {
        var row = new OcppMessageLog();
        row.chargerId = link.charger().id;
        row.direction = direction;
        row.frame = frame.deepCopy();
        row.action = action;
        row.latencyMs = latency;
        row.errorCode = frame.path(0).asInt()==4 ? frame.path(2).textValue() : null;
        if (frame.path(0).asInt()==2 && "StatusNotification".equals(action)) {
            String error=frame.path(3).path("errorCode").textValue();
            if (!"NoError".equals(error)) row.errorCode=error;
        }
        writer.execute(() -> {
            try {
                logs.save(row);
                var parts = new ArrayList<JsonNode>();
                row.frame.forEach(parts::add);
                events.publishEvent(new OcppFrameEvent(new OcppFrame(row.id,row.chargerId,
                        link.charger().chargePointId,direction,action,parts,row.errorCode,latency,row.createdAt)));
            } catch (RuntimeException ex) {
                org.slf4j.LoggerFactory.getLogger(getClass()).error("Wire log failure for {}",row.chargerId,ex);
            }
        });
    }

    @PreDestroy void close() { writer.close(); }
}
