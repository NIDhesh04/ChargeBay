import { RecordCell } from '../../shared/ui/RecordCell';
import {
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  ReceiptIndianRupee,
  Scale,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { apiClient, type InvoiceBreakdown } from '../../shared/api/client';
import { triggerBlobDownload } from '../../shared/lib/downloads';
import {
  formatCycleLabel,
  formatInr,
  formatIstTime,
  formatKwh,
  getIstParts,
  getTodForDate, minutes,
  parseDecimal,
  toFixedDecimal,
} from '../../shared/lib/formatters';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button, SkeletonBlock, StatusBadge, type SemanticTone } from '../../shared/ui/Primitives';

export function BillingView() {
  const { auth, role, portal, invoices, isTransitioning, dashboardData } = useConsole();
  const [now, setNow] = useState(() => new Date());
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const ist = getIstParts(now);
  const cursorPct = ((ist.hour * 60 + ist.minute + ist.second / 60) / 1440) * 100;
  const activeTod = getTodForDate(now,portal?.rates);
  const segments=(portal?.rates ?? []).flatMap(rule=>{
    const start=minutes(rule.start),end=minutes(rule.end);
    return end>start?[{rule,start,end}]:[{rule,start,end:1440},{rule,start:0,end}];
  }).sort((a,b)=>a.start-b.start);

  const totalBilledInr = invoices.reduce((acc, i) => acc + parseDecimal(i.totalInr), 0);
  const totalKwh = invoices.reduce((acc, i) => acc + parseDecimal(i.energyKwh), 0);
  const totalGstInr = invoices.reduce(
    (acc, i) => acc + parseDecimal(i.cgstInr) + parseDecimal(i.sgstInr),
    0,
  );

  const handleExport = async (row: InvoiceBreakdown, format: 'pdf' | 'csv') => {
    const key = `${row.fleetId}-${row.cycle}-${format}`;
    setDownloadingKey(key);
    try {
      const bytes =
        format === 'pdf'
          ? await apiClient.downloadInvoicePdf(auth, row.fleetId, row.cycle)
          : await apiClient.downloadInvoiceCsv(auth, row.fleetId, row.cycle);

      const filename = `chargebay-${row.cycle}.${format}`;
      triggerBlobDownload(
        bytes,
        filename,
        format === 'pdf' ? 'application/pdf' : 'text/csv;charset=utf-8',
      );
      toast.success(`Exported ${format.toUpperCase()} statement`, {
        description: `${filename} · ${row.fleetName}`,
      });
    } catch (err) {
      toast.error(`Failed to export ${format.toUpperCase()}`, {
        description: err instanceof Error ? err.message : 'Download error',
      });
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Billing KPI Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ReceiptIndianRupee className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <h1 className="text-sm font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Indian Commercial Billing &amp; Time-of-Day Tariffs
            </h1>
          </div>
          <p className="text-xs text-[#8B95A7] mt-0.5 tabular-mono">
            Asia/Kolkata (IST) settlement cycles · Immutable GST receipts ({portal?.gstComponentPct ?? '—'}% CGST + {portal?.gstComponentPct ?? '—'}% SGST)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-[#5E687A]">Total Billed</div>
            <div className="tabular-mono font-semibold text-[#F3F5F8]">
              {formatInr(toFixedDecimal(totalBilledInr, 2))}
            </div>
          </div>
          <div className="h-6 w-px bg-[#232A38]" />
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-[#5E687A]">Total Energy</div>
            <div className="tabular-mono font-semibold text-emerald-400">
              {formatKwh(toFixedDecimal(totalKwh, 3), 1)}
            </div>
          </div>
          <div className="h-6 w-px bg-[#232A38]" />
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-[#5E687A]">GST billed</div>
            <div className="tabular-mono font-semibold text-[#8B95A7]">
              {formatInr(toFixedDecimal(totalGstInr, 2))}
            </div>
          </div>
        </div>
      </div>

      {/* 24-Hour IST ToD Tariff Timeline Strip */}
      <section className="machined-surface rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <div>
              <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
                24-Hour IST Time-of-Day (ToD) Tariff Schedule
              </h2>
              <p className="text-xs text-[#8B95A7]">
                Active Window: <span className="text-[#F3F5F8] font-medium">{activeTod.label}</span>{' '}
                ({activeTod.window}) at{' '}
                <span className="tabular-mono text-[#F3F5F8] font-medium">
                  ₹{activeTod.rateInr}/kWh
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-mono">
            {portal?.rates.map(rule=><span key={rule.slab}>{rule.slab.replace('_','-')} ₹{rule.rateInr} ({rule.start}–{rule.end})</span>)}
          </div>
        </div>

        {/* Proportional 24h Segmented Bar + Live IST Cursor */}
        <div className="pt-6 pb-1">
          <div className="relative">
            {/* Live IST Cursor Tag */}
            <div
              className="absolute -top-6 -translate-x-1/2 z-10 pointer-events-none"
              style={{ left: `${cursorPct}%` }}
            >
              <span className="tabular-mono text-[10px] font-semibold text-[#0B0D11] bg-[#F3F5F8] rounded px-1.5 py-0.5 whitespace-nowrap shadow">
                {formatIstTime(now).slice(0, 5)} IST
              </span>
            </div>

            {/* Segmented 24h Bar */}
            <div className="relative h-9 w-full rounded-md bg-[#080A0E] border border-[#232A38] flex overflow-hidden">
              {segments.map(({start,end,rule})=>(
                <div key={start} style={{width:(end-start)/14.4+'%'}}
                  className={'flex flex-col items-center justify-center overflow-hidden text-xs '+(
                    rule.slab==='PEAK'?'bg-amber-950 text-amber-300':rule.slab==='OFF_PEAK'?'bg-emerald-950 text-emerald-300':'bg-sky-950 text-sky-300')}>
                  <span>{rule.slab.replace('_','-')}</span><span>₹{rule.rateInr}</span>
                </div>
              ))}

              {/* Live Vertical IST Cursor Line */}
              <div
                className="absolute top-0 bottom-0 w-[2px] bg-[#F3F5F8] z-10 pointer-events-none"
                style={{ left: `${cursorPct}%` }}
              />
            </div>

            {/* Hour Ticks */}
            <div className="flex items-center justify-between mt-1.5 tabular-mono text-[10px] text-[#5E687A]">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>

              <span>24:00 IST</span>
            </div>
          </div>
        </div>

        {/* Policy Strip */}
        <div className="pt-3 border-t border-[#232A38] grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="flex items-start gap-2 rounded bg-[#080A0E] border border-[#232A38] px-3 py-2">
            <Clock className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <div className="font-medium text-[#F3F5F8]">Idle Fee Policy</div>
              <div className="text-[11px] text-[#8B95A7] tabular-mono">
                {portal?.graceMinutes ?? '—'}m grace period · ₹{portal?.idleRateInr ?? '—'}/min while in Finishing
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded bg-[#080A0E] border border-[#232A38] px-3 py-2">
            <IndianRupee className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <div className="font-medium text-[#F3F5F8]">GST split</div>
              <div className="text-[11px] text-[#8B95A7] tabular-mono">
                {portal?.gstComponentPct ?? '—'}% CGST + {portal?.gstComponentPct ?? '—'}% SGST applied on Energy + Idle
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded bg-[#080A0E] border border-[#232A38] px-3 py-2">
            <Scale className="h-3.5 w-3.5 text-sky-400 shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <div className="font-medium text-[#F3F5F8]">Boundary Settlement</div>
              <div className="text-[11px] text-[#8B95A7] tabular-mono">
                Proportional Wh split · Largest remainder · HALF_UP
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Billing Cycle Invoice Table */}
      <section className="machined-surface rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#232A38] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
            <h2 className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8]">
              Billing Cycle Invoices &amp; Statements
            </h2>
          </div>
          <span className="tabular-mono text-[11px] text-[#8B95A7]">
            {invoices.length} cycle {invoices.length === 1 ? 'statement' : 'statements'}
          </span>
        </div>

        <div className="min-w-0 overflow-x-auto">
          <table className="record-table w-full border-collapse text-left min-w-[1040px]">
            <thead>
              <tr className="border-b border-[#232A38] bg-[#0B0D11]/60 text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
                <th className="py-2.5 px-3.5">Statement reference</th>
                {role === 'CPO_ADMIN' && <th className="py-2.5 px-3">Fleet Account</th>}
                <th className="py-2.5 px-3">Billing Period</th>
                <th className="py-2.5 px-3 text-right">Energy Subtotal</th>
                <th className="py-2.5 px-3 text-right">Idle Fees</th>
                <th className="py-2.5 px-3 text-right">CGST ({portal?.gstComponentPct ?? '—'}%)</th>
                <th className="py-2.5 px-3 text-right">SGST ({portal?.gstComponentPct ?? '—'}%)</th>
                <th className="py-2.5 px-3 text-right">Grand Total</th>

                <th className="py-2.5 px-3.5 text-right">Statements</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232A38] text-xs">
              {(isTransitioning || dashboardData.billing === 'loading') ? (
                [0, 1, 2].map((i) => (
                  <tr key={i}>
                    <td colSpan={role === 'CPO_ADMIN' ? 9 : 8} className="px-3.5 py-3">
                      <SkeletonBlock className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : invoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={role === 'CPO_ADMIN' ? 9 : 8}
                    className="py-12 text-center text-xs text-[#8B95A7]"
                  >
                    {dashboardData.billing === 'error' ? 'Billing statements unavailable.' : 'No finalized billing cycle statements found for this scope.'}
                  </td>
                </tr>
              ) : (
                invoices.map((row) => {


                  return (
                    <tr
                      key={`${row.fleetId}-${row.cycle}`}
                      className="hover:bg-[#191F2B]/70 transition-colors"
                    >
                      <RecordCell label="Statement" primary className="py-2.5 px-3.5 tabular-mono font-semibold text-[#F3F5F8] whitespace-nowrap">
                        {row.invoiceNumber}
                      </RecordCell>
                      {role === 'CPO_ADMIN' && (
                        <RecordCell label="Fleet" className="py-2.5 px-3 text-[#F3F5F8] whitespace-nowrap">
                          {row.fleetName}
                        </RecordCell>
                      )}
                      <RecordCell label="Billing period" className="py-2.5 px-3 whitespace-nowrap">
                        <div className="tabular-mono text-[#F3F5F8]">
                          {formatCycleLabel(row.cycle)}{' '}
                          <span className="text-[#5E687A]">({row.cycle})</span>
                        </div>
                        <div className="tabular-mono text-[11px] text-[#8B95A7]">
                          {row.sessionCount} sessions · {formatKwh(row.energyKwh, 1)}
                        </div>
                      </RecordCell>
                      <RecordCell label="Energy subtotal" className="py-2.5 px-3 text-right tabular-mono text-[#F3F5F8] whitespace-nowrap">
                        {formatInr(row.energySubtotalInr)}
                      </RecordCell>
                      <RecordCell label="Idle fees" className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {formatInr(row.idleInr)}
                      </RecordCell>
                      <RecordCell label="CGST" className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {formatInr(row.cgstInr)}
                      </RecordCell>
                      <RecordCell label="SGST" className="py-2.5 px-3 text-right tabular-mono text-[#8B95A7] whitespace-nowrap">
                        {formatInr(row.sgstInr)}
                      </RecordCell>
                      <RecordCell label="Grand total" className="py-2.5 px-3 text-right tabular-mono font-semibold text-[#F3F5F8] whitespace-nowrap">
                        {formatInr(row.totalInr)}
                      </RecordCell>

                      <RecordCell label="Exports" className="py-2.5 px-3.5 text-right whitespace-nowrap">
                        <div className="flex flex-wrap xl:justify-end items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={downloadingKey === `${row.fleetId}-${row.cycle}-pdf`}
                            onClick={() => void handleExport(row, 'pdf')}
                          >
                            <Download className="h-3.5 w-3.5 text-[#8B95A7]" strokeWidth={1.5} />
                            <span>Download PDF</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={downloadingKey === `${row.fleetId}-${row.cycle}-csv`}
                            onClick={() => void handleExport(row, 'csv')}
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5 text-[#8B95A7]" strokeWidth={1.5} />
                            <span>Export CSV</span>
                          </Button>
                        </div>
                      </RecordCell>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
