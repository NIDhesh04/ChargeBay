package com.chargebay.ocpp;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import static com.chargebay.api.Contracts.ErrorCode.*;

@Component
public class CorrelationManager {
    private record Pending(SessionRegistry.Link link, String action, long sent, CompletableFuture<JsonNode> result) {}
    private final ConcurrentHashMap<String,Pending> pending = new ConcurrentHashMap<>();
    private final SessionRegistry registry;
    private final WireLog log;
    private final ObjectMapper mapper;

    CorrelationManager(SessionRegistry registry, WireLog log, ObjectMapper mapper) {
        this.registry = registry;
        this.log = log;
        this.mapper = mapper;
    }

    JsonNode call(String point, UUID command, String action, Object payload) {
        var link = registry.get(point);
        if (link == null || !link.socket().isOpen()) throw new Failure(CHARGER_OFFLINE);
        String id = command.toString();
        JsonNode frame = mapper.valueToTree(List.of(2,id,action,payload));
        var request = new Pending(link,action,System.nanoTime(),new CompletableFuture<>());
        if (pending.putIfAbsent(id,request)!=null) throw new Failure(COMMAND_FAILED);
        try {
            request.result.orTimeout(15,TimeUnit.SECONDS);
            if (!registry.current(link)) throw new Failure(COMMAND_FAILED);
            log.record(link,OcppDirection.OUTBOUND,frame,action,null);
            link.socket().sendMessage(new TextMessage(frame.toString()));
            return request.result.join();
        } catch (CompletionException ex) {
            throw new Failure(ex.getCause() instanceof TimeoutException ? COMMAND_TIMEOUT : COMMAND_FAILED);
        } catch (IOException | RuntimeException ex) {
            throw new Failure(COMMAND_FAILED);
        } finally {
            pending.remove(id,request);
        }
    }

    void receive(SessionRegistry.Link link, JsonNode frame) {
        var request = pending.get(frame.get(1).asText());
        if (request == null || request.link != link) {
            log.record(link,OcppDirection.INBOUND,frame,null,null);
            return;
        }
        log.record(link,OcppDirection.INBOUND,frame,request.action,(System.nanoTime()-request.sent)/1_000_000);
        if (Frames.valid(frame) && frame.get(0).intValue()==3) request.result.complete(frame.get(2));
        else request.result.completeExceptionally(new Failure(COMMAND_FAILED));
    }

    void disconnect(SessionRegistry.Link link) {
        pending.values().forEach(p -> {
            if (p.link == link) p.result.completeExceptionally(new Failure(COMMAND_FAILED));
        });
    }
}
