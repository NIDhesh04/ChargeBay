package com.chargebay.ocpp;

import com.chargebay.infrastructure.ChargerRepository;
import java.util.Map;
import org.springframework.context.annotation.*;
import org.springframework.http.*;
import org.springframework.http.server.*;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration
@EnableWebSocket
@EnableScheduling
public class GatewayConfig implements WebSocketConfigurer, HandshakeInterceptor {
    private final ChargerRepository chargers;
    private final OcppWebSocketHandler handler;

    public GatewayConfig(ChargerRepository chargers, OcppWebSocketHandler handler) {
        this.chargers = chargers;
        this.handler = handler;
    }

    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ocpp/**").addInterceptors(this);
    }

    public boolean beforeHandshake(ServerHttpRequest req, ServerHttpResponse res,
                                   WebSocketHandler ignored, Map<String,Object> attributes) {
        String path = req.getURI().getRawPath();
        if (!path.matches("/ocpp/[A-Za-z0-9._~-]+") || req.getURI().getRawQuery() != null ||
                !new WebSocketHttpHeaders(req.getHeaders()).getSecWebSocketProtocol().contains("ocpp1.6")) {
            res.setStatusCode(HttpStatus.BAD_REQUEST);
            return false;
        }
        var charger = chargers.findByChargePointId(path.substring(6));
        if (charger.isEmpty()) {
            res.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }
        attributes.put("charger",charger.get());
        return true;
    }

    public void afterHandshake(ServerHttpRequest req, ServerHttpResponse res,
                               WebSocketHandler handler, Exception failure) {}
}
