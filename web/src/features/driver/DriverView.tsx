import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BatteryCharging, LogOut, Zap } from 'lucide-react';
import { allPages, apiClient, ApiError, DEMO } from '../../shared/api/client';
import type { Charger, Connector, SessionDetail, UUID } from '../../shared/api/contracts';
import { DemoConnectionBanner } from '../../shared/ui/DemoConnectionBanner';
import { RoleSwitcher } from '../../shared/ui/RoleSwitcher';
import { useConsole } from '../../shared/state/ConsoleContext';

const panel = 'rounded-xl border border-slate-800 bg-[#12161e] p-5';
const button = 'min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50';
const pollMs = 3000;

function SocRing({ value }: { value: number | null }) {
  return (
    <svg viewBox="0 0 120 120" className="mx-auto w-36" role="img"
      aria-label={value === null ? 'Battery level unavailable' : `Battery level ${value}%`}>
      <circle cx="60" cy="60" r="51" fill="none" stroke="#2d3748" strokeWidth="8" />
      {value !== null && (
        <circle cx="60" cy="60" r="51" fill="none" stroke="#34d399" strokeWidth="8" pathLength="100"
          strokeDasharray={`${value} 100`} transform="rotate(-90 60 60)" />
      )}
      <text x="60" y="66" textAnchor="middle" fill="currentColor" fontSize="25" fontWeight="bold">
        {value === null ? '—' : `${value}%`}
      </text>
    </svg>
  );
}

function ReceiptView({ session, done }: { session: SessionDetail; done: () => void }) {
  const receipt = session.receipt;
  if (!receipt) return null;
  const slabs = { OFF_PEAK: 'Off-peak', STANDARD: 'Standard', PEAK: 'Peak' };
  return (
    <section className={panel}>
      <h1 className="text-xl font-semibold">Session receipt</h1>
      <p className="my-3 text-2xl font-bold">{session.energyKwh} kWh</p>
      <h2 className="mb-2 text-sm font-semibold text-slate-300">Time-of-day charges (IST)</h2>
      {receipt.lines.length === 0 && <p className="text-sm text-slate-400">No energy charges</p>}
      <dl className="space-y-3 text-sm">
        {receipt.lines.map(line => (
          <div key={line.slab} className="flex justify-between gap-3">
            <dt>{slabs[line.slab]} <span className="text-slate-400">· {line.energyKwh} kWh × ₹{line.rateInr}</span></dt>
            <dd>₹{line.amountInr}</dd>
          </div>
        ))}
        <div className="flex justify-between"><dt>Idle fee · {receipt.idleMinutes} min</dt><dd>₹{receipt.idleInr}</dd></div>
        <div className="flex justify-between"><dt>CGST (9%)</dt><dd>₹{receipt.cgstInr}</dd></div>
        <div className="flex justify-between"><dt>SGST (9%)</dt><dd>₹{receipt.sgstInr}</dd></div>
        <div className="flex justify-between border-t border-slate-700 pt-3 text-base font-semibold">
          <dt>Total</dt><dd>₹{receipt.totalInr}</dd>
        </div>
      </dl>
      <button className={`${button} mt-5 w-full bg-emerald-400 text-slate-950`} onClick={done}>Done</button>
    </section>
  );
}

export default function DriverView() {
  const { auth, returnToLanding, sseStatus, previewConnection } = useConsole();
  const cache = useQueryClient();
  const key = (name: string) => [auth.userId, name];
  const receiptKey = `chargebay:driver-session:${auth.userId}`;
  const [trackedId, setTrackedId] = useState(() => sessionStorage.getItem(receiptKey));
  const [vehicleId, setVehicleId] = useState<UUID>('');
  const [pendingUntil, setPendingUntil] = useState(0);
  const [stoppingId, setStoppingId] = useState<UUID | null>(null);
  const [confirmedStop, setConfirmedStop] = useState(false);
  const [notice, setNotice] = useState('');
  const fallback = sseStatus !== 'LIVE' ? pollMs : false;

  const chargers = useQuery({ queryKey: key('chargers'), queryFn: () => allPages(apiClient.getChargers),
    refetchInterval: fallback, refetchIntervalInBackground: true });
  const active = useQuery({ queryKey: key('active-session'), queryFn: () => apiClient.getActiveSession(auth),
    refetchInterval: pendingUntil || stoppingId ? pollMs : fallback, refetchIntervalInBackground: true });
  const vehicles = useQuery({ queryKey: key('driver-vehicles'), queryFn: () => allPages(query => apiClient.getDriverVehicles(auth, query)) });
  const session = active.data?.session;
  const sessionId = session?.sessionId;
  const final = useQuery({
    queryKey: [...key('driver-receipt'), trackedId],
    enabled: !!trackedId && active.data?.session === null,
    queryFn: () => apiClient.getSessionDetail(auth, trackedId!),
    refetchInterval: query => query.state.data?.receipt ? false : pollMs,
  });
  const chosenVehicle = vehicles.data?.find(vehicle => vehicle.vehicleId === vehicleId) ?? vehicles.data?.[0];
  const currentBay = chargers.data?.find(charger => charger.chargerId === session?.chargerId)
    ?.connectors.find(connector => connector.connectorNo === session?.connectorNo);
  const showGridPause = active.data?.pausedByLoadManager && currentBay?.status === 'SUSPENDED_EVSE';

  useEffect(() => {
    if (!sessionId) return;
    sessionStorage.setItem(receiptKey, sessionId);
    setTrackedId(sessionId);
    setPendingUntil(0);
  }, [sessionId, receiptKey]);
  useEffect(() => {
    if (!pendingUntil) return;
    const timer = setTimeout(() => {
      setPendingUntil(0);
      setNotice('The charger has not started a session. Check the connector and try again.');
    }, Math.max(0, pendingUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [pendingUntil]);
  useEffect(() => {
    if (!stoppingId) return;
    const timer = setTimeout(() => setStoppingId(null), 30_000);
    return () => clearTimeout(timer);
  }, [stoppingId]);

  function refresh() {
    for (const name of ['active-session', 'chargers', 'driver-receipt'])
      void cache.invalidateQueries({ queryKey: key(name) });
  }
  const start = useMutation({
    mutationFn: ({ charger, connector, vehicle }: { charger: Charger; connector: Connector; vehicle: UUID }) =>
      apiClient.remoteStart(auth, charger.chargerId, { connectorNo: connector.connectorNo, vehicleId: vehicle }),
    onMutate: () => setNotice(''),
    onSuccess: () => { setPendingUntil(Date.now() + 30_000); refresh(); },
    onError: (error: Error) => {
      setNotice(error instanceof ApiError && error.problem.status === 409
        ? 'This bay or vehicle is no longer available. Check the refreshed list and try again.' : error.message);
      refresh();
    },
  });
  const stop = useMutation({
    mutationFn: (current: SessionDetail) =>
      apiClient.remoteStop(auth, current.chargerId, { sessionId: current.sessionId }),
    onMutate: () => { setConfirmedStop(false); setNotice(''); },
    onSuccess: (_, current) => { setStoppingId(current.sessionId); refresh(); },
    onError: (error: Error) => { setNotice(error.message); refresh(); },
  });

  const bays = (chargers.data ?? []).flatMap(charger => charger.connectors
    .filter(connector => connector.status === 'AVAILABLE' &&
      !['OFFLINE', 'FAULTED', 'UNAVAILABLE'].includes(charger.status))
    .map(connector => ({ charger, connector })));

  return (
    <main className={`min-h-dvh bg-[#0b0e13] px-4 py-6 text-slate-100 ${DEMO ? 'pb-24' : ''}`}>
      {DEMO && <div className="fixed bottom-3 inset-x-3 z-40 w-fit max-w-[calc(100%_-_1.5rem)]"><RoleSwitcher /></div>}
      <div className="mx-auto max-w-md space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 font-bold"><Zap className="size-4 text-emerald-400" /> ChargeBay</p>
            <p className="text-xs text-slate-400">{auth.displayName} · {previewConnection ? 'Simulation' : sseStatus === 'LIVE' ? 'Live' : 'Polling while reconnecting'}</p>
          </div>
          <button onClick={returnToLanding} className={`${button} flex items-center gap-2 text-slate-300`}>
            <LogOut className="size-4" /> Sign out
          </button>
        </header>
        <DemoConnectionBanner />
        {notice && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-200">{notice}</p>}
        {active.isPending && <p role="status" className="text-sm text-sky-200">Checking your charging session…</p>}
        {active.isError && <p role="alert" className="text-sm text-rose-300">Could not refresh the current session.</p>}
        {session ? (
          <section className={panel}>
            <h1 className="text-xl font-semibold">Live session</h1>
            <p className="mb-5 text-sm text-slate-400">{session.vehicle.registration} · {session.siteName} · Bay {session.connectorNo}</p>
            <SocRing value={session.socPct} />
            <dl className="my-5 grid grid-cols-3 gap-3 text-center text-sm">
              <div><dt className="text-slate-400">Power</dt><dd>{session.powerKw ?? '—'} kW</dd></div>
              <div><dt className="text-slate-400">Energy</dt><dd>{session.energyKwh} kWh</dd></div>
              <div><dt className="text-slate-400">Running cost</dt><dd>₹{session.runningCostInr}</dd></div>
            </dl>
            {currentBay?.status === 'SUSPENDED_EVSE' && (
              <p role="status" className="mb-4 rounded-lg bg-amber-950/50 p-3 text-sm text-amber-200">
                {showGridPause ? 'Paused (Grid Cap). Charging resumes when capacity returns.' : 'Charging paused by the station.'}
              </p>
            )}
            {confirmedStop ? (
              <div className="space-y-2 rounded-lg border border-rose-900 p-3">
                <p className="text-sm">End charging for {session.vehicle.registration}?</p>
                <div className="flex flex-wrap gap-2">
                  <button className={`${button} bg-rose-700`} onClick={() => stop.mutate(session)}>Confirm stop</button>
                  <button className={button} onClick={() => setConfirmedStop(false)}>Keep charging</button>
                </div>
              </div>
            ) : (
              <button className={`${button} w-full border border-rose-800 text-rose-300`}
                disabled={stop.isPending || stoppingId === session.sessionId} onClick={() => setConfirmedStop(true)}>
                {stop.isPending || stoppingId === session.sessionId ? 'Waiting for charger to stop…' : 'Stop charging'}
              </button>
            )}
          </section>
        ) : final.data?.receipt ? (
          <ReceiptView session={final.data} done={() => {
            sessionStorage.removeItem(receiptKey);
            setTrackedId(null);
            setNotice('');
          }} />
        ) : trackedId ? (
          <section className={panel}>
            <h1 className="text-xl font-semibold">Waiting for receipt</h1>
            <p className="my-3 text-sm text-slate-400">{final.data?.status === 'ORPHANED'
              ? 'The charger disconnected. The receipt will appear after reconciliation.'
              : final.isError ? 'The receipt could not be loaded.' : 'The receipt will appear after the charger reports its final meter reading.'}</p>
            {final.isError && <button className={button} onClick={() => void final.refetch()}>Retry</button>}
          </section>
        ) : (
          <section className={panel}>
            <h1 className="text-xl font-semibold">Choose a bay</h1>
            <label className="my-4 block text-sm text-slate-300">
              Assigned vehicle
              <select value={chosenVehicle?.vehicleId ?? ''} onChange={event => setVehicleId(event.target.value)}
                className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-slate-700 bg-[#0b0e13] px-3 text-base">
                {!chosenVehicle && <option value="">{vehicles.isPending ? 'Loading vehicles…' : 'No assigned vehicle found'}</option>}
                {vehicles.data?.map(vehicle => <option key={vehicle.vehicleId} value={vehicle.vehicleId}>{vehicle.registration}</option>)}
              </select>
            </label>
            {vehicles.isError && <p role="alert" className="mb-3 text-sm text-rose-300">Could not load your vehicles.</p>}
            {pendingUntil > 0 && <p role="status" className="mb-3 text-sm text-emerald-300">Start accepted. Waiting for the charger…</p>}
            {chargers.isPending && <p role="status" className="text-sm text-slate-400">Loading bays…</p>}
            {chargers.isError && <p role="alert" className="text-sm text-rose-300">Could not refresh bays.</p>}
            {chargers.isSuccess && !bays.length && <p className="text-sm text-slate-400">No bays are available.</p>}
            <ul className="space-y-2">
              {bays.map(({ charger, connector }) => (
                <li key={`${charger.chargerId}:${connector.connectorNo}`}>
                  <button className={`${button} flex w-full items-center gap-3 border border-slate-700 text-left hover:border-emerald-400`}
                    disabled={!chosenVehicle || !active.isSuccess || start.isPending || pendingUntil > 0 || chargers.isError}
                    onClick={() => chosenVehicle && start.mutate({ charger, connector, vehicle: chosenVehicle.vehicleId })}>
                    <BatteryCharging className="size-5 shrink-0 text-emerald-400" />
                    <span>{charger.chargePointId} · Bay {connector.connectorNo}
                      <span className="block text-xs text-slate-400">{connector.connectorType} · Up to {charger.maxKw} kW</span>
                    </span>
                    <span className="ml-auto text-emerald-300">Start</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
