package com.chargebay.ocpp;

import com.chargebay.api.Contracts.OcppDirection;
import com.fasterxml.jackson.databind.*;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;

@Component
public class OcppWebSocketHandler extends TextWebSocketHandler implements SubProtocolCapable {
    private final SessionRegistry registry;
    private final CorrelationManager replies;
    private final ActionRouter router;
    private final ObjectMapper mapper;
    private final WireLog log;

    OcppWebSocketHandler(SessionRegistry registry, CorrelationManager replies, ActionRouter router,
                         ObjectMapper mapper, WireLog log) {
        this.registry = registry;
        this.replies = replies;
        this.router = router;
        this.mapper = mapper;
        this.log = log;
    }

    public List<String> getSubProtocols() { return List.of("ocpp1.6"); }

    public void afterConnectionEstablished(WebSocketSession socket) throws Exception {
        var old = registry.install(socket);
        if (old != null) {
            replies.disconnect(old);
            old.socket().close(CloseStatus.NORMAL);
        }
    }

    public void afterConnectionClosed(WebSocketSession socket, CloseStatus status) {
        var link = (SessionRegistry.Link) socket.getAttributes().get("link");
        if (link != null) {
            registry.remove(link);
            replies.disconnect(link);
        }
    }

    protected void handleTextMessage(WebSocketSession socket, TextMessage message) throws Exception {
        var link = (SessionRegistry.Link) socket.getAttributes().get("link");
        if (!registry.current(link)) return;
        long start = System.nanoTime();
        JsonNode frame;
        try {
            frame = mapper.readTree(message.getPayload());
        } catch (com.fasterxml.jackson.core.JsonProcessingException invalid) {
            link.socket().close(CloseStatus.BAD_DATA);
            return;
        }
        if (!Frames.hasId(frame)) {
            link.socket().close(CloseStatus.PROTOCOL_ERROR);
            return;
        }
        int type = frame.get(0).asInt();
        if (type==3 || type==4) {
            replies.receive(link,frame);
            return;
        }
        String id = frame.get(1).textValue();
        String action = frame.path(2).textValue();
        log.record(link,OcppDirection.INBOUND,frame,action,null);
        Object response;
        try {
            if (!Frames.valid(frame)) throw new Frames.Fault("FormationViolation","Invalid CALL");
            response = List.of(3,id,router.route(link.charger().id,action,frame.get(3)));
        } catch (Frames.Fault fault) {
            response = List.of(4,id,fault.code,fault.getMessage(),Map.of());
        } catch (RuntimeException ex) {
            org.slf4j.LoggerFactory.getLogger(getClass()).error("Charger request failed",ex);
            response = List.of(4,id,"InternalError","Request failed",Map.of());
        }
        JsonNode result = mapper.valueToTree(response);
        log.record(link,OcppDirection.OUTBOUND,result,action,(System.nanoTime()-start)/1_000_000);
        link.socket().sendMessage(new TextMessage(result.toString()));
    }
}
