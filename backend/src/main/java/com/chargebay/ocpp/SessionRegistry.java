package com.chargebay.ocpp;

import com.chargebay.infrastructure.Charger;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

@Component
public class SessionRegistry {
    record Link(Charger charger, ConcurrentWebSocketSessionDecorator socket) {}
    private final ConcurrentHashMap<String,Link> links = new ConcurrentHashMap<>();

    Link install(WebSocketSession raw) {
        raw.setTextMessageSizeLimit(512 * 1024);
        // The decorator checks elapsed send time on contention. Bound a lone blocking write too.
        if (raw instanceof org.springframework.web.socket.adapter.NativeWebSocketSession nativeSession) {
            var transport = nativeSession.getNativeSession(jakarta.websocket.Session.class);
            if (transport != null)
                transport.getUserProperties().put("org.apache.tomcat.websocket.BLOCKING_SEND_TIMEOUT",5000L);
        }
        var charger = (Charger) raw.getAttributes().get("charger");
        var link = new Link(charger,new ConcurrentWebSocketSessionDecorator(raw,5000,512 * 1024));
        raw.getAttributes().put("link",link);
        return links.put(charger.chargePointId,link);
    }

    Link get(String id) { return links.get(id); }
    // Include closed entries too so the soak check can detect stale registry entries.
    public java.util.List<String> registeredPointIds() {
        return links.keySet().stream().sorted().toList();
    }
    boolean current(Link link) { return get(link.charger().chargePointId) == link; }
    void remove(Link link) { links.remove(link.charger().chargePointId,link); }
}
