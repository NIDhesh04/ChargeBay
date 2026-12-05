package com.chargebay.ocpp;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import java.util.UUID;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(value="/api/v1/chargers/{chargerId}", consumes="application/json", produces="application/json")
class CommandController {
    private final Commands commands;
    CommandController(Commands commands) { this.commands = commands; }

    @ModelAttribute
    void validate(@PathVariable String chargerId, jakarta.servlet.http.HttpServletRequest request) {
        if (request.getQueryString()!=null || !chargerId.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"))
            throw new Failure(ErrorCode.INVALID_REQUEST);
    }

    @PostMapping("/remote-start")
    CommandResponse start(@PathVariable UUID chargerId, @Valid @RequestBody RemoteStartRequest body) {
        return commands.start(chargerId,body);
    }

    @PostMapping("/remote-stop")
    CommandResponse stop(@PathVariable UUID chargerId, @Valid @RequestBody RemoteStopRequest body) {
        return commands.stop(chargerId,body);
    }

    @PostMapping("/commands/reset")
    CommandResponse reset(@PathVariable UUID chargerId, @Valid @RequestBody ResetRequest body) {
        return commands.admin(chargerId,body,null);
    }

    @PostMapping("/commands/unlock")
    CommandResponse unlock(@PathVariable UUID chargerId, @Valid @RequestBody UnlockRequest body) {
        return commands.admin(chargerId,null,body);
    }
}
