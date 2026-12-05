package com.chargebay.simulator;

import com.chargebay.api.Contracts.*;
import com.chargebay.api.Inputs;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.security.TenantGuard;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@Profile("demo")
@ConditionalOnProperty(name="chargebay.simulator.enabled",matchIfMissing=true,havingValue="true")
@RestController
class SimulatorController {
    private final VirtualDepot depot;
    private final TenantGuard guard;
    SimulatorController(VirtualDepot depot,TenantGuard guard) {
        this.depot=depot;
        this.guard=guard;
    }

    @PostMapping(value="/api/v1/simulator/scenarios/{action}",produces="application/json")
    @ResponseStatus(HttpStatus.ACCEPTED)
    ScenarioResponse scenario(@PathVariable String action,HttpServletRequest request) throws IOException {
        Inputs.read(request);
        if (guard.current().role()!=Role.CPO_ADMIN) throw new Failure(ErrorCode.FORBIDDEN);
        var scenario=switch (action) {
            case "start-dc" -> SimulatorScenario.START_DC;
            case "drop-4g" -> SimulatorScenario.DROP_4G;
            case "fault" -> SimulatorScenario.fault;
            case "peak-load" -> SimulatorScenario.PEAK_LOAD;
            case "recover-all" -> SimulatorScenario.RECOVER_ALL;
            default -> throw new Failure(ErrorCode.NOT_FOUND);
        };
        depot.enqueue(scenario);
        return new ScenarioResponse(scenario,true);
    }
}
