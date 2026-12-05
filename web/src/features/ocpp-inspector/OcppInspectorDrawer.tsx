import {useQuery} from '@tanstack/react-query';
import {apiClient} from '../../shared/api/client';

function decoded(frame:OcppFrame):OcppFrame {
  const payload=frame.frame[3];
  if(frame.frame[2]==='StatusNotification' && payload && typeof payload==='object' &&
      !Array.isArray(payload) && typeof payload.errorCode==='string' && payload.errorCode!=='NoError')
    return {...frame,errorCode:payload.errorCode};
  return frame;
}
import {
  AlertOctagon,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import type { Json, OcppFrame } from '../../shared/api/contracts';
import { cn } from '../../shared/lib/cn';
import { formatIstTime } from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SlideOverDrawer, StatusBadge } from '../../shared/ui/Primitives';

interface RemediationSpec {
  title: string;
  subsystem: string;
  rootCause: string;
  steps: string[];
}

const faultNames: Record<string,string> = {
  GroundFailure:'Ground fault', OverCurrentFailure:'Overcurrent',
  EVCommunicationError:'Vehicle communication error', ConnectorLockFailure:'Connector lock fault',
};

function getRemediationForFrame(frame: OcppFrame): RemediationSpec | null {
  if (frame.errorCode && frame.frame[0]!==4) {
    return {
      title:faultNames[frame.errorCode] ?? frame.errorCode,
      subsystem:frame.chargePointId,
      rootCause:'The charger reported '+frame.errorCode+'. The code alone does not establish the cause.',
      steps:['Check the connector number and vendor diagnostics in the frame.',
        'Refer the fault to qualified service personnel before returning the bay to use.']
    };
  }
  if (frame.action === 'CALLERROR' || frame.frame[0] === 4) {
    return {
      title: `OCPP Protocol CALLERROR (${frame.errorCode ?? 'InternalError'})`,
      subsystem: 'OCPP 1.6J Charge Point Firmware',
      rootCause:
        typeof frame.frame[3] === 'string'
          ? frame.frame[3]
          : 'Charge point returned an error frame rejecting or failing the RPC exchange.',
      steps: [
        'Inspect frame payload parameters for schema or state-machine mismatch.',
        'Check recent Heartbeat frames and active connector status on Ops Dashboard.',
        'Review the charger diagnostics before retrying the command.',
      ],
    };
  }
  return null;
}

function SyntaxJson({ value }: { value: Json }) {
  const formatted = JSON.stringify(value, null, 2);
  // Crisp muted industrial token coloring (zero neon)
  const tokens = formatted.split(
    /("(?:\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
  );

  return (
    <pre className="tabular-mono text-[11px] leading-relaxed overflow-x-auto text-[#8B95A7] select-text">
      {tokens.map((tok, i) => {
        if (!tok) return null;
        if (/^".*":$/.test(tok)) {
          return (
            <span key={i} className="text-[#94A3B8]">
              {tok}
            </span>
          );
        }
        if (/^"/.test(tok)) {
          return (
            <span key={i} className="text-emerald-300/85">
              {tok}
            </span>
          );
        }
        if (/^(true|false|null)$/.test(tok)) {
          return (
            <span key={i} className="text-amber-300/85">
              {tok}
            </span>
          );
        }
        if (/^-?\d/.test(tok)) {
          return (
            <span key={i} className="text-sky-300/90">
              {tok}
            </span>
          );
        }
        return <React.Fragment key={i}>{tok}</React.Fragment>;
      })}
    </pre>
  );
}

const ACTION_OPTIONS = [
  'ALL',
  'BootNotification',
  'Heartbeat',
  'StartTransaction',
  'MeterValues',
  'SetChargingProfile',
  'StopTransaction',
  'StatusNotification',
  'RemoteStartTransaction',
  'RemoteStopTransaction',
  'Reset',
  'UnlockConnector',
  'CALLERROR',
];

export function OcppInspectorDrawer() {
  const {
    role,
    ocppDrawerOpen,
    setOcppDrawerOpen,
    ocppFrames, allChargers, auth,
    ocppFilterChargePointId,
    clearOcppFrames,
  } = useConsole();

  const [cpSearch, setCpSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [dirFilter, setDirFilter] = useState<'ALL' | 'INBOUND' | 'OUTBOUND'>('ALL');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [paused, setPaused] = useState(false);
  const [frozenFrames, setFrozenFrames] = useState<OcppFrame[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [history,setHistory]=useState('');
  const [page,setPage]=useState(0);
  useEffect(()=>setPage(0),[errorsOnly]);
  const saved=useQuery({
    queryKey:[auth.userId,'savedLogs',history,actionFilter,dirFilter,errorsOnly,page],
    enabled:!!history && ocppDrawerOpen && role==='CPO_ADMIN',
    queryFn:()=>apiClient.getLogs(history,{page,size:100,errorsOnly,direction:dirFilter==='ALL'?undefined:dirFilter,action:actionFilter==='ALL'?undefined:actionFilter})
  });
  useEffect(() => {
    setHistory(''); setPage(0);
    setCpSearch(ocppFilterChargePointId);
  }, [ocppFilterChargePointId, ocppDrawerOpen]);

  if (role !== 'CPO_ADMIN') return null;

  const togglePause = () => {
    if (!paused) {
      setFrozenFrames(ocppFrames);
      setPaused(true);
    } else {
      setPaused(false);
      setFrozenFrames([]);
    }
  };

  const activeSource = history ? saved.data?.content ?? [] : paused ? frozenFrames : ocppFrames;
  const bufferedCount = paused
    ? Math.max(0, ocppFrames.length - frozenFrames.length + (ocppFrames[0]?.logId !== frozenFrames[0]?.logId ? 1 : 0))
    : 0;

  const filtered = useMemo(() => {
    const q = cpSearch.trim().toLowerCase();
    return activeSource.map(decoded).filter((f) => {
      if (q && !f.chargePointId.toLowerCase().includes(q)) return false;
      if (actionFilter !== 'ALL' && f.action !== actionFilter) return false;
      if (dirFilter !== 'ALL' && f.direction !== dirFilter) return false;
      if (errorsOnly && !f.errorCode && f.action !== 'CALLERROR' && f.frame[0] !== 4) {
        return false;
      }
      return true;
    });
  }, [activeSource, cpSearch, actionFilter, dirFilter, errorsOnly]);

  return (
    <SlideOverDrawer
      open={ocppDrawerOpen}
      onOpenChange={setOcppDrawerOpen}
      widthClass="w-full max-w-[620px]"
      title="Raw OCPP 1.6J Wire-Log Inspector"
      subtitle={`Bounded ring buffer · ${ocppFrames.length} / 500 frames retained`}
      headerRight={
        <StatusBadge
          tone={paused ? 'amber' : 'emerald'}
          label={paused ? `Paused (+${bufferedCount} buffered)` : 'Streaming'}
        />
      }
    >
      {/* Sticky Filter Toolbar */}
      <div className="p-3 border-b border-[#232A38] bg-[#12161E] space-y-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <select className="min-h-11 max-w-full bg-slate-900 text-base lg:min-h-7 lg:text-xs p-2 rounded" aria-label="Log source" value={history}
            onChange={e=>{setHistory(e.target.value);setPage(0);setCpSearch('');setPaused(false);}}>
            <option value="">Live buffer</option>
            {allChargers.map(c=><option key={c.chargerId} value={c.chargerId}>History · {c.chargePointId}</option>)}
          </select>
          {history && <div className="flex items-center gap-2 text-xs">
            <Button disabled={!page} onClick={()=>setPage(page-1)}>Previous</Button>
            {saved.isLoading?'Loading…':(page+1)+' / '+Math.max(1,saved.data?.totalPages ?? 0)}
            <Button disabled={page+1 >= (saved.data?.totalPages ?? 0)} onClick={()=>setPage(page+1)}>Next</Button>
          </div>}
          <div className="relative flex-1 min-w-0 basis-full sm:basis-auto sm:min-w-[150px]">
            <Search
              className="h-3.5 w-3.5 text-[#5E687A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              type="text"
              hidden={!!history} value={cpSearch}
              onChange={(e) => setCpSearch(e.target.value)}
              placeholder="chargePointId (e.g. GGM-DC-01)"
              aria-label="Filter by chargePointId"
              className="w-full min-h-11 lg:min-h-7 pl-8 pr-2.5 rounded-md bg-[#080A0E] border border-[#232A38] tabular-mono text-base lg:text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F]"
            />
          </div>

          {/* Action Dropdown */}
          <select
            aria-label="Filter by OCPP action"
            value={actionFilter}
            onChange={(e) => {setPage(0);setActionFilter(e.target.value)}}
            className="min-h-11 lg:min-h-7 max-w-full px-2 rounded-md bg-[#080A0E] border border-[#232A38] text-xs text-[#F3F5F8] focus:outline-none focus:border-[#313B4F]"
          >
            {ACTION_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {a === 'ALL' ? 'All Actions' : a}
              </option>
            ))}
          </select>

          {/* Direction Segmented Toggle */}
          <div className="inline-flex max-w-full flex-wrap items-center p-0.5 rounded-md bg-[#080A0E] border border-[#232A38]">
            {(
              [
                { id: 'ALL', label: 'ALL' },
                { id: 'INBOUND', label: 'IN' },
                { id: 'OUTBOUND', label: 'OUT' },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {setPage(0);setDirFilter(d.id)}}
                className={cn(
                  'min-h-11 min-w-11 lg:min-h-6 lg:min-w-0 px-2 rounded text-[11px] tabular-mono font-medium transition-colors',
                  dirFilter === d.id
                    ? 'bg-[#191F2B] text-[#F3F5F8]'
                    : 'text-[#5E687A] hover:text-[#8B95A7]',
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setErrorsOnly((v) => !v)}
              className={cn(
                'min-h-11 lg:min-h-7 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors',
                errorsOnly
                  ? 'bg-red-500/15 border-red-500/40 text-red-400'
                  : 'bg-[#080A0E] border-[#232A38] text-[#8B95A7] hover:text-[#F3F5F8]',
              )}
            >
              <AlertOctagon className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Errors Only</span>
            </button>
            <span className="tabular-mono text-[11px] text-[#5E687A]">
              {filtered.length} matching
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" hidden={!!history} onClick={togglePause}>
              {paused ? (
                <>
                  <Play className="h-3 w-3 text-emerald-400" strokeWidth={1.5} />
                  <span>Resume ({bufferedCount})</span>
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3 text-amber-400" strokeWidth={1.5} />
                  <span>Pause Stream</span>
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              hidden={!!history} onClick={() => {
                clearOcppFrames();
                setFrozenFrames([]);
                setExpandedId(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Clear</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Sunken #080A0E Terminal Viewport */}
      <div className="flex-1 overflow-y-auto bg-[#080A0E] divide-y divide-[#191F2B]">
        {filtered.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-1.5">
            <div className="tabular-mono text-xs text-[#8B95A7]">
              No OCPP frames match current filter criteria.
            </div>
            <div className="text-[11px] text-[#5E687A]">
              Trigger a bay command or Virtual Depot scenario to inspect live wire traffic.
            </div>
          </div>
        ) : (
          filtered.map((frame) => {
            const isExpanded = expandedId === frame.logId;
            const isError =
              Boolean(frame.errorCode) || frame.action === 'CALLERROR' || frame.frame[0] === 4;
            const remediation = isError ? getRemediationForFrame(frame) : null;

            return (
              <div
                key={frame.logId}
                className={cn(
                  'transition-colors',
                  isError ? 'bg-red-500/[0.04]' : 'hover:bg-[#12161E]/70',
                )}
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : frame.logId)}
                  className="w-full min-h-11 px-3 py-2 flex flex-wrap items-center gap-2 sm:flex-nowrap text-left focus-visible:outline-none focus-visible:bg-[#191F2B]"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 text-[#5E687A] shrink-0" strokeWidth={1.5} />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-[#5E687A] shrink-0" strokeWidth={1.5} />
                  )}

                  {/* [IN] / [OUT] Badge */}
                  <span
                    className={cn(
                      'tabular-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border shrink-0',
                      frame.direction === 'INBOUND'
                        ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                        : 'bg-[#191F2B] border-[#2A3344] text-[#8B95A7]',
                    )}
                  >
                    {frame.direction === 'INBOUND' ? 'IN' : 'OUT'}
                  </span>

                  {/* IST Timestamp with ms */}
                  <span className="tabular-mono text-[11px] text-[#5E687A] shrink-0">
                    {formatIstTime(frame.createdAt, true)}
                  </span>

                  {/* ChargePoint ID */}
                  <span className="tabular-mono text-[11px] font-medium text-[#F3F5F8] min-w-0 sm:w-[82px] sm:shrink-0 break-all sm:truncate">
                    {frame.chargePointId}
                  </span>

                  {/* Action / Error */}
                  <span
                    className={cn(
                      'tabular-mono text-xs basis-full break-all sm:basis-auto sm:flex-1 sm:truncate',
                      isError
                        ? 'text-red-400 font-medium'
                        : frame.action === 'SetChargingProfile'
                          ? 'text-amber-400'
                          : 'text-emerald-400/90',
                    )}
                  >
                    {frame.action ?? 'CALLRESULT'}
                    {frame.errorCode ? ` · ${frame.errorCode}` : ''}
                  </span>

                  {/* Latency */}
                  <span className="tabular-mono text-[11px] text-[#5E687A] shrink-0">
                    {frame.latencyMs !== null ? `${frame.latencyMs} ms` : '—'}
                  </span>
                </button>

                {/* Expanded JSON Payload + Diagnostic Remediation Card */}
                {isExpanded && (
                  <div className="px-4 pb-3 pt-1 space-y-2.5 bg-[#0B0D11]/90 border-t border-[#191F2B]">
                    <div className="rounded bg-[#080A0E] border border-[#232A38] p-2.5">
                      <SyntaxJson value={frame.frame} />
                    </div>

                    {remediation && (
                      <div className="rounded-md bg-[#12161E] border border-red-500/35 p-3 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-red-400">
                            <Wrench className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                            <span>Diagnostic &amp; Remediation Card</span>
                          </div>
                          <span className="tabular-mono text-[10px] text-[#8B95A7]">
                            {remediation.subsystem}
                          </span>
                        </div>
                        <div className="text-xs font-medium text-[#F3F5F8]">{remediation.title}</div>
                        <p className="text-xs text-[#8B95A7] leading-relaxed">
                          <span className="text-[#F3F5F8] font-medium">Reported detail · </span>
                          {remediation.rootCause}
                        </p>
                        <div className="space-y-1 pt-1 border-t border-[#232A38]">
                          <div className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                            Operator Next Actions
                          </div>
                          <ol className="space-y-1 text-xs text-[#8B95A7] list-decimal list-inside">
                            {remediation.steps.map((step, idx) => (
                              <li key={idx} className="leading-snug">
                                {step}
                              </li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </SlideOverDrawer>
  );
}
