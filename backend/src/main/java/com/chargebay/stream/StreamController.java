package com.chargebay.stream;

import com.chargebay.api.Inputs;
import com.chargebay.security.StreamTickets;
import jakarta.servlet.http.*;
import java.io.IOException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
class StreamController {
    private final StreamTickets tickets;
    private final SseEmitterRegistry registry;
    StreamController(StreamTickets tickets,SseEmitterRegistry registry) {
        this.tickets=tickets;
        this.registry=registry;
    }

    @GetMapping(value="/api/v1/stream",produces="text/event-stream")
    SseEmitter stream(HttpServletRequest req,HttpServletResponse res) throws IOException {
        if ("".equals(req.getParameter("ticket")))
            throw new com.chargebay.api.GlobalExceptionHandler.Failure(com.chargebay.api.Contracts.ErrorCode.INVALID_TICKET);
        var p=tickets.redeem(Inputs.read(req,"ticket").get("ticket"));
        res.setHeader("Cache-Control","no-cache, no-transform");
        res.setHeader("X-Accel-Buffering","no");
        res.setContentType("text/event-stream;charset=UTF-8");
        return registry.subscribe(p);
    }
}
