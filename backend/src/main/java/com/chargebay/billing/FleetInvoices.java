package com.chargebay.billing;

import static com.chargebay.api.Contracts.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.fleet.FleetRepository;
import com.chargebay.security.TenantGuard;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class FleetInvoices {
    private final TenantGuard guard;
    private final FleetRepository fleets;
    private final InvoiceRepository invoices;

    public FleetInvoices(TenantGuard guard, FleetRepository fleets, InvoiceRepository invoices) {
        this.guard = guard;
        this.fleets = fleets;
        this.invoices = invoices;
    }

    @GetMapping(value = "/api/v1/fleets/{fleetId}/invoices", produces = "application/json")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<FleetInvoice> list(@PathVariable String fleetId, HttpServletRequest request)
            throws java.io.IOException {
        UUID id;
        try {
            id = UUID.fromString(fleetId);
        } catch (IllegalArgumentException ex) {
            throw new Failure(ErrorCode.INVALID_REQUEST);
        }
        if (!id.toString().equals(fleetId)) throw new Failure(ErrorCode.INVALID_REQUEST);
        UUID scoped = guard.fleet(id);
        if (!fleets.existsById(scoped)) throw new Failure(ErrorCode.NOT_FOUND);
        var params = request.getParameterMap();
        if (!Set.of("page","size").containsAll(params.keySet()) || request.getInputStream().read() != -1)
            throw new Failure(ErrorCode.INVALID_REQUEST);
        int page = number(params.get("page"), 0);
        int size = number(params.get("size"), 20);
        if (size < 1 || size > 100) throw new Failure(ErrorCode.INVALID_REQUEST);
        long total = invoices.countCycles(scoped);
        long pages = Math.ceilDiv(total, size);
        List<FleetInvoice> content = page >= pages ? List.of() :
                invoices.totals(scoped, PageRequest.of(page, size)).stream()
                        .map(row -> new FleetInvoice(scoped, row.getCycle(), row.getSessionCount(),
                                decimal(row.getEnergyKwh(), 3), decimal(row.getTotalInr(), 2))).toList();
        return new PageResponse<>(content, page, size, total, pages);
    }

    private int number(String[] values, int fallback) {
        if (values == null) return fallback;
        if (values.length != 1 || !values[0].matches("[0-9]+")) throw new Failure(ErrorCode.INVALID_REQUEST);
        try {
            return Integer.parseInt(values[0]);
        } catch (NumberFormatException ex) {
            throw new Failure(ErrorCode.INVALID_REQUEST);
        }
    }
}
