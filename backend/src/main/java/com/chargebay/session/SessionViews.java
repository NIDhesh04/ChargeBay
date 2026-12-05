package com.chargebay.session;

import com.chargebay.api.Contracts;
import com.chargebay.billing.*;
import com.chargebay.fleet.*;
import com.chargebay.infrastructure.*;
import jakarta.persistence.*;
import java.math.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import static com.chargebay.api.Contracts.decimal;

@Service
public class SessionViews {
    @PersistenceContext EntityManager db;
    private final Settlement settlement;
    public SessionViews(Settlement settlement) { this.settlement=settlement; }

    public Contracts.Vehicle vehicle(Vehicle v,UUID driver) {
        var user = driver==null?null:db.find(UserAccount.class,driver);
        return new Contracts.Vehicle(v.id,v.registration,v.fleetId,driver,user==null?null:user.displayName);
    }

    public Contracts.MeterUpdate meter(ChargingSession s) {
        BigDecimal power=null;
        if (s.status==Contracts.SessionStatus.ACTIVE) {
            power=s.pausedByLoadManager?BigDecimal.ZERO:db.createQuery("""
                    select powerKw from MeterReading where sessionId=:id and powerKw is not null
                    order by recordedAt desc,ingestionOrder desc
                    """,BigDecimal.class).setParameter("id",s.id).setMaxResults(1).getResultStream()
                    .findFirst().orElse(null);
        }
        return new Contracts.MeterUpdate(s.id,decimal(power,3),decimal(s.kwhDelivered,3),
                s.endSocPct,decimal(settlement.runningCost(s),2),s.updatedAt);
    }

    public Contracts.Session summary(ChargingSession s) {
        var meter=meter(s);
        var site=db.find(Site.class,db.find(Charger.class,s.chargerId).siteId);
        var bay=db.find(Connector.class,s.connectorId);
        long micros=Math.max(0,ChronoUnit.MICROS.between(s.startedAt,s.endedAt==null?s.updatedAt:s.endedAt));
        String average=micros==0?null:decimal(s.kwhDelivered.multiply(BigDecimal.valueOf(3_600_000_000L))
                .divide(BigDecimal.valueOf(micros),3,RoundingMode.HALF_UP),3);
        return new Contracts.Session(s.id,meter.powerKw(),meter.energyKwh(),meter.socPct(),meter.runningCostInr(),
                s.updatedAt,site.id,site.name,s.chargerId,bay.connectorNo,assignment(s),
                s.status,s.startedAt,s.endedAt,micros/1_000_000,s.startSocPct,average);
    }

    public Contracts.SessionDetail detail(ChargingSession s) {
        var v=summary(s);
        var readings=db.createQuery("""
                from MeterReading where sessionId=:id order by recordedAt,
                case kind when 'START' then 0 when 'SAMPLE' then 1 else 2 end, ingestionOrder
                """,MeterReading.class).setParameter("id",s.id).getResultList().stream()
                .map(r -> new Contracts.MeterReading(r.recordedAt,r.kind,r.meterWh,decimal(r.powerKw,3),r.socPct)).toList();
        return new Contracts.SessionDetail(v.sessionId(),v.powerKw(),v.energyKwh(),v.socPct(),v.runningCostInr(),
                v.updatedAt(),v.siteId(),v.siteName(),v.chargerId(),v.connectorNo(),v.vehicle(),v.status(),
                v.startedAt(),v.endedAt(),v.durationSeconds(),v.startSocPct(),v.averageKw(),readings,
                s.endedAt==null?null:receipt(s.id));
    }

    private Contracts.Vehicle assignment(ChargingSession s) {
        if (s.vehicleRegistration==null) return vehicle(db.find(Vehicle.class,s.vehicleId),s.driverId);
        return new Contracts.Vehicle(s.vehicleId,s.vehicleRegistration,s.fleetId,s.driverId,s.driverDisplayName);
    }

    private Contracts.Receipt receipt(UUID id) {
        var invoice = db.createQuery("from Invoice where sessionId=:id",Invoice.class)
                .setParameter("id",id).getSingleResult();
        var lines = db.createQuery("from InvoiceLine where invoiceId=:id",InvoiceLine.class)
                .setParameter("id",invoice.id).getResultList().stream()
                .sorted(Comparator.comparing(line -> line.slab))
                .map(l -> new Contracts.TariffLine(l.slab,decimal(l.rateInr,2),decimal(l.energyKwh,3),decimal(l.amountInr,2)))
                .toList();
        return new Contracts.Receipt(invoice.id,invoice.cycle,invoice.issuedAt,lines,
                decimal(invoice.energyInr,2),invoice.idleMinutes,decimal(invoice.idleInr,2),
                decimal(invoice.cgstInr,2),decimal(invoice.sgstInr,2),decimal(invoice.totalInr,2));
    }
}
