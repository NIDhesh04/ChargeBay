package com.chargebay.billing;

import com.chargebay.api.Contracts.TariffSlab;
import com.chargebay.session.*;
import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

@Service
public class Settlement {
    public static final int GRACE_MINUTES=15;
    public static final BigDecimal IDLE_RATE=new BigDecimal("2.00");
    public static final BigDecimal GST_COMPONENT=new BigDecimal("0.09");
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    @PersistenceContext EntityManager db;

    public void finishing(ChargingSession session, Instant at, boolean finishing) {
        if (finishing && session.finishingSince==null) session.finishingSince = at;
        if (!finishing && session.finishingSince!=null && !at.isBefore(session.finishingSince)) {
            db.createNativeQuery("insert into finishing_intervals values (:id,:start,:end)")
                    .setParameter("id",session.id).setParameter("start",session.finishingSince)
                    .setParameter("end",at).executeUpdate();
            session.finishingSince = null;
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void close(ChargingSession session) {
        var quote = quote(session,session.endedAt);
        var invoice = quote.invoice();
        session.totalAmountInr = invoice.totalInr;
        db.persist(invoice);
        db.flush();
        for (var line : quote.lines()) {
            line.invoiceId = invoice.id;
            db.persist(line);
        }
    }

    public BigDecimal runningCost(ChargingSession session) {
        return session.endedAt==null ? quote(session,session.updatedAt).invoice().totalInr : session.totalAmountInr;
    }

    private record Quote(Invoice invoice, List<InvoiceLine> lines) {}

    private Quote quote(ChargingSession session, Instant end) {
        var rules = db.createQuery("from TariffRule",TariffRule.class).getResultList();
        var readings = db.createQuery("""
                from MeterReading where sessionId=:id and measuredEnergy=true order by recordedAt, ingestionOrder
                """, MeterReading.class).setParameter("id",session.id).getResultList();
        var shares = new EnumMap<TariffSlab,BigDecimal>(TariffSlab.class);
        for (var rule : rules) shares.put(rule.slab,BigDecimal.ZERO);
        for (int i=1; i<readings.size(); i++) split(readings.get(i-1),readings.get(i),rules,shares);
        var quantities = wholeWh(shares,readings.getLast().meterWh-session.meterStartWh);

        var invoice = new Invoice();
        invoice.issuedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
        invoice.sessionId = session.id;
        invoice.fleetId = session.fleetId;
        invoice.cycle = YearMonth.from(invoice.issuedAt.atZone(IST)).toString();
        invoice.energyKwh = session.kwhDelivered;
        invoice.energyInr = BigDecimal.ZERO;
        var lines = new ArrayList<InvoiceLine>();
        for (var rule : rules) {
            long wh = quantities.get(rule.slab);
            if (wh==0) continue;
            var line = new InvoiceLine();
            line.slab = rule.slab;
            line.rateInr = rule.rateInr;
            line.energyKwh = BigDecimal.valueOf(wh,3);
            line.amountInr = paise(line.energyKwh.multiply(rule.rateInr));
            invoice.energyInr = invoice.energyInr.add(line.amountInr);
            lines.add(line);
        }
        // Keep pre-V5 accumulated time. Clip every new interval at the actual stop boundary.
        long idle = session.finishingMillis + ((Number)db.createNativeQuery("""
                select coalesce(sum(extract(epoch from (least(ended_at,:stop)-began_at))*1000),0)
                from finishing_intervals where session_id=:id and began_at < :stop
                """).setParameter("id",session.id).setParameter("stop",end).getSingleResult()).longValue();
        if (session.finishingSince!=null)
            idle += Math.max(0,Duration.between(session.finishingSince,end).toMillis());
        idle = Math.min(idle,Duration.between(session.startedAt,end).toMillis());
        invoice.idleMinutes = Math.toIntExact(Math.max(0,idle/60000-GRACE_MINUTES));
        invoice.idleInr = IDLE_RATE.multiply(BigDecimal.valueOf(invoice.idleMinutes));
        var subtotal = invoice.energyInr.add(invoice.idleInr);
        invoice.cgstInr = invoice.sgstInr = paise(subtotal.multiply(GST_COMPONENT));
        invoice.totalInr = subtotal.add(invoice.cgstInr).add(invoice.sgstInr);
        return new Quote(invoice,lines);
    }

    private static BigDecimal paise(BigDecimal value) { return value.setScale(2,RoundingMode.HALF_UP); }

    private static void split(MeterReading start, MeterReading end, List<TariffRule> rules,
                              Map<TariffSlab,BigDecimal> shares) {
        long wh = end.meterWh-start.meterWh;
        if (wh==0) return;
        Instant cursor = start.recordedAt;
        long duration = ChronoUnit.MICROS.between(cursor,end.recordedAt);
        do {
            var local = cursor.atZone(IST);
            var time = local.toLocalTime();
            var rule = rules.stream().filter(r -> r.startLocal.isBefore(r.endLocal)
                    ? !time.isBefore(r.startLocal) && time.isBefore(r.endLocal)
                    : !time.isBefore(r.startLocal) || time.isBefore(r.endLocal)).findFirst().orElseThrow();
            var boundary = local.with(rule.endLocal);
            if (!boundary.isAfter(local)) boundary = boundary.plusDays(1);
            var until = boundary.toInstant().isBefore(end.recordedAt)?boundary.toInstant():end.recordedAt;
            var share = BigDecimal.valueOf(wh);
            if (duration>0) share = share.multiply(BigDecimal.valueOf(ChronoUnit.MICROS.between(cursor,until)))
                    .divide(BigDecimal.valueOf(duration),24,RoundingMode.HALF_UP);
            shares.merge(rule.slab,share,BigDecimal::add);
            cursor = until;
        } while (cursor.isBefore(end.recordedAt));
    }

    private static Map<TariffSlab,Long> wholeWh(Map<TariffSlab,BigDecimal> shares,long total) {
        var amounts = new EnumMap<TariffSlab,Long>(TariffSlab.class);
        shares.forEach((slab,value) -> amounts.put(slab,value.longValue()));
        long remainder = total-amounts.values().stream().mapToLong(Long::longValue).sum();
        shares.keySet().stream().sorted(Comparator
                .comparing((TariffSlab key) -> shares.get(key).remainder(BigDecimal.ONE)).reversed()
                .thenComparing(Comparator.naturalOrder())).limit(remainder)
                .forEach(key -> amounts.merge(key,1L,Long::sum));
        return amounts;
    }
}
