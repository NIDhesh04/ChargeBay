import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, IndianRupee, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiClient } from '../../shared/api/client';
import type { SessionDetail, TariffSlab } from '../../shared/api/contracts';
import {
  formatDuration,
  formatInr,
  formatIstDateTime,
  formatIstShortTime,
  formatKw,
  formatKwh,
  getTodForDate,
  parseDecimal,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SkeletonBlock, SlideOverDrawer, StatusBadge } from '../../shared/ui/Primitives';

interface ChartPoint {
  timeLabel: string;
  recordedAt: string;
  powerKw: number|null;
  socPct: number|null;
  meterWh: number;
  slab: TariffSlab;
  slabLabel: string;
  rateInr: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
}

function TelemetryChartTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;
  const slabColor =
    pt.slab === 'PEAK'
      ? 'text-amber-400'
      : pt.slab === 'OFF_PEAK'
        ? 'text-emerald-400'
        : 'text-sky-400';

  return (
    <div className="rounded-md bg-[#12161E] border border-[#313B4F] px-3 py-2 text-xs shadow-xl space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-1 border-b border-[#232A38]">
        <span className="tabular-mono font-medium text-[#F3F5F8]">{pt.timeLabel} IST</span>
        <span className={`tabular-mono text-[10px] font-medium ${slabColor}`}>
          {pt.slabLabel} ₹{pt.rateInr}/kWh
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-[#8B95A7]">Power Draw</span>
        <span className="tabular-mono font-semibold text-sky-400">{pt.powerKw?.toFixed(1) ?? '—'} kW</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-[#8B95A7]">Battery SoC</span>
        <span className="tabular-mono font-semibold text-emerald-400">{pt.socPct ?? "—"}%</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className="text-[#8B95A7]">Meter Register</span>
        <span className="tabular-mono text-[#8B95A7]">{pt.meterWh.toLocaleString('en-IN')} Wh</span>
      </div>
    </div>
  );
}

export function SessionDrillDownDrawer() {
  const {
    auth,
    role,
    selectedSessionId,
    setSelectedSessionId,
    setReconcileSessionId,
    allChargers,
    sessions,
    fleetNames:FLEET_DIRECTORY, portal,
  } = useConsole();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(false);

  // Sync live updates when the selected session is active
  const liveSessionStamp = sessions.find((s) => s.sessionId === selectedSessionId)?.updatedAt;

  useEffect(() => {
    if (!selectedSessionId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading((prev) => (!detail ? true : prev));
    void apiClient
      .getSessionDetail(auth, selectedSessionId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((error: Error) => {
        if(active) toast.error(error.message);
        if (active) setDetail(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth, selectedSessionId, liveSessionStamp]);

  const charger = useMemo(
    () => (detail ? allChargers.find((c) => c.chargerId === detail.chargerId) : undefined),
    [allChargers, detail],
  );

  const chartData = useMemo<ChartPoint[]>(() => {
    if (!detail) return [];
    return detail.meterReadings.map((r, idx, arr) => {
      const tod = getTodForDate(r.recordedAt,portal?.rates);
      return {
        timeLabel: formatIstShortTime(r.recordedAt),
        recordedAt: r.recordedAt,
        powerKw: r.powerKw===null?null:Number(r.powerKw),
        socPct: r.socPct,
        meterWh: r.meterWh,
        slab: tod.slab,
        slabLabel: tod.shortLabel,
        rateInr: detail.receipt?.lines.find(l=>l.slab===tod.slab)?.rateInr ?? tod.rateInr,
      };
    });
  }, [detail,portal?.rates]);

  // Compute contiguous ToD reference bands across chart x-axis
  const todBands = useMemo(() => {
    if (chartData.length < 2) return [];
    const bands: Array<{ x1: string; x2: string; slab: TariffSlab; label: string }> = [];
    let startIdx = 0;
    for (let i = 1; i <= chartData.length; i++) {
      if (i === chartData.length || chartData[i].slab !== chartData[startIdx].slab) {
        const endIdx = Math.min(i, chartData.length - 1);
        bands.push({
          x1: chartData[startIdx].timeLabel,
          x2: chartData[endIdx].timeLabel,
          slab: chartData[startIdx].slab,
          label: chartData[startIdx].slabLabel,
        });
        startIdx = i;
      }
    }
    return bands;
  }, [chartData]);

  const statusTone =
    detail?.status === 'ACTIVE'
      ? 'emerald'
      : detail?.status === 'ORPHANED'
        ? 'red'
        : detail?.status === 'RECONCILED'
          ? 'amber'
          : 'sky';

  return (
    <SlideOverDrawer
      open={Boolean(selectedSessionId)}
      onOpenChange={(open) => !open && setSelectedSessionId(null)}
      widthClass="w-full max-w-[560px]"
      title={
        detail ? (
          <div className="flex items-center gap-2">
            <span className="tabular-mono">{detail.vehicle.registration}</span>
            <span className="text-[#5E687A]">·</span>
            <span className="text-xs font-normal text-[#8B95A7]">
              {charger?.chargePointId ?? 'Bay'} #{detail.connectorNo}
            </span>
          </div>
        ) : (
          'Session Telemetry'
        )
      }
      subtitle={
        detail
          ? `${detail.siteName} · Session ${detail.sessionId.slice(0, 8)}…${detail.sessionId.slice(-4)}`
          : 'Loading charging curve...'
      }
      headerRight={detail ? <StatusBadge tone={statusTone} label={detail.status} /> : null}
    >
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {loading && !detail ? (
          <div className="space-y-3">
            <SkeletonBlock className="h-20 w-full" />
            <SkeletonBlock className="h-60 w-full" />
            <SkeletonBlock className="h-32 w-full" />
          </div>
        ) : detail ? (
          <>
            {/* Session Metadata Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-[#080A0E] border border-[#232A38] p-3 text-xs">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Driver
                </div>
                <div className="mt-0.5 font-medium text-[#F3F5F8] truncate">
                  {detail.vehicle.driverName ?? 'Unassigned'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Fleet Account
                </div>
                <div className="mt-0.5 text-[#F3F5F8] truncate">
                  {FLEET_DIRECTORY[detail.vehicle.fleetId]?.name ?? 'Commercial Fleet'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Duration
                </div>
                <div className="mt-0.5 tabular-mono font-medium text-[#F3F5F8]">
                  {formatDuration(detail.durationSeconds)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Delivered Energy
                </div>
                <div className="mt-0.5 tabular-mono font-semibold text-emerald-400">
                  {formatKwh(detail.energyKwh, 3)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Avg / Live Power
                </div>
                <div className="mt-0.5 tabular-mono font-medium text-sky-400">
                  {formatKw(detail.powerKw ?? detail.averageKw, 1)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  SoC Trajectory
                </div>
                <div className="mt-0.5 tabular-mono font-medium text-[#F3F5F8]">
                  {detail.startSocPct ?? '—'}% → {detail.socPct ?? '—'}%
                </div>
              </div>
            </div>

            {/* Orphaned Session Action Banner (CPO_ADMIN only) */}
            {detail.status === 'ORPHANED' && role === 'CPO_ADMIN' && (
              <div className="rounded-lg bg-red-500/10 border border-red-500/30 p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" strokeWidth={1.5} />
                  <div className="text-xs">
                    <div className="font-medium text-red-300">Orphaned Session Detected</div>
                    <div className="text-red-400/80">
                      Charger heartbeat timed out. Reconcile using last valid Wh register.
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setReconcileSessionId(detail.sessionId)}
                >
                  Reconcile
                </Button>
              </div>
            )}

            {/* Recharts Dual-Axis Charging Curve (Power kW vs SoC %) */}
            <div className="rounded-lg bg-[#080A0E] border border-[#232A38] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-sky-400" strokeWidth={1.5} />
                  <span className="text-xs font-semibold text-[#F3F5F8]">
                    Charging Curve · Power (kW) vs. SoC (%)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-mono">
                  <span className="inline-flex items-center gap-1 text-sky-400">
                    <span className="h-2 w-2 rounded-xs bg-sky-400" />
                    kW
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    <span className="h-2 w-2 rounded-xs bg-emerald-400" />
                    SoC %
                  </span>
                </div>
              </div>

              {/* ToD Segments Legend */}
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#8B95A7]">
                <span className="uppercase tracking-wider text-[#5E687A]">ToD Bands:</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-emerald-500/35 border border-emerald-500/50" />
                  Off-Peak
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-sky-500/35 border border-sky-500/50" />
                  Std
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-xs bg-amber-500/35 border border-amber-500/50" />
                  Peak
                </span>
              </div>

              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: -16, bottom: 0 }}>
                    <defs>
                      <linearGradient id="powerAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.26} />
                        <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>

                    <CartesianGrid stroke="#191F2B" strokeDasharray="3 3" vertical={false} />

                    {todBands.map((band, i) => (
                      <ReferenceArea
                        key={`${band.slab}-${i}`}
                        yAxisId="left"
                        x1={band.x1}
                        x2={band.x2}
                        fill={
                          band.slab === 'PEAK'
                            ? '#F59E0B'
                            : band.slab === 'OFF_PEAK'
                              ? '#10B981'
                              : '#38BDF8'
                        }
                        fillOpacity={0.06}
                        ifOverflow="extendDomain"
                      />
                    ))}

                    <XAxis
                      dataKey="timeLabel"
                      stroke="#5E687A"
                      tick={{ fill: '#8B95A7', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                      axisLine={{ stroke: '#232A38' }}
                    />
                    <YAxis
                      yAxisId="left"
                      stroke="#38BDF8"
                      tick={{ fill: '#38BDF8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                      axisLine={false}
                      unit="kW"
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 100]}
                      stroke="#10B981"
                      tick={{ fill: '#10B981', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                      axisLine={false}
                      unit="%"
                    />
                    <Tooltip content={<TelemetryChartTooltip />} />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="powerKw"
                      stroke="#38BDF8"
                      strokeWidth={2}
                      fill="url(#powerAreaGrad)"
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="socPct"
                      stroke="#10B981"
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 3.5, fill: '#10B981', stroke: '#080A0E', strokeWidth: 1.5 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Session Timeline & Billing Settlement Summary */}
            <div className="rounded-lg bg-[#080A0E] border border-[#232A38] divide-y divide-[#232A38] text-xs">
              <div className="px-3.5 py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[#8B95A7]">
                  <Clock className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
                  Started (IST)
                </span>
                <span className="tabular-mono text-[#F3F5F8]">
                  {formatIstDateTime(detail.startedAt)}
                </span>
              </div>
              <div className="px-3.5 py-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[#8B95A7]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#5E687A]" strokeWidth={1.5} />
                  {detail.endedAt ? 'Ended (IST)' : 'Last Sample (IST)'}
                </span>
                <span className="tabular-mono text-[#F3F5F8]">
                  {formatIstDateTime(detail.endedAt ?? detail.updatedAt)}
                </span>
              </div>

              {detail.receipt ? (
                <>
                  <div className="px-3.5 py-2.5 space-y-1.5">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                      ToD Energy Tariff Breakdown
                    </div>
                    {detail.receipt.lines.map((line) => (
                      <div key={line.slab} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="text-[#8B95A7]">
                          {line.slab.replace('_', '-')} ({formatKwh(line.energyKwh, 3)} @ ₹
                          {line.rateInr})
                        </span>
                        <span className="tabular-mono text-[#F3F5F8]">
                          {formatInr(line.amountInr)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-[#8B95A7]">
                      <span>Idle Fee ({detail.receipt.idleMinutes}m billable)</span>
                      <span className="tabular-mono">{formatInr(detail.receipt.idleInr)}</span>
                    </div>
                    <div className="flex items-center justify-between text-[#8B95A7]">
                      <span>CGST + SGST</span>
                      <span className="tabular-mono">
                        {formatInr(detail.receipt.cgstInr)} + {formatInr(detail.receipt.sgstInr)}
                      </span>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between bg-[#12161E]/60">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#F3F5F8]">
                      <IndianRupee className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.5} />
                      Final Settled Invoice
                    </span>
                    <span className="tabular-mono text-sm font-semibold text-[#F3F5F8]">
                      {formatInr(detail.receipt.totalInr)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="px-3.5 py-2.5 flex items-center justify-between bg-[#12161E]/60">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#F3F5F8]">
                    <IndianRupee className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.5} />
                    Running Cost (incl. GST)
                  </span>
                  <span className="tabular-mono text-sm font-semibold text-[#F3F5F8]">
                    {formatInr(detail.runningCostInr)}
                  </span>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="py-12 text-center text-xs text-[#8B95A7]">
            Session record unavailable.
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}
