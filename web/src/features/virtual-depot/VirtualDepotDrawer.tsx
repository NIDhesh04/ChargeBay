import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  FlaskConical,
  Gauge,
  RefreshCw,
  WifiOff,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { apiClient, GURUGRAM_SITE_ID } from '../../shared/api/client';
import type { SimulatorScenario } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SlideOverDrawer, StatusBadge } from '../../shared/ui/Primitives';

interface ScenarioSpec {
  action: SimulatorScenario;
  title: string;
  endpointTag: string;
  description: string;
  expectedEffect: string;
  tone: 'emerald' | 'amber' | 'red' | 'sky';
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

const SCENARIOS: ScenarioSpec[] = [
  {
    action: 'start-dc',
    title: 'Start DC demo session',
    endpointTag: 'POST /simulator/scenarios/start-dc',
    description:
      'Boots a session on a 60 kW CCS2 charger on GGM-DC-01 with live StartTransaction and ticking MeterValues.',
    expectedEffect: 'Emits StartTransaction + MeterValues · Updates live kW & SoC%',
    tone: 'emerald',
    icon: Zap,
  },
  {
    action: 'drop-4g',
    title: 'Inject 4G Cellular Drop',
    endpointTag: 'POST /simulator/scenarios/drop-4g',
    description:
      'Interrupts heartbeats on GGM-DC-01, marks charger OFFLINE after the watchdog timeout, and transitions its active session to ORPHANED.',
    expectedEffect: 'Raises CRITICAL Ops Alert · Enables Reconcile Session workflow',
    tone: 'red',
    icon: WifiOff,
  },
  {
    action: 'fault',
    title: 'Inject Ground Failure Fault',
    endpointTag: 'POST /simulator/scenarios/fault',
    description:
      'Simulates an insulation fault on GGM-DC-01 and emits StatusNotification (GroundFailure) into OCPP Wire Log.',
    expectedEffect: 'Reports GroundFailure in the wire log',
    tone: 'red',
    icon: AlertOctagon,
  },
  {
    action: 'peak-load',
    title: 'Simulate peak load',
    endpointTag: 'POST /simulator/scenarios/peak-load',
    description:
      'Pushes Gurugram Depot 1 load toward the throttle threshold using five simulated bays.',
    expectedEffect: 'Watch applied caps in the grid load panel',
    tone: 'amber',
    icon: Gauge,
  },
  {
    action: 'recover-all',
    title: 'Recover All Chargers',
    endpointTag: 'POST /simulator/scenarios/recover-all',
    description:
      'Restores cellular links, clears injected GroundFailure and transformer curtailment, and returns bays to healthy baseline.',
    expectedEffect: 'Closes simulated sessions · Preserves immutable billing history',
    tone: 'sky',
    icon: RefreshCw,
  },
];

export function VirtualDepotDrawer() {
  const {
    role,
    auth,
    virtualDepotOpen,
    setVirtualDepotOpen,
    activeSiteId,
    setActiveSiteId,
    refreshAll,
  } = useConsole();

  const [runningAction, setRunningAction] = useState<SimulatorScenario | null>(null);
  const [lastExecuted, setLastExecuted] = useState<{
    action: SimulatorScenario;
    at: string;
  } | null>(null);

  if (role !== 'CPO_ADMIN') return null;

  const executeScenario = async (spec: ScenarioSpec) => {
    setRunningAction(spec.action);
    try {
      // Switch to Gurugram Depot 1 so operator immediately observes virtual hardware response
      if (activeSiteId !== GURUGRAM_SITE_ID) {
        setActiveSiteId(GURUGRAM_SITE_ID);
      }
      await apiClient.triggerScenario(auth, spec.action);
      await refreshAll();
      setLastExecuted({
        action: spec.action,
        at: new Date().toLocaleTimeString('en-IN', { hour12: false }),
      });
      toast.success(`Scenario accepted: ${spec.title}`, {
        description: spec.expectedEffect,
      });
    } catch (err) {
      toast.error(`Scenario failed: ${spec.title}`, {
        description: err instanceof Error ? err.message : 'Simulator error',
      });
    } finally {
      setRunningAction(null);
    }
  };

  return (
    <SlideOverDrawer
      open={virtualDepotOpen}
      onOpenChange={setVirtualDepotOpen}
      widthClass="w-full max-w-[420px]"
      title={
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-amber-400" strokeWidth={1.5} />
          <span>Virtual Depot Chaos Simulator</span>
        </div>
      }
      subtitle="Hardware test bench · Targets Gurugram Depot 1 virtual bays"
      headerRight={<StatusBadge tone="amber" label="TEST BENCH" />}
    >
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <div className="rounded-md bg-[#080A0E] border border-[#232A38] px-3 py-2 flex items-center justify-between text-[11px] text-[#8B95A7]">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-emerald-400" strokeWidth={1.5} />
            Live SSE Mutation Engine Ready
          </span>
          <span className="tabular-mono text-[#5E687A]">202 Accepted</span>
        </div>

        {SCENARIOS.map((spec) => {
          const Icon = spec.icon;
          const isBusy = runningAction === spec.action;
          const isRecent = lastExecuted?.action === spec.action;

          const iconColor =
            spec.tone === 'red'
              ? 'text-red-400'
              : spec.tone === 'amber'
                ? 'text-amber-400'
                : spec.tone === 'emerald'
                  ? 'text-emerald-400'
                  : 'text-sky-400';

          return (
            <div
              key={spec.action}
              className={cn(
                'rounded-lg bg-[#080A0E] border p-3.5 space-y-2.5 transition-colors',
                isRecent ? 'border-[#313B4F]' : 'border-[#232A38] hover:border-[#313B4F]',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className={cn('h-4 w-4 shrink-0', iconColor)} strokeWidth={1.5} />
                  <h3 className="text-[13px] font-semibold text-[#F3F5F8] truncate">
                    {spec.title}
                  </h3>
                </div>
                {isRecent && (
                  <span className="inline-flex items-center gap-1 tabular-mono text-[10px] text-emerald-400 shrink-0">
                    <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                    {lastExecuted.at}
                  </span>
                )}
              </div>

              <p className="text-xs text-[#8B95A7] leading-relaxed">{spec.description}</p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#191F2B]">
                <span className="tabular-mono text-[10px] text-[#5E687A] truncate">
                  {spec.endpointTag}
                </span>
                <Button
                  size="sm"
                  variant={
                    spec.tone === 'red'
                      ? 'danger'
                      : spec.tone === 'emerald'
                        ? 'emerald'
                        : 'secondary'
                  }
                  disabled={runningAction !== null}
                  onClick={() => void executeScenario(spec)}
                >
                  {isBusy ? 'Dispatching...' : 'Trigger'}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </SlideOverDrawer>
  );
}
