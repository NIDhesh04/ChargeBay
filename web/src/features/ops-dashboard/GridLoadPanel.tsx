import { motion } from 'framer-motion';
import { Gauge, ShieldAlert, Zap } from 'lucide-react';
import { apiClient } from '../../shared/api/client';
import type { Charger, Load } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import { formatKw, parseDecimal } from '../../shared/lib/formatters';
import { StatusBadge } from '../../shared/ui/Primitives';

interface GridLoadPanelProps {
  load: Load;
  chargers: Charger[];
}

export function GridLoadPanel({ load, chargers }: GridLoadPanelProps) {
  const currentKw = parseDecimal(load.currentKw);
  const sanctionedKw = Math.max(1, parseDecimal(load.sanctionedKw));
  const pct = Math.min(100, (currentKw / sanctionedKw) * 100);
  const releaseKw = sanctionedKw * 0.75;
  const throttleKw = sanctionedKw * 0.85;

  const isCritical = pct >= 92;
  const isThrottling = pct >= 85 || load.throttledChargerIds.length > 0 || load.pausedConnectors.length > 0;

  const barColor = isCritical
    ? 'bg-red-500'
    : isThrottling
      ? 'bg-amber-400'
      : 'bg-emerald-500';

  const statusTone = isCritical ? 'red' : isThrottling ? 'amber' : 'emerald';
  const statusLabel = isCritical
    ? 'Critical Load Cap'
    : isThrottling
      ? 'Dynamic Curtailment Active'
      : 'Nominal Grid Headroom';

  const chargerById = new Map(chargers.map((c) => [c.chargerId, c]));
  const pausedChargerIds = new Set(load.pausedConnectors.map((p) => p.chargerId));

  // Throttled DC/AC bays that are NOT paused (reduced kW via SetChargingProfile)
  const throttledOnly = load.throttledChargerIds
    .filter((id) => !pausedChargerIds.has(id))
    .map((id) => ({
      charger: chargerById.get(id),
      limitKw: apiClient.getThrottleLimitKw(id),
    }))
    .filter((x): x is { charger: Charger; limitKw: string | null } => Boolean(x.charger));

  return (
    <section className="machined-surface rounded-lg p-4 space-y-3.5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Gauge className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
          <div>
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Depot Grid Load &amp; Transformer Curtailment
            </h2>
            <p className="text-xs text-[#8B95A7]">
              Dynamic Load Management · Release at 75% ({releaseKw.toFixed(0)} kW) · Throttle at 85% ({throttleKw.toFixed(0)} kW)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone={statusTone} label={statusLabel} />
          <div className="text-right">
            <div className="tabular-mono text-base font-semibold text-[#F3F5F8] leading-tight">
              {formatKw(load.currentKw, 1)}{' '}
              <span className="text-xs font-normal text-[#8B95A7]">
                / {sanctionedKw.toFixed(0)} kW
              </span>
            </div>
            <div className="tabular-mono text-[11px] text-[#8B95A7]">
              {pct.toFixed(1)}% Transformer Utilization
            </div>
          </div>
        </div>
      </div>

      {/* Precision Linear Power Meter inside Sunken #080A0E Track */}
      <div className="pb-1 sm:pt-5">
        <div className="relative">
          {/* Threshold labels above track */}
          <div
            className="absolute -top-5 -translate-x-1/2 hidden sm:flex flex-col items-center pointer-events-none"
            style={{ left: '75%' }}
          >
            <span className="tabular-mono text-[10px] font-medium text-sky-400 whitespace-nowrap">
              75% Release
            </span>
          </div>
          <div
            className="absolute -top-5 -translate-x-1/2 hidden sm:flex flex-col items-center pointer-events-none"
            style={{ left: '85%' }}
          >
            <span className="tabular-mono text-[10px] font-medium text-amber-400 whitespace-nowrap">
              85% Throttle
            </span>
          </div>

          {/* Sunken Track */}
          <div className="relative h-4 w-full rounded bg-[#080A0E] border border-[#232A38] overflow-hidden">
            {/* Subtle scale subdivisions */}
            <div className="absolute inset-0 flex pointer-events-none">
              {[25, 50].map((mark) => (
                <div
                  key={mark}
                  className="absolute top-0 bottom-0 w-px bg-[#232A38]/70"
                  style={{ left: `${mark}%` }}
                />
              ))}
            </div>

            {/* Active Power Bar */}
            <motion.div
              initial={false}
              animate={{ width: `${pct}%` }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className={cn('h-full rounded-r-[2px] transition-colors duration-200', barColor)}
            />

            {/* Crisp vertical threshold ticks */}
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-sky-400/90 pointer-events-none"
              style={{ left: '75%' }}
            />
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-amber-400 pointer-events-none"
              style={{ left: '85%' }}
            />
          </div>

          {/* Axis Scale Footer */}
          <div className="flex items-center justify-between mt-1.5 tabular-mono text-[10px] text-[#5E687A]">
            <span>0 kW</span>
            <span>{(sanctionedKw * 0.25).toFixed(0)} kW</span>
            <span>{(sanctionedKw * 0.5).toFixed(0)} kW</span>
            <span className="text-[#8B95A7]">{releaseKw.toFixed(0)} kW</span>
            <span className="text-[#8B95A7]">{sanctionedKw.toFixed(0)} kW</span>
          </div>
        </div>
      </div>

      {/* Priority Curtailment Queue Strip */}
      <div className="pt-2.5 border-t border-[#232A38] flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#8B95A7] mr-1">
          Priority Curtailment Queue
        </span>

        {throttledOnly.length === 0 && load.pausedConnectors.length === 0 ? (
          <span className="text-xs text-[#5E687A] tabular-mono">
            No grid limits reported
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {throttledOnly.map(({ charger, limitKw }) => (
              <div
                key={charger.chargerId}
                className="inline-flex items-center gap-2 rounded bg-[#080A0E] border border-amber-500/30 px-2 py-1 text-xs"
              >
                <Zap className="h-3 w-3 text-amber-400 shrink-0" strokeWidth={1.5} />
                <span className="tabular-mono font-medium text-[#F3F5F8]">
                  {charger.chargePointId}
                </span>
                <span className="text-[#5E687A]">·</span>
                <span className="tabular-mono text-amber-400">
                  SetChargingProfile {limitKw ? `${parseDecimal(limitKw).toFixed(0)} kW` : 'Capped'}
                </span>
              </div>
            ))}

            {load.pausedConnectors.map((pause) => {
              const ch = chargerById.get(pause.chargerId);
              return (
                <div
                  key={`${pause.chargerId}-${pause.connectorNo}`}
                  className="inline-flex items-center gap-2 rounded bg-[#080A0E] border border-amber-500/35 px-2 py-1 text-xs"
                >
                  <ShieldAlert className="h-3 w-3 text-amber-400 shrink-0" strokeWidth={1.5} />
                  <span className="tabular-mono font-medium text-[#F3F5F8]">
                    {ch?.chargePointId ?? pause.chargerId.slice(0, 8)} #{pause.connectorNo}
                  </span>
                  <span className="text-[#5E687A]">·</span>
                  <span className="text-amber-400 font-medium">Paused (Grid Cap)</span>
                  <span className="tabular-mono text-[10px] text-[#8B95A7]">SuspendedEVSE</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
