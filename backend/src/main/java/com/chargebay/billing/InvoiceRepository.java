package com.chargebay.billing;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvoiceRepository extends JpaRepository<Invoice, UUID> {
    @org.springframework.data.jpa.repository.Query("""
        select i.cycle as cycle, count(i) as sessionCount,
               sum(i.energyKwh) as energyKwh, sum(i.totalInr) as totalInr
        from Invoice i where i.fleetId = :fleetId group by i.cycle order by i.cycle desc
        """)
    java.util.List<CycleTotals> totals(UUID fleetId, org.springframework.data.domain.Pageable page);

    @org.springframework.data.jpa.repository.Query("select count(distinct i.cycle) from Invoice i where i.fleetId = :fleetId")
    long countCycles(UUID fleetId);

    interface CycleTotals {
        String getCycle();
        long getSessionCount();
        java.math.BigDecimal getEnergyKwh();
        java.math.BigDecimal getTotalInr();
    }
}
