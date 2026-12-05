package com.chargebay.api;

import com.chargebay.billing.Settlement;
import com.chargebay.security.TenantGuard;
import com.chargebay.simulator.VirtualDepot;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import static com.chargebay.api.Contracts.*;

@RestController
@RequestMapping(value="/api/v1", produces="application/json")
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class PortalReads {
    record FleetName(UUID fleetId,String name) {}
    record Statement(UUID fleetId,String cycle,long sessionCount,String energyKwh,String energySubtotalInr,
                     String idleInr,String cgstInr,String sgstInr,String totalInr) {}
    record SiteTotals(UUID siteId,String sanctionedKw,String billedKwh,String billedInr) {}
    record Eligible(UUID vehicleId,boolean type2,boolean ccs2) {}
    record Rate(TariffSlab slab,String start,String end,String rateInr) {}
    record Portal(String day,List<SiteTotals> sites,List<Eligible> eligible,List<Rate> rates,
                  int graceMinutes,String idleRateInr,int gstComponentPct,boolean simulator,List<String> virtualPoints) {}

    private final JdbcTemplate db;
    private final TenantGuard guard;
    private final ObjectProvider<VirtualDepot> simulator;

    PortalReads(JdbcTemplate db,TenantGuard guard,ObjectProvider<VirtualDepot> simulator) {
        this.db=db;
        this.guard=guard;
        this.simulator=simulator;
    }

    @GetMapping("/fleets")
    public List<FleetName> fleets(HttpServletRequest request) throws IOException {
        Inputs.read(request);
        UUID fleet=guard.current().fleetId();
        return db.query("select id,name from fleets where (?::uuid is null or id=?) order by name,id",
                (r,i)->new FleetName(r.getObject(1,UUID.class),r.getString(2)),fleet,fleet);
    }

    @GetMapping("/fleets/{id}/statements")
    public List<Statement> statements(@PathVariable String id,HttpServletRequest request) throws IOException {
        Inputs.read(request);
        UUID fleet=guard.fleet(Inputs.uuid(id));
        if (!db.queryForObject("select exists(select 1 from fleets where id=?)",Boolean.class,fleet))
            throw new GlobalExceptionHandler.Failure(ErrorCode.NOT_FOUND);
        return db.query("""
                select cycle,count(*),sum(energy_kwh),sum(energy_inr),sum(idle_inr),
                       sum(cgst_inr),sum(sgst_inr),sum(total_inr)
                from invoices where fleet_id=? group by cycle order by cycle desc
                """,(r,i)->new Statement(fleet,r.getString(1),r.getLong(2),decimal(r.getBigDecimal(3),3),
                decimal(r.getBigDecimal(4),2),decimal(r.getBigDecimal(5),2),decimal(r.getBigDecimal(6),2),
                decimal(r.getBigDecimal(7),2),decimal(r.getBigDecimal(8),2)),fleet);
    }

    @GetMapping("/portal")
    public Portal portal(HttpServletRequest request) throws IOException {
        Inputs.read(request);
        UUID fleet=guard.current().fleetId();
        var zone=ZoneId.of("Asia/Kolkata");
        var day=LocalDate.now(zone);
        var sites=db.query("""
                select d.id,d.sanctioned_limit_kw,coalesce(sum(i.energy_kwh),0),coalesce(sum(i.total_inr),0)
                from sites d left join chargers c on c.site_id=d.id
                left join charging_sessions s on s.charger_id=c.id
                left join invoices i on i.session_id=s.id and i.issued_at>=? and i.issued_at<?
                     and (?::uuid is null or i.fleet_id=?)
                where (?::uuid is null or d.id in (select site_id from fleet_sites where fleet_id=?))
                group by d.id
                """,(r,i)->new SiteTotals(r.getObject(1,UUID.class),decimal(r.getBigDecimal(2),3),
                decimal(r.getBigDecimal(3),3),decimal(r.getBigDecimal(4),2)),
                day.atStartOfDay(zone).toOffsetDateTime(),day.plusDays(1).atStartOfDay(zone).toOffsetDateTime(),
                fleet,fleet,fleet,fleet);
        var eligible=db.query("""
                select v.id,v.supports_type2,v.supports_ccs2 from vehicles v
                where (?::uuid is null or v.fleet_id=?) and trim(v.rfid_tag)<>''
                and not exists (select 1 from charging_sessions s where s.status='ACTIVE'
                                and (s.vehicle_id=v.id or s.driver_id=v.driver_id))
                and not exists (select 1 from connectors c where c.claim_expires_at>now()
                                and (c.claim_vehicle_id=v.id or c.claim_driver_id=v.driver_id))
                """,(r,i)->new Eligible(r.getObject(1,UUID.class),r.getBoolean(2),r.getBoolean(3)),fleet,fleet);
        var rates=db.query("select slab,start_local,end_local,rate_inr from tariff_rules order by start_local",
                (r,i)->new Rate(TariffSlab.valueOf(r.getString(1)),r.getTime(2).toLocalTime().toString(),
                        r.getTime(3).toLocalTime().toString(),decimal(r.getBigDecimal(4),2)));
        var depot=fleet==null?simulator.getIfAvailable():null;
        return new Portal(day.toString(),sites,eligible,rates,Settlement.GRACE_MINUTES,
                decimal(Settlement.IDLE_RATE,2),Settlement.GST_COMPONENT.movePointRight(2).intValueExact(),
                depot!=null,depot==null?List.of():depot.virtualPoints());
    }
}
