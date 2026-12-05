package com.chargebay.ocpp;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
class Maintenance {
    private final JdbcTemplate db;
    private final StationState stations;

    Maintenance(JdbcTemplate db, StationState stations) {
        this.db = db;
        this.stations = stations;
    }

    @Scheduled(fixedDelay = 1000)
    void expireClaims() {
        db.queryForList("select distinct charger_id from connectors where claim_expires_at <= now()",UUID.class)
                .forEach(id -> stations.maintain(id,false));
    }

    @Scheduled(fixedDelay = 15000)
    void heartbeatWatchdog() {
        db.queryForList("""
                select id from chargers where status <> 'OFFLINE'
                and last_heartbeat_at < now() - interval '90 seconds'
                """,UUID.class).forEach(id -> stations.maintain(id,true));
    }
}
