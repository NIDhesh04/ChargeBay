import type { Decimal, TariffSlab, UTC } from '../api/contracts';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const number1Formatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const number2Formatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const number3Formatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});

export function parseDecimal(value: Decimal | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toFixedDecimal(value: number, scale: 2 | 3): Decimal {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const factor = Math.pow(10, scale);
  // HALF_UP rounding for nonnegative values
  const rounded = Math.floor(safe * factor + 0.5 + 1e-12) / factor;
  return rounded.toFixed(scale);
}

export function formatInr(value: Decimal | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `₹${inrFormatter.format(parseDecimal(value))}`;
}

export function formatInrPlain(value: Decimal | null | undefined): string {
  if (value === null || value === undefined) return '0.00';
  return inrFormatter.format(parseDecimal(value));
}

export function formatKw(value: Decimal | null | undefined, digits: 1 | 2 | 3 = 1): string {
  if (value === null || value === undefined) return '—';
  const n = parseDecimal(value);
  if (digits === 3) return `${number3Formatter.format(n)} kW`;
  if (digits === 2) return `${number2Formatter.format(n)} kW`;
  return `${number1Formatter.format(n)} kW`;
}

export function formatKwh(value: Decimal | null | undefined, digits: 1 | 2 | 3 = 2): string {
  if (value === null || value === undefined) return '—';
  const n = parseDecimal(value);
  if (digits === 3) return `${number3Formatter.format(n)} kWh`;
  if (digits === 1) return `${number1Formatter.format(n)} kWh`;
  return `${number2Formatter.format(n)} kWh`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function getIstParts(dateInput: Date | UTC): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  ms: number;
} {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  // Asia/Kolkata is fixed UTC+05:30 (19800000 ms), no DST
  const istMs = date.getTime() + 19_800_000;
  const d = new Date(istMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    ms: d.getUTCMilliseconds(),
  };
}

export function formatIstTime(dateInput: Date | UTC, withMillis = false): string {
  const { hour, minute, second, ms } = getIstParts(dateInput);
  const base = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  if (withMillis) {
    return `${base}.${String(ms).padStart(3, '0')}`;
  }
  return base;
}

export function formatIstShortTime(dateInput: Date | UTC): string {
  const { hour, minute } = getIstParts(dateInput);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatIstDateTime(dateInput: Date | UTC): string {
  const { day, month, hour, minute } = getIstParts(dateInput);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(day).padStart(2, '0')} ${months[month - 1]} · ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} IST`;
}

export function formatRelativeAge(utc: UTC, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(utc).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  const rem = diffSec % 60;
  if (mins < 60) return `${mins}m ${rem}s ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

export interface TodInfo {
  slab: TariffSlab;
  label: string;
  shortLabel: string;
  rateInr: Decimal;
  window: string;
}

export function getTodForIstHour(hour: number): TodInfo {
  if (hour >= 18 && hour < 22) {
    return {
      slab: 'PEAK',
      label: 'PEAK',
      shortLabel: 'PEAK',
      rateInr: '16.00',
      window: '18:00–22:00 IST',
    };
  }
  if (hour >= 6 && hour < 18) {
    return {
      slab: 'STANDARD',
      label: 'STD',
      shortLabel: 'STD',
      rateInr: '13.50',
      window: '06:00–18:00 IST',
    };
  }
  return {
    slab: 'OFF_PEAK',
    label: 'OFF-PEAK',
    shortLabel: 'OFF-PEAK',
    rateInr: '11.00',
    window: '22:00–06:00 IST',
  };
}

export function minutes(time:string) {
  const [h,m]=time.split(':').map(Number);
  return 60*h+m;
}
export function getTodForDate(dateInput:Date|UTC=new Date(), rates?:import('../api/contracts').Rate[]):TodInfo {
  const {hour,minute}=getIstParts(dateInput);
  if(import.meta.env.VITE_USE_MOCK==='true') return getTodForIstHour(hour);
  const t=hour*60+minute;
  const rule=rates?.find(r=>r.start<r.end ? t>=minutes(r.start)&&t<minutes(r.end)
    : t>=minutes(r.start)||t<minutes(r.end));
  if(!rule) return {slab:'STANDARD',label:'Unavailable',shortLabel:'—',window:'—',rateInr:'—'};
  const label=rule.slab.replace('_','-');
  return {slab:rule.slab,label,shortLabel:label,rateInr:rule.rateInr,window:rule.start+'–'+rule.end+' IST'};
}

export function formatCycleLabel(cycle: string): string {
  const [y, m] = cycle.split('-');
  const idx = Number(m) - 1;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (idx >= 0 && idx < 12) {
    return `${months[idx]} ${y}`;
  }
  return cycle;
}
