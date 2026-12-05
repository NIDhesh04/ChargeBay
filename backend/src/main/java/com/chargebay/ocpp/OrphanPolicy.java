package com.chargebay.ocpp;

import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name="chargebay.auto-reconcile",havingValue="true")
class OrphanPolicy {
    private final JdbcTemplate db;
    private final Reconciliation recovery;
    OrphanPolicy(JdbcTemplate db, Reconciliation recovery) { this.db=db; this.recovery=recovery; }

    @Scheduled(fixedDelay=15000)
    void closeExpired() {
        var ids = db.queryForList("""
                select s.id from charging_sessions s join chargers c on s.charger_id=c.id
                where s.status='ORPHANED' and c.status='OFFLINE'
                and c.offline_since <= now()-interval '15 minutes'
                """,UUID.class);
        for (var id : ids) {
            try { recovery.reconcile(id,true); }
            catch (RuntimeException failed) {
                org.slf4j.LoggerFactory.getLogger(getClass()).error("Cannot reconcile {}",id,failed);
            }
        }
    }
}
