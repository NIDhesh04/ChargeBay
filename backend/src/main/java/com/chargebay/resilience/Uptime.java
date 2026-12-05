package com.chargebay.resilience;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class Uptime {
    private final JdbcTemplate db;
    public Uptime(JdbcTemplate db) { this.db = db; }

    public BigDecimal charger(UUID id, Instant start, Instant end) { return percent("c.id",id,start,end); }
    public BigDecimal site(UUID id, Instant start, Instant end) { return percent("c.site_id",id,start,end); }

    public static BigDecimal downtime(BigDecimal uptime) {
        return uptime==null ? null : BigDecimal.valueOf(100).subtract(uptime);
    }

    private BigDecimal percent(String key, UUID id, Instant start, Instant end) {
        if (!start.isBefore(end)) throw new IllegalArgumentException("Empty uptime window");
        // Fetch only in-window changes and the last known state before the window.
        return db.queryForObject("""
            with bounds as (select ?::timestamptz lo, ?::timestamptz hi),
            spans as (
                select new_status, greatest(changed_at,lo) as began,
                       lead(changed_at,1,hi) over (partition by c.id order by changed_at,event_order) as ended
                from bounds cross join chargers c cross join lateral (
                    (select * from charger_uptime_events where charger_id=c.id and changed_at<lo
                     order by changed_at desc,event_order desc limit 1)
                    union all
                    select * from charger_uptime_events where charger_id=c.id and changed_at>=lo and changed_at<hi
                ) e where %s=?
            ), durations as (
                select new_status, extract(epoch from ended-began) seconds from spans
            )
            select round(100*sum(case when new_status in ('OFFLINE','FAULTED','UNAVAILABLE')
                         then 0 else seconds end)/nullif(sum(seconds),0),2) from durations
            """.formatted(key),BigDecimal.class,Timestamp.from(start),Timestamp.from(end),id);
    }
}
