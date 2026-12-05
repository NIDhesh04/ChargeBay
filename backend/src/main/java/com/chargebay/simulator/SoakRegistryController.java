package com.chargebay.simulator;

import com.chargebay.api.Inputs;
import com.chargebay.ocpp.SessionRegistry;
import com.chargebay.security.TenantGuard;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.List;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.*;

@RestController
@Profile("demo")
class SoakRegistryController {
    private final SessionRegistry registry;
    private final TenantGuard guard;

    SoakRegistryController(SessionRegistry registry, TenantGuard guard) {
        this.registry = registry;
        this.guard = guard;
    }

    @GetMapping("/api/v1/simulator/soak-registry")
    List<String> sockets(HttpServletRequest request) throws IOException {
        Inputs.read(request);
        if (guard.current().role() != com.chargebay.api.Contracts.Role.CPO_ADMIN)
            throw new com.chargebay.api.GlobalExceptionHandler.Failure(com.chargebay.api.Contracts.ErrorCode.FORBIDDEN);
        return registry.registeredPointIds().stream().filter(id -> id.matches("SOAK-[0-9]{3}")).toList();
    }
}
