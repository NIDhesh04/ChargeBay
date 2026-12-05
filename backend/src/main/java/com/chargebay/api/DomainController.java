package com.chargebay.api;

import com.chargebay.billing.Statements;
import com.chargebay.ocpp.LoadManager;
import com.chargebay.ocpp.Reconciliation;
import com.chargebay.security.TenantGuard;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import static com.chargebay.api.Contracts.ErrorCode.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;

@RestController
@RequestMapping("/api/v1")
class DomainController {
    private final TenantGuard guard;
    private final Reconciliation recovery;
    private final LoadManager manager;
    private final Statements statements;

    DomainController(TenantGuard guard, Reconciliation recovery, LoadManager manager, Statements statements) {
        this.guard=guard;
        this.recovery=recovery;
        this.manager=manager;
        this.statements=statements;
    }

    @ModelAttribute
    void check(@PathVariable String id,HttpServletRequest request) throws IOException {
        if (!id.matches("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}") ||
                request.getQueryString()!=null || request.getInputStream().read()!=-1)
            throw new Failure(INVALID_REQUEST);
    }

    @PostMapping(value="/sessions/{id}/reconcile",produces="application/json")
    Contracts.SessionDetail reconcile(@PathVariable UUID id) {
        if (guard.current().role()!=Contracts.Role.CPO_ADMIN) throw new Failure(FORBIDDEN);
        return recovery.reconcile(id,false);
    }

    @GetMapping(value="/sites/{id}/load",produces="application/json")
    Contracts.Load load(@PathVariable UUID id) {
        guard.site(id);
        return manager.load(id);
    }

    @GetMapping(value="/fleets/{id}/invoices/{cycle}/pdf",produces="application/pdf")
    void pdf(@PathVariable UUID id,@PathVariable String cycle,HttpServletResponse response) throws IOException {
        statements.export(guard.fleet(id),cycle,true,response);
    }

    @GetMapping(value="/fleets/{id}/invoices/{cycle}/csv",produces="text/csv")
    void csv(@PathVariable UUID id,@PathVariable String cycle,HttpServletResponse response) throws IOException {
        statements.export(guard.fleet(id),cycle,false,response);
    }
}
