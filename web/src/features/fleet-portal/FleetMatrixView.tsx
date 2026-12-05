import { ArrowUpDown, ChevronRight, Search, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { MatrixRow } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import {
  formatDuration,
  formatInr,
  formatKw,
  formatKwh,
  parseDecimal,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { SkeletonBlock, StatusBadge, type SemanticTone } from '../../shared/ui/Primitives';

type SortKey = 'registration' | 'energy' | 'cost' | 'duration';

function SocTrajectoryBar({ startSoc, endSoc }: { startSoc: number | null; endSoc: number | null }) {
  if (startSoc === null && endSoc === null) {
    return <span className="tabular-mono text-xs text-[#5E687A]">—</span>;
  }
  if(startSoc===null || endSoc===null || endSoc<startSoc)
    return <span>{startSoc ?? '—'} → {endSoc ?? '—'} %</span>;
  const s = startSoc;
  const e = Math.max(s, Math.min(100, endSoc ?? s));

  return (
    <div className="w-32 space-y-1">
      <div className="flex items-center justify-between tabular-mono text-[11px]">
        <span className="text-[#8B95A7]">{s}%</span>
        <span className="text-[#5E687A]">→</span>
        <span className="text-emerald-400 font-medium">{e}%</span>
      </div>
      <div className="relative h-1.5 w-full rounded-full bg-[#080A0E] border border-[#232A38] overflow-hidden">
        <div
          className="absolute top-0 bottom-0 left-0 bg-[#2A3344]"
          style={{ width: `${s}%` }}
        />
        <div
          className="absolute top-0 bottom-0 bg-emerald-500 rounded-r-full"
          style={{ left: `${s}%`, width: `${e - s}%` }}
        />
      </div>
    </div>
  );
}

export function FleetMatrixView() {
  const {
    role,
    matrixRows,
    allChargers,
    load,
    isTransitioning,
    setSelectedSessionId,
  } = useConsole();

  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('registration');
  const [sortAsc, setSortAsc] = useState(true);

  const chargerMap = useMemo(
    () => new Map(allChargers.map((c) => [c.chargerId, c])),
    [allChargers],
  );
  const {pauses:pausedChargerIds,fleetNames:FLEET_DIRECTORY}=useConsole();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = matrixRows.filter((row) => {
      if (!q) return true;
      const fleetName = FLEET_DIRECTORY[row.vehicle.fleetId]?.name ?? '';
      return (
        row.vehicle.registration.toLowerCase().includes(q) ||
        (row.vehicle.driverName ?? '').toLowerCase().includes(q) ||
        fleetName.toLowerCase().includes(q) ||
        (row.latestSession?.siteName ?? '').toLowerCase().includes(q)
      );
    });

    list.sort((a: MatrixRow, b: MatrixRow) => {
      let cmp = 0;
      if (sortKey === 'registration') {
        cmp = a.vehicle.registration.localeCompare(b.vehicle.registration);
      } else if (sortKey === 'energy') {
        cmp =
          parseDecimal(a.latestSession?.energyKwh) - parseDecimal(b.latestSession?.energyKwh);
      } else if (sortKey === 'cost') {
        cmp =
          parseDecimal(a.latestSession?.runningCostInr) -
          parseDecimal(b.latestSession?.runningCostInr);
      } else if (sortKey === 'duration') {
        cmp = (a.latestSession?.durationSeconds ?? 0) - (b.latestSession?.durationSeconds ?? 0);
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [matrixRows, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'registration');
    }
  };

  const activeCount = matrixRows.filter((r) => r.latestSession?.status === 'ACTIVE').length;
  const totalKwh = matrixRows.reduce(
    (acc, r) => acc + parseDecimal(r.latestSession?.energyKwh),
    0,
  );

  return (
    <div className="space-y-4">
      {/* Header & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <h1 className="text-sm font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Fleet Matrix &amp; Vehicle Telemetry
            </h1>
          </div>
          <p className="text-xs text-[#8B95A7] mt-0.5 tabular-mono">
            {matrixRows.length} vehicles tracked · {activeCount} active charging ·{' '}
            {totalKwh.toFixed(1)} kWh latest cycle
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="h-3.5 w-3.5 text-[#5E687A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter vehicle reg, driver, depot..."
            aria-label="Search fleet matrix"
            className="w-full h-8 pl-8 pr-3 rounded-md bg-[#080A0E] border border-[#232A38] text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F] focus:ring-1 focus:ring-sky-400/60"
          />
        </div>
      </div>

      {/* High-Density Operational Table */}
      <div className="machined-surface rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[920px]">
            <thead>
              <tr className="border-b border-[#232A38] bg-[#0B0D11]/60 text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
                <th className="py-2.5 px-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('registration')}
                    className="inline-flex items-center gap-1 hover:text-[#F3F5F8] transition-colors"
                  >
                    Vehicle Reg
                    <ArrowUpDown className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                </th>
                {role === 'CPO_ADMIN' && <th className="py-2.5 px-3">Fleet</th>}
                <th className="py-2.5 px-3">Driver</th>
                <th className="py-2.5 px-3">Depot &amp; Connector</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('duration')}
                    className="inline-flex items-center gap-1 hover:text-[#F3F5F8] transition-colors"
                  >
                    Duration
                    <ArrowUpDown className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                </th>
                <th className="py-2.5 px-3">SoC Progress</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('energy')}
                    className="inline-flex items-center gap-1 hover:text-[#F3F5F8] transition-colors"
                  >
                    Delivered
                    <ArrowUpDown className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">Avg Power</th>
                <th className="py-2.5 px-3.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('cost')}
                    className="inline-flex items-center gap-1 hover:text-[#F3F5F8] transition-colors"
                  >
                    Cost (INR)
                    <ArrowUpDown className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232A38] text-xs">
              {isTransitioning ? (
                [0, 1, 2, 3, 4].map((idx) => (
                  <tr key={idx}>
                    <td colSpan={role === 'CPO_ADMIN' ? 10 : 9} className="px-3.5 py-3">
                      <SkeletonBlock className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={role === 'CPO_ADMIN' ? 10 : 9}
                    className="py-12 text-center text-xs text-[#8B95A7]"
                  >
                    No vehicles match &ldquo;{search}&rdquo;. Clear the search filter to view all assigned EVs.
                  </td>
                </tr>
              ) : (
                filtered.map(({ vehicle, latestSession }) => {
                  const ch = latestSession ? chargerMap.get(latestSession.chargerId) : undefined;
                  const isGridPaused = Boolean(
                    latestSession &&
                      latestSession.status === 'ACTIVE' &&
                      pausedChargerIds.has(latestSession.chargerId+':'+latestSession.connectorNo),
                  );

                  let tone: SemanticTone = 'neutral';
                  let statusLabel = 'Idle';
                  if (latestSession) {
                    if (isGridPaused) {
                      tone = 'amber';
                      statusLabel = 'Paused (Grid Cap)';
                    } else if (latestSession.status === 'ACTIVE') {
                      tone = 'emerald';
                      statusLabel = 'Charging';
                    } else if (latestSession.status === 'ORPHANED') {
                      tone = 'red';
                      statusLabel = 'Orphaned';
                    } else if (latestSession.status === 'RECONCILED') {
                      tone = 'amber';
                      statusLabel = 'Reconciled';
                    } else {
                      tone = 'sky';
                      statusLabel = 'Completed';
                    }
                  }

                  return (
                    <tr
                      key={vehicle.vehicleId}
                      onClick={() => latestSession && setSelectedSessionId(latestSession.sessionId)}
                      className={cn(
                        'transition-colors duration-100',
                        latestSession
                          ? 'cursor-pointer hover:bg-[#191F2B]'
                          : 'opacity-70 cursor-default',
                      )}
                    >
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="tabular-mono font-semibold text-[#F3F5F8]">
                            {vehicle.registration}
                          </span>
                          {latestSession && (
                            <ChevronRight className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
                          )}
                        </div>
                      </td>
                      {role === 'CPO_ADMIN' && (
                        <td className="py-2.5 px-3 text-[#8B95A7] whitespace-nowrap">
                          {FLEET_DIRECTORY[vehicle.fleetId]?.name ?? 'Fleet'}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-[#F3F5F8] whitespace-nowrap">
                        {vehicle.driverName ?? 'Unassigned'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {latestSession ? (
                          <div>
                            <span className="text-[#F3F5F8]">{latestSession.siteName}</span>
                            <span className="text-[#5E687A] mx-1.5">·</span>
                            <span className="tabular-mono text-[#8B95A7]">
                              {ch?.chargePointId ?? latestSession.chargerId.slice(0, 8)} #
                              {latestSession.connectorNo}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#5E687A]">Not docked</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge tone={tone} label={statusLabel} />
                      </td>
                      <td className="py-2.5 px-3 tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {latestSession ? formatDuration(latestSession.durationSeconds) : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <SocTrajectoryBar
                          startSoc={latestSession?.startSocPct ?? null}
                          endSoc={latestSession?.socPct ?? null}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-mono font-medium text-[#F3F5F8] whitespace-nowrap">
                        {latestSession ? formatKwh(latestSession.energyKwh, 2) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {latestSession
                          ? latestSession.averageKw===null?'—':formatKw(latestSession.averageKw, 1)
                          : '—'}
                      </td>
                      <td className="py-2.5 px-3.5 text-right tabular-mono font-semibold text-[#F3F5F8] whitespace-nowrap">
                        {latestSession ? formatInr(latestSession.runningCostInr) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
