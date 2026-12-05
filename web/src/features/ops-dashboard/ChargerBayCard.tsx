import { useQueryClient } from '@tanstack/react-query';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion } from 'framer-motion';
import {
  AlertOctagon,
  ChevronDown,
  LockOpen,
  Play,
  RotateCcw,
  Square,
  Terminal,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/client';
import type { Charger, GridPause, Session, Vehicle } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import { formatKw, formatRelativeAge, parseDecimal } from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, InfoTooltip, StatusBadge, type SemanticTone } from '../../shared/ui/Primitives';

interface ChargerBayCardProps {
  charger: Charger;
  connector: Charger["connectors"][number];
  session: Session | undefined;
  gridPause: GridPause | undefined;
  availableVehicles: Vehicle[];
  nowMs: number;
}

function getChargerBadge(
  charger: Charger["connectors"][number],
  gridPause: GridPause | undefined,
): { tone: SemanticTone; label: string } {
  if (charger.status === 'OFFLINE') return { tone: 'red', label: 'Offline' };
  if (charger.status === 'FAULTED') return { tone: 'red', label: 'Faulted' };
  if (gridPause) return { tone: 'amber', label: 'Paused (Grid Cap)' };
  switch (charger.status) {
    case 'CHARGING':
      return { tone: 'emerald', label: 'Charging' };
    case 'AVAILABLE':
      return { tone: 'sky', label: 'Available' };
    case 'PREPARING':
      return { tone: 'amber', label: 'Preparing' };
    case 'FINISHING':
      return { tone: 'amber', label: 'Finishing' };
    case 'SUSPENDED_EVSE':
      return { tone: 'amber', label: 'Suspended EVSE' };
    case 'SUSPENDED_EV':
      return { tone: 'amber', label: 'Suspended EV' };
    case 'RESERVED':
      return { tone: 'sky', label: 'Reserved' };
    default:
      return { tone: 'neutral', label: charger.status };
  }
}

export function ChargerBayCard({
  charger, connector,
  session,
  gridPause,
  availableVehicles,
  nowMs,
}: ChargerBayCardProps) {
  const { role, load, auth, openOcppForCharger, setSelectedSessionId } = useConsole();
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const { portal } = useConsole();
  const badge = getChargerBadge(connector, gridPause);
  const throttleLimit = apiClient.getThrottleLimitKw(charger.chargerId);
  const liveKw = session?.status === 'ACTIVE' && !gridPause ? session.powerKw : '0.000';
  const socPct = session?.socPct ?? null;

  const offline = connector.status==='OFFLINE' || charger.status==='OFFLINE';
  const isFaultOrOffline = offline || connector.status==='FAULTED';
  const canStop = !offline && session?.status==='ACTIVE';
  const canStart = !offline && !session && connector.status==='AVAILABLE' && availableVehicles.length>0;
  const reason = offline?'Offline · commands unavailable':
    connector.status==='AVAILABLE'?'No eligible vehicles':
    connector.status==='RESERVING'?'Start pending':
    connector.status==='FINISHING'?'Awaiting unplug':badge.label+' · no active session';

  const cache=useQueryClient();
  async function confirmChange(matches:(row:Session)=>boolean) {
    const key=[auth.userId,'sessions'];
    const original=cache.getQueryCache().find({queryKey:key});
    const deadline=Date.now()+30_000;
    do {
      await new Promise(resolve=>setTimeout(resolve,3000));
      if (!original || original!==cache.getQueryCache().find({queryKey:key})) return;
      await cache.invalidateQueries({queryKey:key});
      if(cache.getQueryData<Session[]>(key)?.some(matches)) {
        for(const name of ['matrix','invoices','chargers'])
          void cache.invalidateQueries({queryKey:[auth.userId,name]});
        return;
      }
    } while(Date.now()<deadline);
    toast.info('Still waiting for transaction confirmation. Refresh to check the charger.');
  }

  const handleRemoteStart = async (vehicle: Vehicle) => {
    setBusyAction('start');
    try {
      await apiClient.remoteStart(auth, charger.chargerId, {
        connectorNo: connector.connectorNo,
        vehicleId: vehicle.vehicleId,
      });
      void confirmChange(row=>row.chargerId===charger.chargerId && row.connectorNo===connector.connectorNo && row.vehicle.vehicleId===vehicle.vehicleId && row.status==='ACTIVE');
      toast.success(`RemoteStart accepted on ${charger.chargePointId}`, {
        description: `Authorized ${vehicle.registration} · Connector #${connector.connectorNo}`,
      });
    } catch (err) {
      toast.error(`RemoteStart failed on ${charger.chargePointId}`, {
        description: err instanceof Error ? err.message : 'Command rejected',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoteStop = async () => {
    if (!session) return;
    setBusyAction('stop');
    try {
      await apiClient.remoteStop(auth, charger.chargerId, { sessionId: session.sessionId });
      void confirmChange(row=>row.sessionId===session.sessionId && row.endedAt!==null);
      toast.success(`RemoteStop accepted on ${charger.chargePointId}`, {
        description: `Awaiting charger confirmation for ${session.vehicle.registration}`,
      });
    } catch (err) {
      toast.error(`RemoteStop failed on ${charger.chargePointId}`, {
        description: err instanceof Error ? err.message : 'Command rejected',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSoftReset = async () => {
    setBusyAction('reset');
    try {
      await apiClient.resetCharger(auth, charger.chargerId, { type: 'Soft' });
      toast.success(`Soft Reset dispatched to ${charger.chargePointId}`, {
        description: 'OCPP Reset(Soft) accepted',
      });
    } catch (err) {
      toast.error(`Reset failed on ${charger.chargePointId}`, {
        description: err instanceof Error ? err.message : 'Command failed',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlock = async () => {
    setBusyAction('unlock');
    try {
      await apiClient.unlockConnector(auth, charger.chargerId, {
        connectorNo: connector.connectorNo,
      });
      toast.success(`Connector #${connector.connectorNo} unlocked`, {
        description: `${charger.chargePointId} returned OCPP Unlocked`,
      });
    } catch (err) {
      toast.error(`Unlock failed on ${charger.chargePointId}`, {
        description: err instanceof Error ? err.message : 'Command failed',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className={cn(
        'machined-surface rounded-lg flex flex-col justify-between transition-colors duration-150 hover:border-[#313B4F]',
        isFaultOrOffline && 'border-red-500/35 hover:border-red-500/55',
        gridPause && 'border-amber-500/35 hover:border-amber-500/55',
      )}
    >
      {/* Zone 1: Compact Hardware Header */}
      <div className="px-3.5 py-2.5 border-b border-[#232A38] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-mono text-[13px] font-semibold text-[#F3F5F8] truncate">
              {charger.chargePointId} #{connector.connectorNo}
            </span>
            <span className="tabular-mono text-[10px] font-medium text-[#8B95A7] bg-[#080A0E] border border-[#232A38] rounded px-1.5 py-0.5 whitespace-nowrap">
              {parseDecimal(charger.maxKw).toFixed(0)} kW {charger.chargerType} ·{' '}
              {connector.connectorType}{portal?.virtualPoints.includes(charger.chargePointId) && ' · Virtual charger'}
            </span>
          </div>
        </div>
        <StatusBadge tone={badge.tone} label={badge.label} />
      </div>

      {/* Zone 2: Tabular Telemetry Body */}
      <div className="p-3.5 space-y-3 flex-1">
        {/* Live Power & SoC Row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
              Live Draw
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className="tabular-mono text-lg font-semibold text-[#F3F5F8] leading-none">
                {isFaultOrOffline || !session || liveKw===null ? '—' : formatKw(liveKw, 1)}
              </span>
              {load?.throttledChargerIds.includes(charger.chargerId) && !gridPause && (
                <span className="tabular-mono text-[10px] text-amber-400">
                  {throttleLimit ? `cap ${parseDecimal(throttleLimit).toFixed(0)} kW` : 'Capped'}
                </span>
              )}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
              Battery SoC
            </div>
            <div className="mt-0.5 tabular-mono text-lg font-semibold text-[#F3F5F8] leading-none">
              {socPct !== null ? `${socPct}%` : '—'}
            </div>
          </div>
        </div>

        {/* SoC Mini Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-[#080A0E] border border-[#232A38] overflow-hidden">
          <motion.div
            initial={false}
            animate={{ width: `${socPct ?? 0}%` }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              'h-full rounded-full',
              isFaultOrOffline
                ? 'bg-red-500/70'
                : gridPause
                  ? 'bg-amber-400'
                  : 'bg-emerald-500',
            )}
          />
        </div>

        {/* Vehicle & Heartbeat Metadata */}
        <div className="grid grid-cols-2 gap-2 pt-0.5 text-xs">
          <div className="min-w-0">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
              Vehicle
            </div>
            {session ? (
              <button
                type="button"
                onClick={() => setSelectedSessionId(session.sessionId)}
                className="mt-0.5 tabular-mono text-xs font-medium text-[#F3F5F8] hover:text-sky-400 transition-colors truncate block text-left"
              >
                {session.vehicle.registration}
              </button>
            ) : (
              <div className="mt-0.5 tabular-mono text-xs text-[#5E687A]">No active session</div>
            )}
          </div>

          <div className="text-right min-w-0">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
              Status updated
            </div>
            <div
              className={cn(
                'mt-0.5 tabular-mono text-xs',
                charger.status === 'OFFLINE' ? 'text-red-400 font-medium' : 'text-[#8B95A7]',
              )}
            >
              {formatRelativeAge(charger.updatedAt, nowMs)}
            </div>
          </div>
        </div>

        {/* Fault / Error Strip */}
        {charger.errorCode && (
          <div className="flex items-center gap-1.5 rounded bg-red-500/10 border border-red-500/25 px-2 py-1 text-[11px] text-red-400">
            <AlertOctagon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            <span className="tabular-mono truncate">OCPP: {charger.errorCode}</span>
          </div>
        )}
      </div>

      {/* Zone 3: Hairline-Separated Action Footer */}
      <div className="px-3 py-2 border-t border-[#232A38] flex flex-wrap items-center justify-between gap-1.5 bg-[#0B0D11]/35 rounded-b-lg">
        <div className="flex items-center gap-1.5">
          {!canStart && !canStop ? <span className="text-xs text-slate-400">{reason}</span> : canStart ? (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button size="sm" variant="emerald" disabled={offline || busyAction !== null}>
                  <Play className="h-3 w-3" strokeWidth={1.5} />
                  <span>Remote Start</span>
                  <ChevronDown className="h-3 w-3 opacity-75" strokeWidth={1.5} />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  sideOffset={5}
                  align="start"
                  className="z-50 w-56 rounded-lg bg-[#12161E] border border-[#313B4F] p-1 shadow-xl"
                >
                  <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                    Select Vehicle RFID
                  </div>
                  {availableVehicles.map((v) => (
                    <DropdownMenu.Item
                      key={v.vehicleId}
                      onSelect={() => void handleRemoteStart(v)}
                      className="flex items-center justify-between gap-2 rounded px-2 py-1.5 text-xs text-[#F3F5F8] hover:bg-[#191F2B] cursor-pointer outline-none min-h-11 lg:min-h-0"
                    >
                      <span className="tabular-mono font-medium break-words">{v.registration}</span>
                      <span className="text-[11px] text-[#8B95A7] truncate">
                        {v.driverName ?? 'Unassigned'}
                      </span>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          ) : (
            <Button
              size="sm"
              variant="danger"
              disabled={!canStop || busyAction !== null}
              onClick={() => void handleRemoteStop()}
            >
              <Square className="h-3 w-3" strokeWidth={1.5} />
              <span>Remote Stop</span>
            </Button>
          )}
        </div>

        {/* CPO_ADMIN Hardware Actions */}
        {role === 'CPO_ADMIN' && (
          <div className="flex items-center gap-1">
            <InfoTooltip content="Send OCPP Soft Reset">
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Soft reset ${charger.chargePointId}`}
                disabled={offline || busyAction !== null}
                onClick={() => void handleSoftReset()}
                className="min-w-11 px-2 lg:min-w-0"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </InfoTooltip>

            <InfoTooltip content="Unlock Connector Latch">
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Unlock connector #${connector.connectorNo} on ${charger.chargePointId}`}
                disabled={offline || busyAction !== null}
                onClick={() => void handleUnlock()}
                className="min-w-11 px-2 lg:min-w-0"
              >
                <LockOpen className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </InfoTooltip>

            <InfoTooltip content={`Inspect OCPP Wire Log (${charger.chargePointId})`}>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Inspect OCPP logs for ${charger.chargePointId}`}
                onClick={() => openOcppForCharger(charger.chargePointId)}
                className="min-w-11 px-2 lg:min-w-0"
              >
                <Terminal className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Button>
            </InfoTooltip>
          </div>
        )}
      </div>
    </div>
  );
}
