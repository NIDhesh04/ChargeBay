package com.chargebay.ocpp;

import com.chargebay.api.Contracts;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.infrastructure.*;
import com.chargebay.resilience.*;
import com.chargebay.session.ChargingSession;
import jakarta.persistence.*;
import java.math.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import static com.chargebay.api.Contracts.ConnectorStatus.*;
import static com.chargebay.api.Contracts.decimal;

@Service
public class LoadManager {
    private final Commands commands;
    private final StationState stations;
    private final Uptime uptime;
    private final JdbcTemplate sql;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate tx;
    private final Clock clock;
    @PersistenceContext EntityManager db;
    private final Set<UUID> working = ConcurrentHashMap.newKeySet();
    private final Map<UUID,Snapshot> published = new ConcurrentHashMap<>();
    private final ExecutorService workers = Executors.newVirtualThreadPerTaskExecutor();

    LoadManager(Commands commands, StationState stations, Uptime uptime, JdbcTemplate sql,
                ApplicationEventPublisher events, PlatformTransactionManager manager, Clock clock) {
        this.commands=commands;
        this.stations=stations;
        this.uptime=uptime;
        this.sql=sql;
        this.events=events;
        this.tx=new TransactionTemplate(manager);
        this.clock=clock;
    }

    @jakarta.annotation.PreDestroy void shutdown() { workers.close(); }

    // Coalesce committed meter/status changes and handle time-based decisions even without new frames.
    @Scheduled(fixedDelay=1000)
    void tick() {
        for (var id : sql.queryForList("select id from sites",UUID.class)) {
            if (!working.add(id)) continue;
            workers.submit(() -> {
                try { cycle(id); }
                catch (RuntimeException failed) {
                    org.slf4j.LoggerFactory.getLogger(getClass()).error("Load control failed at {}",id,failed);
                } finally { working.remove(id); }
            });
        }
    }

    private record Dispatch(UUID station, UUID session, int watts, boolean retry) {}
    private record Snapshot(Contracts.Load load, List<Contracts.Charger> chargers) {}

    private void cycle(UUID site) {
        var dispatch = tx.execute(t -> prepare(site));
        publish(site);
        if (dispatch==null) return;
        Contracts.ErrorCode error = null;
        try { commands.setChargingProfile(dispatch.session,dispatch.watts); }
        catch (Failure failed) { error=failed.code; }
        var outcome = error;
        tx.executeWithoutResult(t -> {
            var station = stations.lock(dispatch.station);
            var s = db.find(ChargingSession.class,dispatch.session);
            if (s.status!=Contracts.SessionStatus.ACTIVE || s.pendingWatts==null) return;
            if (outcome==null) {
                s.profileAccepted=true;
                confirm(s,db.find(Connector.class,s.connectorId),station);
            } else {
                // A lost reply may have changed hardware. Retain and retry the same profile
                // before spending any potentially released capacity.
                if (!dispatch.retry && outcome!=Contracts.ErrorCode.COMMAND_TIMEOUT &&
                        outcome!=Contracts.ErrorCode.COMMAND_FAILED) s.pendingWatts=null;
                stations.alert(station,s.id,Contracts.AlertType.FAULT);
            }
        });
        publish(site);
    }

    private List<ChargingSession> active(UUID site) {
        return db.createQuery("""
                select s from ChargingSession s, Charger c where s.chargerId=c.id
                and c.siteId=:site and s.status='ACTIVE' order by s.id
                """,ChargingSession.class).setParameter("site",site).getResultList();
    }

    private long power(UUID site) {
        return sql.queryForObject("""
                select coalesce(round(sum(m.power_kw)*1000),0) from charging_sessions s
                join chargers c on c.id=s.charger_id
                cross join lateral (select power_kw from meter_readings where session_id=s.id
                    and power_kw is not null order by recorded_at desc,ingestion_order desc limit 1) m
                where c.site_id=? and s.status='ACTIVE' and not s.paused_by_load_manager
                """,Long.class,site);
    }

    private Dispatch prepare(UUID id) {
        var site = db.find(Site.class,id,LockModeType.PESSIMISTIC_WRITE);
        // Lock before loading sessions so status, closure and pending-profile writes cannot race.
        sql.queryForList("select id from chargers where site_id=? order by id for update",UUID.class,id);
        var now = clock.instant();
        var inputs = new ArrayList<Allocation.Bay>();
        ChargingSession retryPause = null;
        boolean uncertainPause = false;
        for (var s : active(id)) {
            var c = db.find(Charger.class,s.chargerId);
            var bay = db.find(Connector.class,s.connectorId);
            boolean healthy = !stations.blocked(c) && !Set.of(FAULTED,UNAVAILABLE,OFFLINE).contains(bay.status);
            confirm(s,bay,c);
            // A charger that resumes on its own must count against the budget immediately.
            if (s.pausedByLoadManager && s.pendingWatts==null && bay.status==CHARGING) {
                s.pausedByLoadManager=false;
                s.pausedAt=null;
                s.appliedWatts=null;
                stations.alert(c,s.id,Contracts.AlertType.FAULT);
            }
            if (s.pendingWatts!=null) {
                boolean due = !now.isBefore(s.profileSentAt.plusSeconds(s.profileAccepted?30:15));
                if (s.pendingWatts!=0) {
                    if (!healthy || !due) return null;
                    stations.alert(c,s.id,Contracts.AlertType.FAULT);
                    return reserve(s,s.pendingWatts,true);
                }
                if (s.profileAccepted && !due) return null;
                // Count an unconfirmed pause as running. Other bays may shed load, never increase.
                uncertainPause=true;
                if (healthy && due && (retryPause==null || s.profileSentAt.isBefore(retryPause.profileSentAt)))
                    retryPause=s;
                healthy=false;
            }
            boolean dc = c.chargerType==Contracts.ChargerType.DC;
            int min = minimum(c,bay);
            int max = c.maxKw.movePointRight(3).setScale(0,RoundingMode.FLOOR).intValueExact();
            if (max<min) throw new IllegalStateException("Impossible connector rating "+bay.id);
            int soc = s.endSocPct==null?0:s.endSocPct.movePointRight(2).intValue();
            inputs.add(new Allocation.Bay(s.id,dc,soc,s.startedAt,s.pausedAt,min,max,
                    s.appliedWatts==null?max:s.appliedWatts,s.profileSentAt,
                    healthy && (s.profileAccepted || s.profileSentAt==null || !now.isBefore(s.profileSentAt.plusSeconds(10)))));
        }
        db.flush();
        var plan = Allocation.next(inputs,site.sanctionedLimitKw.movePointRight(3).longValue(),
                power(id),site.loadControlled,now);
        site.loadControlled=uncertainPause || plan.controlled();
        if (uncertainPause && (plan.change()==null || plan.change().watts()!=0)) {
            if (retryPause==null) return null;
            stations.alert(db.find(Charger.class,retryPause.chargerId),retryPause.id,Contracts.AlertType.FAULT);
            return reserve(retryPause,0,true);
        }
        if (plan.change()==null) return null;
        return reserve(db.find(ChargingSession.class,plan.change().sessionId()),plan.change().watts(),false);
    }

    static int minimum(Charger station, Connector bay) {
        int hardware = station.chargerType==Contracts.ChargerType.DC?10000:6*bay.voltage*bay.phases;
        return Math.max(hardware,bay.minKw.movePointRight(3).setScale(0,RoundingMode.CEILING).intValueExact());
    }

    private Dispatch reserve(ChargingSession s,int watts,boolean retry) {
        s.pendingWatts=watts;
        s.profileSentAt=clock.instant();
        s.profileAccepted=false;
        return new Dispatch(s.chargerId,s.id,watts,retry);
    }

    private void confirm(ChargingSession s,Connector bay,Charger station) {
        if (s.pendingWatts==null || !s.profileAccepted || stations.blocked(station)) return;
        boolean pause = s.pendingWatts==0;
        if (pause || s.pausedByLoadManager) {
            if (s.statusReceivedAt==null || s.statusReceivedAt.isBefore(s.profileSentAt)) return;
            if (pause ? bay.status!=SUSPENDED_EVSE : bay.status!=CHARGING && bay.status!=SUSPENDED_EV) return;
        }
        s.appliedWatts=s.pendingWatts;
        s.pendingWatts=null;
        s.pausedByLoadManager=pause;
        s.pausedAt=pause?clock.instant():null;
        s.updatedAt=clock.instant();
        stations.refresh(station,false);
    }

    public Contracts.Load load(UUID site) { return tx.execute(t -> snapshot(site).load); }

    private Snapshot snapshot(UUID siteId) {
        var site = db.find(Site.class,siteId);
        if (site==null) throw new Failure(Contracts.ErrorCode.NOT_FOUND);
        Instant now = clock.instant(), since = now.minusSeconds(86400);
        var pauses = new ArrayList<Contracts.GridPause>();
        var limited = new TreeSet<UUID>(Comparator.comparing(UUID::toString));
        for (var s : active(siteId)) {
            var c = db.find(Charger.class,s.chargerId);
            var bay = db.find(Connector.class,s.connectorId);
            if (stations.blocked(c) || Set.of(FAULTED,OFFLINE,UNAVAILABLE).contains(bay.status)) continue;
            if (s.appliedWatts!=null && s.appliedWatts<c.maxKw.movePointRight(3).intValue()) limited.add(c.id);
            if (s.pausedByLoadManager && bay.status==SUSPENDED_EVSE)
                pauses.add(new Contracts.GridPause(c.id,bay.connectorNo,SUSPENDED_EVSE,true,s.pausedAt));
        }
        pauses.sort(Comparator.comparing((Contracts.GridPause p) -> p.chargerId().toString())
                .thenComparing(Contracts.GridPause::connectorNo));
        var chargers = db.createQuery("from Charger where siteId=:id order by id",Charger.class)
                .setParameter("id",siteId).getResultList().stream().map(c -> new Contracts.Charger(
                        c.id,siteId,c.chargePointId,c.chargerType,decimal(c.maxKw,3),c.status,
                        stations.bays(c).stream().map(b -> new Contracts.Connector(b.connectorNo,b.connectorType,
                                stations.blocked(c)?Contracts.ConnectorStatus.valueOf(c.stationStatus.name()):b.status)).toList(),
                        c.errorCode,uptime.charger(c.id,since,now),c.updatedAt)).toList();
        return new Snapshot(new Contracts.Load(pauses,siteId,decimal(BigDecimal.valueOf(power(siteId),3),3),
                decimal(site.sanctionedLimitKw,3),List.copyOf(limited),uptime.site(siteId,since,now),now),chargers);
    }

    private void publish(UUID site) {
        var snapshot = tx.execute(t -> snapshot(site));
        var prev = published.put(site,snapshot);
        for (var charger : snapshot.chargers)
            if (prev==null || !prev.chargers.contains(charger)) events.publishEvent(new Contracts.ChargerEvent(charger));
        var load = snapshot.load;
        if (prev==null || !prev.load.currentKw().equals(load.currentKw()) ||
                !prev.load.sanctionedKw().equals(load.sanctionedKw()) ||
                !Objects.equals(prev.load.uptimePct(),load.uptimePct()) ||
                !prev.load.pausedConnectors().equals(load.pausedConnectors()) ||
                !prev.load.throttledChargerIds().equals(load.throttledChargerIds()))
            events.publishEvent(new Contracts.LoadEvent(load));
    }
}
