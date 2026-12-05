import { RecordCell } from '../../shared/ui/RecordCell';
import { ChevronRight, ListChecks, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChargerType } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import {
  formatDuration,
  formatInr,
  formatIstDateTime,
  formatKw,
  formatKwh,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SkeletonBlock, StatusBadge, type SemanticTone } from '../../shared/ui/Primitives';

type StatusFilter = 'ALL' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ORPHANED' | 'RECONCILED';

export function SessionsLedgerView() {
  const {
    role,
    sessions,
    sites,
    allChargers,
    load,
    isTransitioning,
    dashboardData,
    setSelectedSessionId,
    setReconcileSessionId,
  } = useConsole();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [siteFilter, setSiteFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ChargerType>('ALL');
  const [query, setQuery] = useState('');

  const chargerMap = useMemo(
    () => new Map(allChargers.map((c) => [c.chargerId, c])),
    [allChargers],
  );
  const {pauses:pausedChargerIds,fleetNames:FLEET_DIRECTORY}=useConsole();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      const ch = chargerMap.get(s.chargerId);
      const isPaused = s.status === 'ACTIVE' && pausedChargerIds.has(s.chargerId+':'+s.connectorNo);

      if (statusFilter === 'PAUSED' && !isPaused) return false;
      if (statusFilter === 'ACTIVE' && (s.status !== 'ACTIVE' || isPaused)) return false;
      if (
        (statusFilter === 'COMPLETED' ||
          statusFilter === 'ORPHANED' ||
          statusFilter === 'RECONCILED') &&
        s.status !== statusFilter
      ) {
        return false;
      }

      if (siteFilter !== 'ALL' && s.siteId !== siteFilter) return false;
      if (typeFilter !== 'ALL' && ch?.chargerType !== typeFilter) return false;

      if (q) {
        const hit =
          s.vehicle.registration.toLowerCase().includes(q) ||
          s.sessionId.toLowerCase().includes(q) ||
          (s.vehicle.driverName ?? '').toLowerCase().includes(q) ||
          (ch?.chargePointId ?? '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [sessions, chargerMap, pausedChargerIds, statusFilter, siteFilter, typeFilter, query]);

  const statusTabs: Array<{ id: StatusFilter; label: string }> = [
    { id: 'ALL', label: 'All' },
    { id: 'ACTIVE', label: 'Active' },
    { id: 'PAUSED', label: 'Paused' },
    { id: 'COMPLETED', label: 'Completed' },
    { id: 'ORPHANED', label: 'Orphaned' },
    { id: 'RECONCILED', label: 'Reconciled' },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <h1 className="text-sm font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Charging Sessions Ledger
            </h1>
          </div>
          <p className="text-xs text-[#8B95A7] mt-0.5 tabular-mono">
            {filtered.length} of {sessions.length} sessions · Click any row to inspect dual-axis telemetry curve
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="machined-surface rounded-lg p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Segmented Tabs */}
          <div className="inline-flex max-w-full flex-wrap items-center gap-0.5 p-0.5 rounded-md bg-[#080A0E] border border-[#232A38]">
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'min-h-11 lg:min-h-7 px-2.5 rounded text-xs font-medium transition-colors whitespace-nowrap',
                    active
                      ? 'bg-[#191F2B] text-[#F3F5F8] border border-[#313B4F]'
                      : 'text-[#8B95A7] hover:text-[#F3F5F8] border border-transparent',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Depot Filter */}
          <select
            aria-label="Filter by depot"
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
            className="min-h-11 lg:min-h-8 max-w-full px-2.5 rounded-md bg-[#080A0E] border border-[#232A38] text-base lg:text-xs text-[#F3F5F8] focus:outline-none focus:border-[#313B4F]"
          >
            <option value="ALL">All Depots</option>
            {sites.map((s) => (
              <option key={s.siteId} value={s.siteId}>
                {s.name}
              </option>
            ))}
          </select>

          {/* Connector Type Toggle */}
          <div className="inline-flex max-w-full flex-wrap items-center gap-0.5 p-0.5 rounded-md bg-[#080A0E] border border-[#232A38]">
            {(['ALL', 'DC', 'AC'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={cn(
                  'min-h-11 lg:min-h-7 px-2.5 rounded text-xs font-medium transition-colors whitespace-nowrap',
                  typeFilter === t
                    ? 'bg-[#191F2B] text-[#F3F5F8] border border-[#313B4F]'
                    : 'text-[#8B95A7] hover:text-[#F3F5F8] border border-transparent',
                )}
              >
                {t === 'ALL' ? 'DC + AC' : t}
              </button>
            ))}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <Search
            className="h-3.5 w-3.5 text-[#5E687A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search vehicle, bay, session ID..."
            aria-label="Search sessions"
            className="w-full min-h-11 lg:min-h-8 pl-8 pr-3 rounded-md bg-[#080A0E] border border-[#232A38] text-base lg:text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F]"
          />
        </div>
      </div>

      {/* Sessions Table */}
      <div className="machined-surface rounded-lg overflow-hidden">
        <div className="min-w-0 overflow-x-auto">
          <table className="record-table w-full border-collapse text-left min-w-[980px]">
            <thead>
              <tr className="border-b border-[#232A38] bg-[#0B0D11]/60 text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
                <th className="py-2.5 px-3.5">Session / Started</th>
                <th className="py-2.5 px-3">Vehicle &amp; Driver</th>
                {role === 'CPO_ADMIN' && <th className="py-2.5 px-3">Fleet</th>}
                <th className="py-2.5 px-3">Bay &amp; Spec</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-3 text-right">SoC</th>
                <th className="py-2.5 px-3 text-right">Energy</th>
                <th className="py-2.5 px-3 text-right">Avg / Live</th>
                <th className="py-2.5 px-3.5 text-right">Amount (INR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232A38] text-xs">
              {(isTransitioning || dashboardData.sessions === 'loading') ? (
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
                    {dashboardData.sessions === 'error' ? 'Session data unavailable.' : 'No sessions match the active filters.'}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const ch = chargerMap.get(s.chargerId);
                  const isPaused = s.status === 'ACTIVE' && pausedChargerIds.has(s.chargerId+':'+s.connectorNo);

                  let tone: SemanticTone = 'sky';
                  let label: string = s.status;
                  if (isPaused) {
                    tone = 'amber';
                    label = 'Paused (Grid Cap)';
                  } else if (s.status === 'ACTIVE') {
                    tone = 'emerald';
                    label = 'Active';
                  } else if (s.status === 'ORPHANED') {
                    tone = 'red';
                    label = 'Orphaned';
                  } else if (s.status === 'RECONCILED') {
                    tone = 'amber';
                    label = 'Reconciled';
                  } else {
                    tone = 'sky';
                    label = 'Completed';
                  }

                  return (
                    <tr
                      key={s.sessionId}
                      onClick={() => setSelectedSessionId(s.sessionId)}
                      className="cursor-pointer hover:bg-[#191F2B] transition-colors duration-100"
                    >
                      <RecordCell label="Session" primary className="py-2.5 px-3.5 whitespace-nowrap">
                        <button type="button" aria-label={`View session ${s.sessionId.slice(0, 8)}`}
                          className="flex min-h-11 items-center gap-1.5 text-left tabular-mono font-medium xl:min-h-0"
                          onClick={event => {
                            event.stopPropagation();
                            setSelectedSessionId(s.sessionId);
                          }}>
                          {s.sessionId.slice(0, 8)}
                          <ChevronRight className="size-3.5 shrink-0 text-[#8B95A7]" />
                        </button>
                        <div className="tabular-mono text-[11px] text-[#8B95A7]">
                          {formatIstDateTime(s.startedAt)}
                        </div>
                      </RecordCell>
                      <RecordCell label="Vehicle" className="py-2.5 px-3 whitespace-nowrap">
                        <div className="tabular-mono font-semibold text-[#F3F5F8]">
                          {s.vehicle.registration}
                        </div>
                        <div className="text-[11px] text-[#8B95A7]">
                          {s.vehicle.driverName ?? 'Unassigned'}
                        </div>
                      </RecordCell>
                      {role === 'CPO_ADMIN' && (
                        <RecordCell label="Fleet" className="py-2.5 px-3 text-[#8B95A7] whitespace-nowrap">
                          {FLEET_DIRECTORY[s.vehicle.fleetId]?.name ?? 'Fleet'}
                        </RecordCell>
                      )}
                      <RecordCell label="Depot & connector" className="py-2.5 px-3 whitespace-nowrap">
                        <div className="tabular-mono text-[#F3F5F8]">
                          {ch?.chargePointId ?? s.chargerId.slice(0, 8)} · #{s.connectorNo}
                        </div>
                        <div className="text-[11px] text-[#8B95A7]">
                          {s.siteName} · {ch?.chargerType ?? '—'}
                        </div>
                      </RecordCell>
                      <RecordCell label="Status" className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={tone} label={label} />
                          {s.status === 'ORPHANED' && role === 'CPO_ADMIN' && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReconcileSessionId(s.sessionId);
                              }}
                            >
                              Reconcile Session
                            </Button>
                          )}
                        </div>
                      </RecordCell>
                      <RecordCell label="Duration" className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {formatDuration(s.durationSeconds)}
                      </RecordCell>
                      <RecordCell label="SoC" className="py-2.5 px-3 text-right tabular-mono whitespace-nowrap">
                        <span className="text-[#8B95A7]">{s.startSocPct ?? '—'}%</span>
                        <span className="text-[#5E687A] mx-1">→</span>
                        <span className="text-emerald-400 font-medium">{s.socPct ?? '—'}%</span>
                      </RecordCell>
                      <RecordCell label="Delivered" className="py-2.5 px-3 text-right tabular-mono font-medium text-[#F3F5F8] whitespace-nowrap">
                        {formatKwh(s.energyKwh, 2)}
                      </RecordCell>
                      <RecordCell label="Average power" className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {formatKw(s.powerKw ?? s.averageKw, 1)}
                      </RecordCell>
                      <RecordCell label="Cost" className="py-2.5 px-3.5 text-right tabular-mono font-semibold text-[#F3F5F8] whitespace-nowrap">
                        {formatInr(s.runningCostInr)}
                      </RecordCell>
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
