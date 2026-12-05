import { USE_MOCKS } from '../../shared/api/client';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  IndianRupee,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  formatInr,
  formatIstTime,
  formatKwh,
  parseDecimal,
  toFixedDecimal,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SkeletonBlock, StatusBadge } from '../../shared/ui/Primitives';
import { ChargerBayCard } from './ChargerBayCard';
import { GridLoadPanel } from './GridLoadPanel';

export function OpsDashboardView() {
  const {
    load,
    chargers,
    sessions,
    vehicles,
    alerts,
    activeSiteId,
    isTransitioning,
    setReconcileSessionId,
    openOcppForCharger,
    alertsAnchorRef,
  } = useConsole();

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const siteSessions = useMemo(
    () => sessions.filter((s) => s.siteId === activeSiteId),
    [sessions, activeSiteId],
  );

  const {portal}=useConsole();
  const bays=chargers.flatMap(charger=>charger.connectors.map(connector=>({charger,connector,
    id:charger.chargerId+':'+connector.connectorNo})));
  const active=sessions.filter(s=>s.status==='ACTIVE');
  const activeByBay=new Map(active.map(s=>[s.chargerId+':'+s.connectorNo,s]));
  const pauses=new Map(load?.pausedConnectors.map(p=>[p.chargerId+':'+p.connectorNo,p]));
  const eligible=new Map(portal?.eligible.map(v=>[v.vehicleId,v]));
  const idle=vehicles.filter(v=>!active.some(s=>s.vehicle.vehicleId===v.vehicleId ||
    (v.driverId && s.vehicle.driverId===v.driverId)));
  const onlineChargers=chargers.filter(c=>!['OFFLINE','FAULTED','UNAVAILABLE'].includes(c.status)).length;
  const pausedCount=pauses.size;
  const activeChargingCount=siteSessions.filter(s=>s.status==='ACTIVE').length;
  const today=portal?.sites.find(s=>s.siteId===activeSiteId);

  const currentKwNum = parseDecimal(load?.currentKw ?? '0.000');
  const sanctionedKwNum = Math.max(1, parseDecimal(load?.sanctionedKw ?? '0.000'));
  const utilPct = (currentKwNum / sanctionedKwNum) * 100;

  const orphanedSessions = useMemo(
    () => siteSessions.filter((s) => s.status === 'ORPHANED'),
    [siteSessions],
  );

  const chargerMap = useMemo(() => new Map(chargers.map((c) => [c.chargerId, c])), [chargers]);

  if (isTransitioning || !load) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="machined-surface rounded-lg p-3.5 space-y-2">
              <SkeletonBlock className="h-3 w-28" />
              <SkeletonBlock className="h-7 w-36" />
              <SkeletonBlock className="h-3 w-24" />
            </div>
          ))}
        </div>
        <div className="machined-surface rounded-lg p-4 space-y-3">
          <SkeletonBlock className="h-4 w-64" />
          <SkeletonBlock className="h-5 w-full" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="machined-surface rounded-lg p-4 h-48 space-y-3">
              <SkeletonBlock className="h-4 w-32" />
              <SkeletonBlock className="h-8 w-40" />
              <SkeletonBlock className="h-2 w-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Telemetry Strip (4 Compact Cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* KPI 1: Live Depot Draw */}
        <div className="machined-surface rounded-lg px-4 py-3 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
              Live Depot Draw
            </span>
            <Zap className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="tabular-mono text-xl font-semibold text-[#F3F5F8]">
              {currentKwNum.toFixed(1)}{' '}
              <span className="text-xs font-normal text-[#8B95A7]">
                / {sanctionedKwNum.toFixed(0)} kW
              </span>
            </span>
            <span
              className={
                utilPct >= 85
                  ? 'tabular-mono text-xs font-medium text-amber-400'
                  : 'tabular-mono text-xs font-medium text-emerald-400'
              }
            >
              {utilPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* KPI 2: Fleet Uptime SLA */}
        <div className="machined-surface rounded-lg px-4 py-3 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
              Depot Uptime SLA
            </span>
            <ShieldCheck className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="tabular-mono text-xl font-semibold text-[#F3F5F8]">
              {load.uptimePct !== null ? `${load.uptimePct.toFixed(1)}%` : '—'}
            </span>
            <span className="tabular-mono text-xs text-[#8B95A7]">
              <span className={onlineChargers === chargers.length ? 'text-emerald-400' : 'text-red-400'}>
                {onlineChargers}/{chargers.length}
              </span>{' '}
              online
            </span>
          </div>
        </div>

        {/* KPI 3: Active Sessions */}
        <div className="machined-surface rounded-lg px-4 py-3 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
              Active Sessions
            </span>
            <Activity className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="tabular-mono text-xl font-semibold text-[#F3F5F8]">
              {activeChargingCount}{' '}
              <span className="text-xs font-normal text-[#8B95A7]">active</span>
            </span>
            <span
              className={
                pausedCount > 0
                  ? 'tabular-mono text-xs font-medium text-amber-400'
                  : 'tabular-mono text-xs text-[#8B95A7]'
              }
            >
              {pausedCount} paused
            </span>
          </div>
        </div>

        {/* KPI 4: Today's Billed Energy & Revenue */}
        <div className="machined-surface rounded-lg px-4 py-3 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
              Billed today · IST
            </span>
            <IndianRupee className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <span className="tabular-mono text-xl font-semibold text-[#F3F5F8]">
              {today ? formatInr(today.billedInr) : '—'}
            </span>
            <span className="tabular-mono text-xs text-[#8B95A7]">
              {today ? formatKwh(today.billedKwh, 3) : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* Depot Grid Load Panel */}
      <GridLoadPanel load={load} chargers={chargers} />

      {/* Charger & Connector Bay Grid */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Charger &amp; Connector Bays
            </h2>
            <span className="tabular-mono text-xs text-[#5E687A]">
              · {bays.length} bays provisioned
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#8B95A7]">
            <span>CCS2: {bays.filter(b=>b.connector.connectorType==='CCS2').length}</span>
            <span className="text-[#232A38]">|</span>
            <span>Type 2: {bays.filter(b=>b.connector.connectorType==='TYPE2').length}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {bays.map(({charger,connector,id}) => (
            <ChargerBayCard
              key={id}
              charger={charger}
              connector={connector}
              session={activeByBay.get(id)}
              gridPause={pauses.get(id)}
              availableVehicles={idle.filter(v=>USE_MOCKS || eligible.get(v.vehicleId)?.[connector.connectorType==='TYPE2'?'type2':'ccs2'])}
              nowMs={nowMs}
            />
          ))}
        </div>
      </section>

      {/* Active Ops Alerts & Orphaned Sessions Panel */}
      <section ref={alertsAnchorRef} className="machined-surface rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#232A38] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={alerts.length > 0 || orphanedSessions.length > 0 ? 'h-4 w-4 text-red-400' : 'h-4 w-4 text-[#8B95A7]'}
              strokeWidth={1.5}
            />
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Active Ops Alerts &amp; Orphaned Sessions
            </h2>
          </div>
          <StatusBadge
            tone={alerts.length > 0 || orphanedSessions.length > 0 ? 'red' : 'emerald'}
            label={
              alerts.length > 0 || orphanedSessions.length > 0
                ? `${alerts.length} Active`
                : '0 Incidents'
            }
          />
        </div>

        {alerts.length === 0 && orphanedSessions.length === 0 ? (
          <div className="px-4 py-6 flex items-center justify-center gap-2.5 text-xs text-[#8B95A7]">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" strokeWidth={1.5} />
            <span className="tabular-mono">No outstanding incidents</span>
          </div>
        ) : (
          <div className="divide-y divide-[#232A38]">
            {alerts.map((alert) => {
              const ch = chargerMap.get(alert.chargerId);
              const linkedOrphan = alert.sessionId
                ? orphanedSessions.find((s) => s.sessionId === alert.sessionId)
                : undefined;

              return (
                <div
                  key={alert.alertId}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-red-500/[0.03] hover:bg-red-500/[0.06] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <StatusBadge
                      tone={alert.severity === 'CRITICAL' ? 'red' : 'amber'}
                      label={alert.type.replace('_', ' ')}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3F5F8]">{alert.message}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 tabular-mono text-[11px] text-[#8B95A7]">
                        <span>{ch?.chargePointId ?? alert.chargerId.slice(0, 8)}</span>
                        <span>·</span>
                        <span>{formatIstTime(alert.createdAt)} IST</span>
                        {linkedOrphan && (
                          <>
                            <span>·</span>
                            <span className="text-amber-400">
                              Last Meter: {formatKwh(linkedOrphan.energyKwh, 3)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex max-w-full flex-wrap items-center gap-2">
                    {ch && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openOcppForCharger(ch.chargePointId)}
                      >
                        <Terminal className="h-3.5 w-3.5 text-[#8B95A7]" strokeWidth={1.5} />
                        <span>Inspect Frame</span>
                      </Button>
                    )}
                    {linkedOrphan && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => setReconcileSessionId(linkedOrphan.sessionId)}
                      >
                        Reconcile Session
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
