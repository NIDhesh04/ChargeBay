import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiClient } from '../../shared/api/client';
import type { SessionDetail } from '../../shared/api/contracts';
import {
  formatInr,
  formatIstDateTime,
  formatKwh,
  parseDecimal,
  toFixedDecimal,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button } from '../../shared/ui/Primitives';

export function ReconcileModal() {
  const { auth, role, reconcileSessionId, setReconcileSessionId, allChargers, refreshAll } =
    useConsole();
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!reconcileSessionId || role !== 'CPO_ADMIN') {
      setDetail(null);
      return;
    }
    let active = true;
    void apiClient
      .getSessionDetail(auth, reconcileSessionId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((error:Error) => {
        if(active) toast.error(error.message);
        if (active) setDetail(null);
      });
    return () => {
      active = false;
    };
  }, [auth, reconcileSessionId, role]);

  if (role !== 'CPO_ADMIN') return null;

  const open = Boolean(reconcileSessionId);
  const charger = detail ? allChargers.find((c) => c.chargerId === detail.chargerId) : undefined;
  const lastReading = detail ? detail.meterReadings[detail.meterReadings.length - 1] : undefined;



  const handleConfirm = async () => {
    if (!reconcileSessionId) return;
    setSubmitting(true);
    try {
      const reconciled = await apiClient.reconcileSession(auth, reconcileSessionId);
      await refreshAll();
      setReconcileSessionId(null);
      toast.success(`Session reconciled · ${reconciled.vehicle.registration}`, {
        description: `Settled ${formatKwh(reconciled.energyKwh, 3)} for ${formatInr(reconciled.receipt?.totalInr ?? reconciled.runningCostInr)}`,
      });
    } catch (err) {
      toast.error('Reconciliation failed', {
        description: err instanceof Error ? err.message : 'Unable to lock session',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && setReconcileSessionId(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#080A0E]/80" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%_-_2rem)] max-w-md max-h-[calc(100dvh_-_2rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-lg bg-[#12161E] border border-[#313B4F] shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#232A38]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" strokeWidth={1.5} />
              <div>
                <Dialog.Title className="text-sm font-semibold text-[#F3F5F8]">
                  Reconcile Orphaned Session
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#8B95A7] mt-0.5">
                  Closes session at last validated OCPP meter reading and issues GST receipt.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close modal"
                className="size-11 shrink-0 lg:size-7 inline-flex items-center justify-center rounded-md text-[#8B95A7] hover:text-[#F3F5F8] hover:bg-[#191F2B]"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </Dialog.Close>
          </div>

          {detail ? (
            <div className="p-4 space-y-3.5">
              <div className="rounded-md bg-[#080A0E] border border-[#232A38] divide-y divide-[#232A38] text-xs">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[#8B95A7]">Charger &amp; Connector</span>
                  <span className="tabular-mono font-medium text-[#F3F5F8]">
                    {charger?.chargePointId ?? detail.chargerId.slice(0, 8)} · #{detail.connectorNo}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[#8B95A7]">Vehicle Registration</span>
                  <span className="tabular-mono font-medium text-[#F3F5F8]">
                    {detail.vehicle.registration}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[#8B95A7]">Last Meter Reading</span>
                  <span className="tabular-mono font-medium text-[#F3F5F8]">
                    {lastReading ? `${lastReading.meterWh.toLocaleString('en-IN')} Wh` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[#8B95A7]">Latest sample time</span>
                  <span className="tabular-mono text-[#8B95A7]">
                    {lastReading ? formatIstDateTime(lastReading.recordedAt) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[#8B95A7]">Computed Delivered Energy</span>
                  <span className="tabular-mono font-semibold text-emerald-400">
                    {formatKwh(detail.energyKwh, 3)}
                  </span>
                </div>
              </div>

              {/* Partial INR Estimate */}
              <div className="rounded-md bg-[#080A0E] border border-[#232A38] px-3 py-2.5 space-y-1.5 text-xs">

                <div className="flex items-center justify-between pt-1.5 border-t border-[#232A38] font-semibold text-[#F3F5F8]">
                  <span>Running estimate · tax included</span>
                  <span className="tabular-mono text-sm">{formatInr(detail.runningCostInr)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <Button variant="secondary" onClick={() => setReconcileSessionId(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  disabled={submitting}
                  onClick={() => void handleConfirm()}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>{submitting ? 'Reconciling...' : 'Confirm Settlement'}</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-[#8B95A7]">Loading session telemetry...</div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
