package com.chargebay.api;

import static com.chargebay.api.Contracts.*;
import static com.chargebay.api.Contracts.ErrorCode.*;
import static com.chargebay.api.Contracts.Role.*;
import com.chargebay.api.GlobalExceptionHandler.Failure;
import com.chargebay.fleet.Fleet;

import com.chargebay.ocpp.OcppMessageLog;
import com.chargebay.resilience.Uptime;
import com.chargebay.security.*;
import com.chargebay.session.*;
import jakarta.persistence.*;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import java.util.function.Function;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(value="/api/v1",produces="application/json")
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class ReadController {
    @PersistenceContext EntityManager db;
    private final TenantGuard guard;
    private final SessionViews views;
    private final Uptime uptime;

    ReadController(TenantGuard guard,SessionViews views,Uptime uptime) {
        this.guard=guard;
        this.views=views;
        this.uptime=uptime;
    }

    private static final class Filter {
        final List<String> conditions=new ArrayList<>();
        final Map<String,Object> params=new LinkedHashMap<>();
        void add(String field,Object value) {
            if (value==null) return;
            String key="p"+params.size();
            conditions.add(field+"=:"+key);
            params.put(key,value);
        }
        String where() { return conditions.isEmpty()?"":" where "+String.join(" and ",conditions); }
        void bind(Query q) { params.forEach(q::setParameter); }
    }

    private <E,T> PageResponse<T> page(Inputs input,Class<E> type,Filter f,String order,Function<E,T> map) {
        int page=input.page(), size=input.size();
        String from=" from "+type.getSimpleName()+" e"+f.where();
        var count=db.createQuery("select count(e)"+from,Long.class);
        f.bind(count);
        long total=count.getSingleResult(), offset=(long)page*size;
        List<T> rows=List.of();
        if (offset<total) {
            var query=db.createQuery("select e"+from+" order by "+order+",e.id",type);
            f.bind(query);
            rows=query.setFirstResult(Math.toIntExact(offset)).setMaxResults(size).getResultList().stream().map(map).toList();
        }
        return new PageResponse<>(rows,page,size,total,Math.ceilDiv(total,size));
    }

    private void siteScope(Filter f,Principal p,String field) {
        if (p.role()==FLEET_MANAGER) {
            f.conditions.add(field+" in (select siteId from FleetSite where fleetId=:assignedFleet)");
            f.params.put("assignedFleet",p.fleetId());
        }
    }

    private <T> T find(Class<T> type,UUID id) {
        var entity=db.find(type,id);
        if (entity==null) throw new Failure(NOT_FOUND);
        return entity;
    }

    @GetMapping("/sites")
    public PageResponse<Contracts.Site> sites(HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size");
        var f=new Filter();
        siteScope(f,guard.current(),"e.id");
        return page(input,com.chargebay.infrastructure.Site.class,f,"e.name",
                s -> new Contracts.Site(s.id,s.name,s.city));
    }

    @GetMapping("/chargers")
    PageResponse<Contracts.Charger> chargers(HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size","siteId","status");
        var user=guard.current();
        var site=input.id("siteId");
        if (site!=null && user.role()==FLEET_MANAGER) guard.site(site);
        var f=new Filter();
        siteScope(f,user,"e.siteId");
        f.add("e.siteId",site);
        f.add("e.status",input.value("status",ChargerStatus.class));
        Instant now=Instant.now();
        return page(input,com.chargebay.infrastructure.Charger.class,f,"e.chargePointId",c -> {
            var connectors=db.createQuery("from Connector where chargerId=:id order by connectorNo",
                    com.chargebay.infrastructure.Connector.class).setParameter("id",c.id).getResultList();
            var blocked=EnumSet.of(ChargerStatus.FAULTED,ChargerStatus.UNAVAILABLE,ChargerStatus.OFFLINE);
            return new Contracts.Charger(c.id,c.siteId,c.chargePointId,c.chargerType,decimal(c.maxKw,3),c.status,
                    connectors.stream().map(b -> new Contracts.Connector(b.connectorNo,b.connectorType,
                            c.stationStatus!=null && blocked.contains(c.stationStatus)
                                ? ConnectorStatus.valueOf(c.stationStatus.name()):b.status)).toList(),
                    user.role()==DRIVER?null:c.errorCode,
                    user.role()==DRIVER?null:uptime.charger(c.id,now.minusSeconds(86400),now),c.updatedAt);
        });
    }

    @GetMapping("/chargers/{chargerId}/logs")
    PageResponse<OcppFrame> logs(@PathVariable String chargerId,HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size","action","errorCode","direction","errorsOnly");
        if (guard.current().role()!=CPO_ADMIN) throw new Failure(FORBIDDEN);
        var charger=find(com.chargebay.infrastructure.Charger.class,Inputs.uuid(chargerId));
        var f=new Filter();
        f.add("e.chargerId",charger.id);
        f.add("e.action",input.get("action"));
        f.add("e.errorCode",input.get("errorCode"));
        f.add("e.direction",input.value("direction",OcppDirection.class));
        var errors=input.get("errorsOnly");
        if ("true".equals(errors)) f.conditions.add("e.errorCode is not null");
        else if (errors!=null && !"false".equals(errors)) throw new Failure(INVALID_REQUEST);
        return page(input,OcppMessageLog.class,f,"e.createdAt desc",m -> {
            var frame=new ArrayList<com.fasterxml.jackson.databind.JsonNode>();
            m.frame.forEach(frame::add);
            return new OcppFrame(m.id,charger.id,charger.chargePointId,m.direction,m.action,frame,
                    m.errorCode,m.latencyMs,m.createdAt);
        });
    }

    @GetMapping("/sessions")
    PageResponse<Session> sessions(HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size","status","fleetId","siteId","vehicleId","chargerId");
        var p=guard.current();
        var fleet=input.id("fleetId");
        var site=input.id("siteId");
        var charger=input.id("chargerId");
        var vehicle=input.id("vehicleId");
        if (fleet!=null && p.role()!=CPO_ADMIN && !fleet.equals(p.fleetId())) throw new Failure(CROSS_TENANT_FORBIDDEN);
        if (p.role()==FLEET_MANAGER) {
            if (site!=null) guard.site(site);
            if (charger!=null) guard.site(find(com.chargebay.infrastructure.Charger.class,charger).siteId);
        }
        if (vehicle!=null && p.role()!=CPO_ADMIN) {
            var v=find(com.chargebay.fleet.Vehicle.class,vehicle);
            if (!p.fleetId().equals(v.fleetId)) throw new Failure(CROSS_TENANT_FORBIDDEN);
            if (p.role()==DRIVER && !p.userId().equals(v.driverId) &&
                    db.createQuery("select count(*) from ChargingSession where driverId=:driver and vehicleId=:vehicle",Long.class)
                    .setParameter("driver",p.userId()).setParameter("vehicle",vehicle).getSingleResult()==0)
                throw new Failure(FORBIDDEN);
        }
        var f=new Filter();
        f.add("e.fleetId",p.role()==CPO_ADMIN?fleet:p.fleetId());
        if (p.role()==DRIVER) f.add("e.driverId",p.userId());
        f.add("e.vehicleId",vehicle);
        f.add("e.chargerId",charger);
        f.add("e.status",input.value("status",SessionStatus.class));
        if (site!=null) {
            f.conditions.add("e.chargerId in (select id from Charger where siteId=:site)");
            f.params.put("site",site);
        }
        return page(input,ChargingSession.class,f,"e.startedAt desc",views::summary);
    }

    @GetMapping("/sessions/{sessionId}")
    SessionDetail detail(@PathVariable String sessionId,HttpServletRequest req) throws IOException {
        Inputs.read(req);
        var session=find(ChargingSession.class,Inputs.uuid(sessionId));
        guard.ownership(session.fleetId,session.driverId);
        return views.detail(session);
    }

    @GetMapping("/fleets/{fleetId}/matrix")
    PageResponse<MatrixRow> matrix(@PathVariable String fleetId,HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size");
        var id=guard.fleet(Inputs.uuid(fleetId));
        find(Fleet.class,id);
        var f=new Filter();
        f.add("e.fleetId",id);
        return page(input,com.chargebay.fleet.Vehicle.class,f,"e.registration",v -> {
            var latest=db.createQuery("""
                    from ChargingSession where vehicleId=:vehicle and fleetId=:fleet order by startedAt desc,id
                    """,ChargingSession.class).setParameter("vehicle",v.id).setParameter("fleet",id)
                    .setMaxResults(1).getResultList();
            return new MatrixRow(views.vehicle(v,v.driverId),latest.isEmpty()?null:views.summary(latest.getFirst()));
        });
    }

    @GetMapping("/driver/vehicles")
    PageResponse<Contracts.Vehicle> vehicles(HttpServletRequest req) throws IOException {
        var input=Inputs.read(req,"page","size");
        var p=guard.current();
        if (p.role()!=DRIVER) throw new Failure(FORBIDDEN);
        var f=new Filter();
        f.add("e.driverId",p.userId());
        f.add("e.fleetId",p.fleetId());
        return page(input,com.chargebay.fleet.Vehicle.class,f,"e.registration",v -> views.vehicle(v,v.driverId));
    }

    @GetMapping("/driver/active-session")
    ActiveSessionResponse active(HttpServletRequest req) throws IOException {
        Inputs.read(req);
        var p=guard.current();
        if (p.role()!=DRIVER) throw new Failure(FORBIDDEN);
        var active=db.createQuery("""
                from ChargingSession where driverId=:user and fleetId=:fleet and status='ACTIVE'
                """,ChargingSession.class).setParameter("user",p.userId()).setParameter("fleet",p.fleetId()).getResultList();
        if (active.isEmpty()) return new ActiveSessionResponse(null, false);
        var session = active.getFirst();
        return new ActiveSessionResponse(views.detail(session), session.pausedByLoadManager);
    }
}
