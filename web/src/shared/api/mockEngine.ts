import type {
  AlertSeverity,
  AlertType,
  Charger,
  ChargerStatus,
  ChargersQuery,
  ChargersResponse,
  CommandResponse,
  Cycle,
  Decimal,
  DepotEvent,
  FleetInvoice,
  GridPause,
  InvoicesResponse,
  Load,
  LogsQuery,
  LogsResponse,
  MatrixResponse,
  MatrixRow,
  MeterReading,
  MeterUpdate,
  OcppDirection,
  OcppFrame,
  OpsAlert,
  PageQuery,
  Receipt,
  RemoteStartRequest,
  RemoteStopRequest,
  ResetRequest,
  Role,
  ScenarioResponse,
  Session,
  SessionDetail,
  SessionsQuery,
  SessionsResponse,
  SimulatorScenario,
  Site,
  SitesResponse,
  TariffLine,
  TariffSlab,
  UnlockRequest,
  UTC,
  UUID,
  Vehicle,
} from './contracts';
import {
  generateInvoiceCsvBytes,
  generateInvoicePdfBytes,
  type CsvReceiptRow,
} from '../lib/downloads';
import { getTodForDate, parseDecimal, toFixedDecimal } from '../lib/formatters';

export const GURUGRAM_SITE_ID: UUID = '10000000-0000-4000-8000-000000000001';
export const MANESAR_SITE_ID: UUID = '10000000-0000-4000-8000-000000000020';

export const FLEET_BLUSMART_ID: UUID = '10000000-0000-4000-8000-000000000004';
export const FLEET_ZYPP_ID: UUID = '20000000-0000-4000-8000-000000000004';
export const FLEET_DELHIVERY_ID: UUID = '30000000-0000-4000-8000-000000000004';

export const FLEET_DIRECTORY: Record<UUID, { name: string; gstin: string; shortCode: string }> = {
  [FLEET_BLUSMART_ID]: {
    name: 'BluSmart Commercial Fleet',
    gstin: '06AABCB4192M1Z8',
    shortCode: 'BSF',
  },
  [FLEET_ZYPP_ID]: {
    name: 'Zypp Freight NCR',
    gstin: '07AADCZ7820K1Z2',
    shortCode: 'ZYP',
  },
  [FLEET_DELHIVERY_ID]: {
    name: 'Delhivery EV Logistics',
    gstin: '06AAECD3310P1Z5',
    shortCode: 'DLV',
  },
};

export const SITE_SANCTIONED_KW: Record<UUID, Decimal> = {
  [GURUGRAM_SITE_ID]: '200.000',
  [MANESAR_SITE_ID]: '300.000',
};

export interface AuthContext {
  role: Role;
  fleetId: UUID | null;
  userId: UUID;
  displayName: string;
}

export interface InvoiceBreakdown {
  invoiceNumber: string;
  fleetId: UUID;
  fleetName: string;
  cycle: Cycle;
  sessionCount: number;
  energyKwh: Decimal;
  energySubtotalInr: Decimal;
  idleInr: Decimal;
  cgstInr: Decimal;
  sgstInr: Decimal;
  totalInr: Decimal;
  status: 'CURRENT CYCLE' | 'ISSUED' | 'PAID';
}

type StreamSubscriber = {
  auth: AuthContext;
  listener: (event: DepotEvent) => void;
};

let seqCounter = 1000;
function nextUuid(prefix = '90000000'): UUID {
  seqCounter += 1;
  return `${prefix}-0000-4000-8000-${String(seqCounter).padStart(12, '0')}`;
}

function nowUtc(): UTC {
  return new Date().toISOString();
}

function minutesAgoUtc(mins: number): UTC {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function buildReceipt(params: {
  invoiceId: UUID;
  issuedAt: UTC;
  energyKwh: number;
  idleMinutes: number;
  slabWeights?: Partial<Record<TariffSlab, number>>;
}): Receipt {
  const { invoiceId, issuedAt, energyKwh, idleMinutes, slabWeights } = params;
  const rates: Record<TariffSlab, number> = {
    OFF_PEAK: 11.0,
    STANDARD: 13.5,
    PEAK: 16.0,
  };
  const order: TariffSlab[] = ['OFF_PEAK', 'STANDARD', 'PEAK'];

  const weights = slabWeights ?? { [getTodForDate(issuedAt).slab]: 1 };
  const totalWeight = order.reduce((acc, s) => acc + (weights[s] ?? 0), 0) || 1;

  const lines: TariffLine[] = [];
  let energyInrSum = 0;

  for (const slab of order) {
    const w = weights[slab] ?? 0;
    if (w <= 0) continue;
    const slabKwh = Number(((energyKwh * w) / totalWeight).toFixed(3));
    if (slabKwh <= 0) continue;
    const amount = Number((slabKwh * rates[slab]).toFixed(2));
    energyInrSum += amount;
    lines.push({
      slab,
      rateInr: toFixedDecimal(rates[slab], 2),
      energyKwh: toFixedDecimal(slabKwh, 3),
      amountInr: toFixedDecimal(amount, 2),
    });
  }

  const idleInrNum = Number((idleMinutes * 2.0).toFixed(2));
  const taxable = energyInrSum + idleInrNum;
  const cgstNum = Number((taxable * 0.09).toFixed(2));
  const sgstNum = Number((taxable * 0.09).toFixed(2));
  const totalNum = Number((energyInrSum + idleInrNum + cgstNum + sgstNum).toFixed(2));

  const issuedDate = new Date(issuedAt);
  const ist = new Date(issuedDate.getTime() + 19_800_000);
  const cycle: Cycle = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;

  return {
    invoiceId,
    cycle,
    issuedAt,
    lines,
    energyInr: toFixedDecimal(energyInrSum, 2),
    idleMinutes,
    idleInr: toFixedDecimal(idleInrNum, 2),
    cgstInr: toFixedDecimal(cgstNum, 2),
    sgstInr: toFixedDecimal(sgstNum, 2),
    totalInr: toFixedDecimal(totalNum, 2),
  };
}

function generateRealisticReadings(params: {
  startedAt: UTC;
  endedAt: UTC | null;
  startSoc: number;
  endSoc: number;
  peakKw: number;
  baseWh: number;
  totalKwh: number;
  points: number;
  isComplete: boolean;
}): MeterReading[] {
  const { startedAt, endedAt, startSoc, endSoc, peakKw, baseWh, totalKwh, points, isComplete } =
    params;
  const startMs = new Date(startedAt).getTime();
  const endMs = endedAt ? new Date(endedAt).getTime() : Date.now();
  const span = Math.max(60_000, endMs - startMs);

  const readings: MeterReading[] = [];
  for (let i = 0; i < points; i++) {
    const ratio = points === 1 ? 1 : i / (points - 1);
    const ts = new Date(startMs + Math.floor(span * ratio)).toISOString();
    const soc = Math.min(100, Math.round(startSoc + (endSoc - startSoc) * ratio));
    const wh = Math.round(baseWh + totalKwh * 1000 * ratio);
    // Realistic CC-CV charging curve: ramps up fast, holds near peak, tapers after 78% SoC
    let kw = peakKw;
    if (i === 0) {
      kw = peakKw * 0.72;
    } else if (soc >= 80) {
      const taper = Math.max(0.32, 1 - (soc - 78) * 0.028);
      kw = peakKw * taper;
    } else {
      const ripple = Math.sin(i * 1.3) * 0.035;
      kw = peakKw * (0.95 + ripple);
    }

    const kind: MeterReading['kind'] =
      i === 0 ? 'START' : isComplete && i === points - 1 ? 'STOP' : 'SAMPLE';

    readings.push({
      recordedAt: ts,
      kind,
      meterWh: wh,
      powerKw: kind === 'STOP' ? null : toFixedDecimal(kw, 3),
      socPct: soc,
    });
  }
  return readings;
}

class ChargeBayMockEngine {
  private sites: Site[] = [];
  private chargers: Charger[] = [];
  private vehicles: Vehicle[] = [];
  private sessions: Map<UUID, SessionDetail> = new Map();
  private logs: OcppFrame[] = [];
  private alerts: OpsAlert[] = [];
  private loads: Map<UUID, Load> = new Map();
  private throttleLimitsKw: Map<UUID, Decimal> = new Map();
  private peakLoadInjectedSites: Set<UUID> = new Set();
  private subscribers: Set<StreamSubscriber> = new Set();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private cycleLedger: Array<{
    fleetId: UUID;
    registration: string;
    sessionId: UUID;
    receipt: Receipt;
  }> = [];

  constructor() {
    if (import.meta.env.VITE_USE_MOCK === 'true') this.initialize();
  }

  public initialize(): void {
    if (this.sites.length === 0) this.seedInitialState();
    this.startLoop();
  }

  private seedInitialState(): void {
    this.sites = [
      { siteId: GURUGRAM_SITE_ID, name: 'Gurugram Depot 1', city: 'Gurugram' },
      { siteId: MANESAR_SITE_ID, name: 'Manesar Logistics Hub', city: 'Manesar' },
    ];

    this.vehicles = [
      // BluSmart Commercial Fleet (FLEET_MANAGER assigned fleet)
      {
        vehicleId: '10000000-0000-4000-8000-000000000003',
        registration: 'HR-55-EV-1042',
        fleetId: FLEET_BLUSMART_ID,
        driverId: '00000000-0000-4000-8000-000000000005',
        driverName: 'Asha Singh',
      },
      {
        vehicleId: '10000000-0000-4000-8000-000000000103',
        registration: 'DL-1L-EV-8821',
        fleetId: FLEET_BLUSMART_ID,
        driverId: '10000000-0000-4000-8000-000000000105',
        driverName: 'Rajesh Kumar',
      },
      {
        vehicleId: '10000000-0000-4000-8000-000000000203',
        registration: 'UP-16-EV-9034',
        fleetId: FLEET_BLUSMART_ID,
        driverId: '10000000-0000-4000-8000-000000000205',
        driverName: 'Manoj Sharma',
      },
      {
        vehicleId: '10000000-0000-4000-8000-000000000303',
        registration: 'HR-55-EV-3108',
        fleetId: FLEET_BLUSMART_ID,
        driverId: '10000000-0000-4000-8000-000000000305',
        driverName: 'Deepak Verma',
      },
      {
        vehicleId: '10000000-0000-4000-8000-000000000403',
        registration: 'DL-1L-EV-4190',
        fleetId: FLEET_BLUSMART_ID,
        driverId: '10000000-0000-4000-8000-000000000405',
        driverName: 'Sunita Devi',
      },
      // Zypp Freight NCR
      {
        vehicleId: '20000000-0000-4000-8000-000000000003',
        registration: 'HR-26-EV-4419',
        fleetId: FLEET_ZYPP_ID,
        driverId: '20000000-0000-4000-8000-000000000005',
        driverName: 'Vikram Yadav',
      },
      {
        vehicleId: '20000000-0000-4000-8000-000000000103',
        registration: 'HR-55-EV-6291',
        fleetId: FLEET_ZYPP_ID,
        driverId: '20000000-0000-4000-8000-000000000105',
        driverName: 'Anil Chauhan',
      },
      {
        vehicleId: '20000000-0000-4000-8000-000000000203',
        registration: 'UP-16-EV-2285',
        fleetId: FLEET_ZYPP_ID,
        driverId: '20000000-0000-4000-8000-000000000205',
        driverName: 'Sandeep Rawat',
      },
      // Delhivery EV Logistics
      {
        vehicleId: '30000000-0000-4000-8000-000000000003',
        registration: 'HR-26-EV-7720',
        fleetId: FLEET_DELHIVERY_ID,
        driverId: '30000000-0000-4000-8000-000000000005',
        driverName: 'Sanjay Gill',
      },
      {
        vehicleId: '30000000-0000-4000-8000-000000000103',
        registration: 'DL-1L-EV-5504',
        fleetId: FLEET_DELHIVERY_ID,
        driverId: '30000000-0000-4000-8000-000000000105',
        driverName: 'Rohit Negi',
      },
    ];

    const tNow = nowUtc();

    // Gurugram Depot 1: 2x 60 kW DC CCS2 + 3x 22 kW AC Type2
    // Manesar Logistics Hub: 1x 120 kW DC + 2x 60 kW DC + 3x 22 kW AC
    this.chargers = [
      {
        chargerId: '10000000-0000-4000-8000-000000000002',
        siteId: GURUGRAM_SITE_ID,
        chargePointId: 'GGM-DC-01',
        chargerType: 'DC',
        maxKw: '60.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.8,
        updatedAt: tNow,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000012',
        siteId: GURUGRAM_SITE_ID,
        chargePointId: 'GGM-DC-02',
        chargerType: 'DC',
        maxKw: '60.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.5,
        updatedAt: tNow,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000011',
        siteId: GURUGRAM_SITE_ID,
        chargePointId: 'GGM-AC-01',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.4,
        updatedAt: tNow,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000013',
        siteId: GURUGRAM_SITE_ID,
        chargePointId: 'GGM-AC-02',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'AVAILABLE',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'AVAILABLE' }],
        errorCode: null,
        uptimePct: 99.9,
        updatedAt: tNow,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000014',
        siteId: GURUGRAM_SITE_ID,
        chargePointId: 'GGM-AC-03',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 98.9,
        updatedAt: tNow,
      },
      // Manesar Logistics Hub
      {
        chargerId: '20000000-0000-4000-8000-000000000002',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-DC-01',
        chargerType: 'DC',
        maxKw: '120.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.7,
        updatedAt: tNow,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000012',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-DC-02',
        chargerType: 'DC',
        maxKw: '60.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.2,
        updatedAt: tNow,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000022',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-DC-03',
        chargerType: 'DC',
        maxKw: '60.000',
        status: 'AVAILABLE',
        connectors: [{ connectorNo: 1, connectorType: 'CCS2', status: 'AVAILABLE' }],
        errorCode: null,
        uptimePct: 100.0,
        updatedAt: tNow,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000031',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-AC-01',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.6,
        updatedAt: tNow,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000032',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-AC-02',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'CHARGING',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'CHARGING' }],
        errorCode: null,
        uptimePct: 99.1,
        updatedAt: tNow,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000033',
        siteId: MANESAR_SITE_ID,
        chargePointId: 'MNS-AC-03',
        chargerType: 'AC',
        maxKw: '22.000',
        status: 'AVAILABLE',
        connectors: [{ connectorNo: 1, connectorType: 'TYPE2', status: 'AVAILABLE' }],
        errorCode: null,
        uptimePct: 99.9,
        updatedAt: tNow,
      },
    ];

    const findVehicle = (reg: string) => this.vehicles.find((v) => v.registration === reg)!;

    // Seed active sessions
    const activeSpecs: Array<{
      id: UUID;
      siteId: UUID;
      siteName: string;
      chargerId: UUID;
      reg: string;
      minsAgo: number;
      startSoc: number;
      currSoc: number;
      kw: number;
      kwh: number;
      baseWh: number;
    }> = [
      {
        id: '10000000-0000-4000-8000-000000000006',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000002',
        reg: 'HR-55-EV-1042',
        minsAgo: 34,
        startSoc: 28,
        currSoc: 63,
        kw: 55.4,
        kwh: 31.24,
        baseWh: 184200,
      },
      {
        id: '10000000-0000-4000-8000-000000000016',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000012',
        reg: 'DL-1L-EV-8821',
        minsAgo: 21,
        startSoc: 19,
        currSoc: 44,
        kw: 58.1,
        kwh: 20.12,
        baseWh: 92400,
      },
      {
        id: '10000000-0000-4000-8000-000000000026',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000011',
        reg: 'HR-26-EV-4419',
        minsAgo: 52,
        startSoc: 42,
        currSoc: 74,
        kw: 19.6,
        kwh: 16.85,
        baseWh: 41200,
      },
      {
        id: '10000000-0000-4000-8000-000000000036',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000014',
        reg: 'UP-16-EV-9034',
        minsAgo: 46,
        startSoc: 38,
        currSoc: 68,
        kw: 18.8,
        kwh: 14.32,
        baseWh: 65100,
      },
      {
        id: '20000000-0000-4000-8000-000000000006',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000002',
        reg: 'HR-55-EV-3108',
        minsAgo: 26,
        startSoc: 22,
        currSoc: 57,
        kw: 109.2,
        kwh: 46.84,
        baseWh: 310500,
      },
      {
        id: '20000000-0000-4000-8000-000000000016',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000012',
        reg: 'HR-26-EV-7720',
        minsAgo: 38,
        startSoc: 31,
        currSoc: 72,
        kw: 54.6,
        kwh: 34.4,
        baseWh: 142000,
      },
      {
        id: '20000000-0000-4000-8000-000000000026',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000031',
        reg: 'DL-1L-EV-5504',
        minsAgo: 64,
        startSoc: 44,
        currSoc: 82,
        kw: 19.4,
        kwh: 20.6,
        baseWh: 78500,
      },
      {
        id: '20000000-0000-4000-8000-000000000036',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000032',
        reg: 'HR-55-EV-6291',
        minsAgo: 41,
        startSoc: 29,
        currSoc: 54,
        kw: 20.1,
        kwh: 13.7,
        baseWh: 52300,
      },
    ];

    const currentRate = parseDecimal(getTodForDate(tNow).rateInr);

    for (const spec of activeSpecs) {
      const startedAt = minutesAgoUtc(spec.minsAgo);
      const durationSeconds = spec.minsAgo * 60;
      const energyInr = spec.kwh * currentRate;
      const totalRunning = energyInr * 1.18;
      const readings = generateRealisticReadings({
        startedAt,
        endedAt: null,
        startSoc: spec.startSoc,
        endSoc: spec.currSoc,
        peakKw: spec.kw,
        baseWh: spec.baseWh,
        totalKwh: spec.kwh,
        points: 12,
        isComplete: false,
      });

      this.sessions.set(spec.id, {
        sessionId: spec.id,
        siteId: spec.siteId,
        siteName: spec.siteName,
        chargerId: spec.chargerId,
        connectorNo: 1,
        vehicle: findVehicle(spec.reg),
        status: 'ACTIVE',
        startedAt,
        endedAt: null,
        durationSeconds,
        startSocPct: spec.startSoc,
        socPct: spec.currSoc,
        powerKw: toFixedDecimal(spec.kw, 3),
        energyKwh: toFixedDecimal(spec.kwh, 3),
        averageKw: toFixedDecimal(spec.kwh / (durationSeconds / 3600), 3),
        runningCostInr: toFixedDecimal(totalRunning, 2),
        updatedAt: tNow,
        meterReadings: readings,
        receipt: null,
      });
    }

    // Seed realistic historical completed sessions spanning ToD boundaries for rich dual-axis curves
    const historySpecs: Array<{
      id: UUID;
      siteId: UUID;
      siteName: string;
      chargerId: UUID;
      reg: string;
      startedIso: UTC;
      endedIso: UTC;
      startSoc: number;
      endSoc: number;
      peakKw: number;
      kwh: number;
      idleMinutes: number;
      slabWeights: Partial<Record<TariffSlab, number>>;
      status?: 'COMPLETED' | 'RECONCILED';
    }> = [
      {
        id: '10000000-0000-4000-8000-000000001001',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000002',
        reg: 'DL-1L-EV-4190',
        // 05:15 -> 06:30 IST (spans OFF_PEAK -> STANDARD)
        startedIso: '2026-12-04T23:45:00Z',
        endedIso: '2026-12-05T01:00:00Z',
        startSoc: 18,
        endSoc: 92,
        peakKw: 58.6,
        kwh: 56.42,
        idleMinutes: 0,
        slabWeights: { OFF_PEAK: 0.6, STANDARD: 0.4 },
      },
      {
        id: '10000000-0000-4000-8000-000000001002',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000012',
        reg: 'HR-55-EV-1042',
        // 17:20 -> 18:45 IST (spans STANDARD -> PEAK)
        startedIso: '2026-12-04T11:50:00Z',
        endedIso: '2026-12-04T13:15:00Z',
        startSoc: 24,
        endSoc: 88,
        peakKw: 57.2,
        kwh: 48.9,
        idleMinutes: 8,
        slabWeights: { STANDARD: 0.55, PEAK: 0.45 },
      },
      {
        id: '10000000-0000-4000-8000-000000001003',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000013',
        reg: 'UP-16-EV-2285',
        // 19:00 -> 21:20 IST (PEAK)
        startedIso: '2026-12-04T13:30:00Z',
        endedIso: '2026-12-04T15:50:00Z',
        startSoc: 32,
        endSoc: 96,
        peakKw: 21.1,
        kwh: 44.18,
        idleMinutes: 12,
        slabWeights: { PEAK: 1 },
      },
      {
        id: '10000000-0000-4000-8000-000000001004',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000002',
        reg: 'HR-26-EV-7720',
        // 21:15 -> 22:30 IST (spans PEAK -> OFF_PEAK)
        startedIso: '2026-12-04T15:45:00Z',
        endedIso: '2026-12-04T17:00:00Z',
        startSoc: 16,
        endSoc: 89,
        peakKw: 112.4,
        kwh: 94.65,
        idleMinutes: 0,
        slabWeights: { PEAK: 0.62, OFF_PEAK: 0.38 },
      },
      {
        id: '10000000-0000-4000-8000-000000001005',
        siteId: MANESAR_SITE_ID,
        siteName: 'Manesar Logistics Hub',
        chargerId: '20000000-0000-4000-8000-000000000022',
        reg: 'HR-55-EV-3108',
        startedIso: '2026-12-04T03:10:00Z',
        endedIso: '2026-12-04T04:12:00Z',
        startSoc: 26,
        endSoc: 84,
        peakKw: 56.8,
        kwh: 46.2,
        idleMinutes: 0,
        slabWeights: { STANDARD: 1 },
        status: 'RECONCILED',
      },
      {
        id: '10000000-0000-4000-8000-000000001006',
        siteId: GURUGRAM_SITE_ID,
        siteName: 'Gurugram Depot 1',
        chargerId: '10000000-0000-4000-8000-000000000011',
        reg: 'HR-26-EV-4419',
        startedIso: '2026-12-03T18:10:00Z',
        endedIso: '2026-12-03T20:40:00Z',
        startSoc: 21,
        endSoc: 91,
        peakKw: 20.4,
        kwh: 47.8,
        idleMinutes: 4,
        slabWeights: { OFF_PEAK: 1 },
      },
    ];

    for (const h of historySpecs) {
      const durationSeconds = Math.round(
        (new Date(h.endedIso).getTime() - new Date(h.startedIso).getTime()) / 1000,
      );
      const receipt = buildReceipt({
        invoiceId: nextUuid('70000000'),
        issuedAt: h.endedIso,
        energyKwh: h.kwh,
        idleMinutes: h.idleMinutes,
        slabWeights: h.slabWeights,
      });
      const readings = generateRealisticReadings({
        startedAt: h.startedIso,
        endedAt: h.endedIso,
        startSoc: h.startSoc,
        endSoc: h.endSoc,
        peakKw: h.peakKw,
        baseWh: 48000,
        totalKwh: h.kwh,
        points: 16,
        isComplete: true,
      });
      const vehicle = findVehicle(h.reg);

      this.sessions.set(h.id, {
        sessionId: h.id,
        siteId: h.siteId,
        siteName: h.siteName,
        chargerId: h.chargerId,
        connectorNo: 1,
        vehicle,
        status: h.status ?? 'COMPLETED',
        startedAt: h.startedIso,
        endedAt: h.endedIso,
        durationSeconds,
        startSocPct: h.startSoc,
        socPct: h.endSoc,
        powerKw: null,
        energyKwh: toFixedDecimal(h.kwh, 3),
        averageKw: toFixedDecimal(h.kwh / (durationSeconds / 3600), 3),
        runningCostInr: receipt.totalInr,
        updatedAt: h.endedIso,
        meterReadings: readings,
        receipt,
      });

      this.cycleLedger.push({
        fleetId: vehicle.fleetId,
        registration: vehicle.registration,
        sessionId: h.id,
        receipt,
      });
    }

    // Seed prior monthly billing cycles (2026-11 and 2026-10) for rich Indian commercial billing table
    const priorCycles: Array<{
      fleetId: UUID;
      reg: string;
      issuedAt: UTC;
      kwh: number;
      idleMinutes: number;
      slabWeights: Partial<Record<TariffSlab, number>>;
      repeats: number;
    }> = [
      {
        fleetId: FLEET_BLUSMART_ID,
        reg: 'HR-55-EV-1042',
        issuedAt: '2026-11-28T06:20:00Z',
        kwh: 612.45,
        idleMinutes: 34,
        slabWeights: { OFF_PEAK: 0.42, STANDARD: 0.41, PEAK: 0.17 },
        repeats: 12,
      },
      {
        fleetId: FLEET_BLUSMART_ID,
        reg: 'DL-1L-EV-8821',
        issuedAt: '2026-10-29T07:10:00Z',
        kwh: 548.9,
        idleMinutes: 18,
        slabWeights: { OFF_PEAK: 0.48, STANDARD: 0.37, PEAK: 0.15 },
        repeats: 10,
      },
      {
        fleetId: FLEET_ZYPP_ID,
        reg: 'HR-26-EV-4419',
        issuedAt: '2026-11-27T14:40:00Z',
        kwh: 384.2,
        idleMinutes: 22,
        slabWeights: { OFF_PEAK: 0.35, STANDARD: 0.45, PEAK: 0.2 },
        repeats: 9,
      },
      {
        fleetId: FLEET_ZYPP_ID,
        reg: 'HR-55-EV-6291',
        issuedAt: '2026-10-26T15:10:00Z',
        kwh: 312.6,
        idleMinutes: 10,
        slabWeights: { OFF_PEAK: 0.4, STANDARD: 0.45, PEAK: 0.15 },
        repeats: 8,
      },
      {
        fleetId: FLEET_DELHIVERY_ID,
        reg: 'HR-26-EV-7720',
        issuedAt: '2026-11-29T16:15:00Z',
        kwh: 790.8,
        idleMinutes: 41,
        slabWeights: { OFF_PEAK: 0.32, STANDARD: 0.44, PEAK: 0.24 },
        repeats: 14,
      },
      {
        fleetId: FLEET_DELHIVERY_ID,
        reg: 'DL-1L-EV-5504',
        issuedAt: '2026-10-28T11:30:00Z',
        kwh: 672.1,
        idleMinutes: 15,
        slabWeights: { OFF_PEAK: 0.38, STANDARD: 0.46, PEAK: 0.16 },
        repeats: 11,
      },
    ];

    for (const item of priorCycles) {
      const perSessionKwh = item.kwh / item.repeats;
      const perSessionIdle = Math.floor(item.idleMinutes / item.repeats);
      for (let i = 0; i < item.repeats; i++) {
        const ts = new Date(new Date(item.issuedAt).getTime() - i * 86_400_000).toISOString();
        const receipt = buildReceipt({
          invoiceId: nextUuid('71000000'),
          issuedAt: ts,
          energyKwh: perSessionKwh,
          idleMinutes: i === 0 ? item.idleMinutes - perSessionIdle * (item.repeats - 1) : perSessionIdle,
          slabWeights: item.slabWeights,
        });
        this.cycleLedger.push({
          fleetId: item.fleetId,
          registration: item.reg,
          sessionId: nextUuid('81000000'),
          receipt,
        });
      }
    }

    // Seed initial OCPP wire frames so the inspector opens populated
    const seedFrames: Array<{
      chargerId: UUID;
      chargePointId: string;
      direction: OcppDirection;
      action: string;
      frame: OcppFrame['frame'];
      errorCode?: string | null;
      latencyMs: number | null;
      minsAgo: number;
    }> = [
      {
        chargerId: '10000000-0000-4000-8000-000000000002',
        chargePointId: 'GGM-DC-01',
        direction: 'INBOUND',
        action: 'BootNotification',
        frame: [
          2,
          'bn-9012',
          'BootNotification',
          {
            chargePointVendor: 'Exicom Power',
            chargePointModel: 'Harmony-60kW-CCS2',
            firmwareVersion: 'v4.2.11-IN',
            iccid: '8991101200004419821',
          },
        ],
        latencyMs: 22,
        minsAgo: 38,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000002',
        chargePointId: 'GGM-DC-01',
        direction: 'OUTBOUND',
        action: 'BootNotification',
        frame: [3, 'bn-9012', { status: 'Accepted', currentTime: minutesAgoUtc(38), interval: 30 }],
        latencyMs: 14,
        minsAgo: 38,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000002',
        chargePointId: 'GGM-DC-01',
        direction: 'INBOUND',
        action: 'StartTransaction',
        frame: [
          2,
          'st-4102',
          'StartTransaction',
          {
            connectorId: 1,
            idTag: 'RFID-BSF-1042',
            meterStart: 184200,
            timestamp: minutesAgoUtc(34),
          },
        ],
        latencyMs: 31,
        minsAgo: 34,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000012',
        chargePointId: 'GGM-DC-02',
        direction: 'INBOUND',
        action: 'StartTransaction',
        frame: [
          2,
          'st-4108',
          'StartTransaction',
          {
            connectorId: 1,
            idTag: 'RFID-BSF-8821',
            meterStart: 92400,
            timestamp: minutesAgoUtc(21),
          },
        ],
        latencyMs: 27,
        minsAgo: 21,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000011',
        chargePointId: 'GGM-AC-01',
        direction: 'INBOUND',
        action: 'StatusNotification',
        frame: [
          2,
          'sn-3310',
          'StatusNotification',
          { connectorId: 1, errorCode: 'NoError', status: 'Charging', timestamp: minutesAgoUtc(12) },
        ],
        latencyMs: 19,
        minsAgo: 12,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000013',
        chargePointId: 'GGM-AC-02',
        direction: 'INBOUND',
        action: 'Heartbeat',
        frame: [2, 'hb-8821', 'Heartbeat', {}],
        latencyMs: 11,
        minsAgo: 2,
      },
      {
        chargerId: '10000000-0000-4000-8000-000000000002',
        chargePointId: 'GGM-DC-01',
        direction: 'INBOUND',
        action: 'MeterValues',
        frame: [
          2,
          'mv-5190',
          'MeterValues',
          {
            connectorId: 1,
            transactionId: 10042,
            meterValue: [
              {
                timestamp: minutesAgoUtc(1),
                sampledValue: [
                  { value: '215440', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
                  { value: '55400', measurand: 'Power.Active.Import', unit: 'W' },
                  { value: '63', measurand: 'SoC', unit: 'Percent' },
                ],
              },
            ],
          },
        ],
        latencyMs: 16,
        minsAgo: 1,
      },
      {
        chargerId: '20000000-0000-4000-8000-000000000002',
        chargePointId: 'MNS-DC-01',
        direction: 'INBOUND',
        action: 'MeterValues',
        frame: [
          2,
          'mv-5192',
          'MeterValues',
          {
            connectorId: 1,
            transactionId: 20018,
            meterValue: [
              {
                timestamp: minutesAgoUtc(1),
                sampledValue: [
                  { value: '357340', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
                  { value: '109200', measurand: 'Power.Active.Import', unit: 'W' },
                  { value: '57', measurand: 'SoC', unit: 'Percent' },
                ],
              },
            ],
          },
        ],
        latencyMs: 18,
        minsAgo: 1,
      },
    ];

    for (const sf of seedFrames) {
      this.logs.unshift({
        logId: nextUuid('50000000'),
        chargerId: sf.chargerId,
        chargePointId: sf.chargePointId,
        direction: sf.direction,
        action: sf.action,
        frame: sf.frame,
        errorCode: sf.errorCode ?? null,
        latencyMs: sf.latencyMs,
        createdAt: minutesAgoUtc(sf.minsAgo),
      });
    }

    this.recomputeLoad(GURUGRAM_SITE_ID, false);
    this.recomputeLoad(MANESAR_SITE_ID, false);
  }

  private pushLog(
    charger: Charger,
    direction: OcppDirection,
    action: string | null,
    frame: OcppFrame['frame'],
    errorCode: string | null = null,
    latencyMs: number | null = Math.floor(11 + Math.random() * 24),
  ): OcppFrame {
    const entry: OcppFrame = {
      logId: nextUuid('50000000'),
      chargerId: charger.chargerId,
      chargePointId: charger.chargePointId,
      direction,
      action,
      frame,
      errorCode,
      latencyMs,
      createdAt: nowUtc(),
    };
    this.logs.unshift(entry);
    if (this.logs.length > 500) {
      this.logs.length = 500;
    }
    this.emit({ event: 'OCPP_FRAME', data: entry });
    return entry;
  }

  private pushAlert(params: {
    siteId: UUID;
    chargerId: UUID;
    sessionId: UUID | null;
    severity: AlertSeverity;
    type: AlertType;
    message: string;
  }): OpsAlert {
    const alert: OpsAlert = {
      alertId: nextUuid('60000000'),
      siteId: params.siteId,
      chargerId: params.chargerId,
      sessionId: params.sessionId,
      severity: params.severity,
      type: params.type,
      message: params.message,
      createdAt: nowUtc(),
    };
    this.alerts.unshift(alert);
    if (this.alerts.length > 50) {
      this.alerts.length = 50;
    }
    this.emit({ event: 'OPS_ALERT', data: alert });
    return alert;
  }

  private emit(event: DepotEvent): void {
    for (const sub of this.subscribers) {
      if (this.isAuthorizedForEvent(sub.auth, event)) {
        sub.listener(event);
      }
    }
  }

  private isAuthorizedForEvent(auth: AuthContext, event: DepotEvent): boolean {
    if (auth.role === 'CPO_ADMIN') return true;
    if (auth.role === 'FLEET_MANAGER') {
      if (event.event === 'OCPP_FRAME' || event.event === 'OPS_ALERT') return false;
      if (event.event === 'METER_UPDATE') {
        const session = this.sessions.get(event.data.sessionId);
        return Boolean(session && session.vehicle.fleetId === auth.fleetId);
      }
      return true;
    }
    if (event.event === 'CHARGER_STATUS') return true;
    if (event.event === 'METER_UPDATE') {
      const session = this.sessions.get(event.data.sessionId);
      return session?.vehicle.driverId === auth.userId && session.vehicle.fleetId === auth.fleetId;
    }
    return false;
  }

  private recomputeLoad(siteId: UUID, broadcast = true): Load {
    const siteChargers = this.chargers.filter((c) => c.siteId === siteId);
    const sanctionedKw = SITE_SANCTIONED_KW[siteId] ?? '200.000';
    const previousLoad = this.loads.get(siteId);
    const prevPausedMap = new Map<string, UTC>();
    if (previousLoad) {
      for (const p of previousLoad.pausedConnectors) {
        prevPausedMap.set(`${p.chargerId}:${p.connectorNo}`, p.pausedAt);
      }
    }

    let sumKw = 0;
    const pausedConnectors: GridPause[] = [];
    const throttledSet = new Set<UUID>();
    const tNow = nowUtc();

    for (const charger of siteChargers) {
      const activeSession = this.findActiveSessionByCharger(charger.chargerId);
      if (charger.status === 'SUSPENDED_EVSE' && this.peakLoadInjectedSites.has(siteId)) {
        const key = `${charger.chargerId}:1`;
        pausedConnectors.push({
          chargerId: charger.chargerId,
          connectorNo: 1,
          status: 'SUSPENDED_EVSE',
          pausedByLoadManager: true,
          pausedAt: prevPausedMap.get(key) ?? tNow,
        });
        throttledSet.add(charger.chargerId);
        continue;
      }

      if (this.throttleLimitsKw.has(charger.chargerId)) {
        throttledSet.add(charger.chargerId);
      }

      if (activeSession && charger.status === 'CHARGING' && activeSession.powerKw) {
        sumKw += parseDecimal(activeSession.powerKw);
      }
    }

    // When peak-load chaos is active on Gurugram, include auxiliary depot peak transformer surge (~62 kW)
    // so live load visibly sits above 85% threshold while curtailment protects the 200 kW limit.
    if (this.peakLoadInjectedSites.has(siteId)) {
      const sanctionedNum = parseDecimal(sanctionedKw);
      const minPeakDraw = sanctionedNum * 0.885; // 88.5% -> 177 kW on 200 kW transformer
      if (sumKw < minPeakDraw) {
        sumKw = minPeakDraw + (Math.random() * 3.2 - 1.2);
      }
    }

    pausedConnectors.sort((a, b) => {
      const cmp = a.chargerId.localeCompare(b.chargerId);
      return cmp !== 0 ? cmp : a.connectorNo - b.connectorNo;
    });

    const onlineCount = siteChargers.filter(
      (c) => c.status !== 'OFFLINE' && c.status !== 'FAULTED',
    ).length;
    const avgUptime =
      siteChargers.length > 0
        ? Number(
            (
              siteChargers.reduce((acc, c) => acc + (c.uptimePct ?? 99.5), 0) /
              siteChargers.length
            ).toFixed(1),
          )
        : null;

    const load: Load = {
      siteId,
      currentKw: toFixedDecimal(sumKw, 3),
      sanctionedKw,
      throttledChargerIds: Array.from(throttledSet).sort(),
      pausedConnectors,
      uptimePct: onlineCount === siteChargers.length ? avgUptime : Number(((avgUptime ?? 99) - 1.4).toFixed(1)),
      updatedAt: tNow,
    };

    this.loads.set(siteId, load);
    if (broadcast) {
      this.emit({ event: 'LOAD_UPDATE', data: load });
    }
    return load;
  }

  private findActiveSessionByCharger(chargerId: UUID): SessionDetail | undefined {
    for (const s of this.sessions.values()) {
      if (s.chargerId === chargerId && s.status === 'ACTIVE') {
        return s;
      }
    }
    return undefined;
  }

  private startLoop(): void {
    if (this.tickTimer) return;
    let tickCount = 0;

    this.tickTimer = setInterval(() => {
      tickCount += 1;
      const tNow = nowUtc();
      const rate = parseDecimal(getTodForDate(tNow).rateInr);

      const touchedSites = new Set<UUID>();

      for (const charger of this.chargers) {
        if (charger.status === 'OFFLINE' || charger.status === 'FAULTED') {
          continue;
        }

        const activeSession = this.findActiveSessionByCharger(charger.chargerId);
        if (charger.status === 'CHARGING' && activeSession) {
          const maxAllowed = this.throttleLimitsKw.has(charger.chargerId)
            ? parseDecimal(this.throttleLimitsKw.get(charger.chargerId))
            : parseDecimal(charger.maxKw);

          const currSoc = activeSession.socPct ?? 40;
          const taper = currSoc >= 82 ? Math.max(0.45, 1 - (currSoc - 80) * 0.03) : 0.94;
          const jitter = (Math.random() - 0.5) * (charger.chargerType === 'DC' ? 1.4 : 0.4);
          const nextKw = Math.max(3.2, Math.min(maxAllowed, maxAllowed * taper + jitter));

          // 2.5s tick accelerated slightly (~6x energy display feel so operators see live kWh ticking)
          const deltaSeconds = 3;
          const deltaKwh = (nextKw * 18) / 3600;
          const nextEnergy = parseDecimal(activeSession.energyKwh) + deltaKwh;
          const nextDuration = activeSession.durationSeconds + deltaSeconds;
          const nextSoc =
            currSoc < 98 && tickCount % 4 === 0 ? Math.min(98, currSoc + 1) : currSoc;
          const nextRunningInr = parseDecimal(activeSession.runningCostInr) + deltaKwh * rate * 1.18;

          activeSession.powerKw = toFixedDecimal(nextKw, 3);
          activeSession.energyKwh = toFixedDecimal(nextEnergy, 3);
          activeSession.socPct = nextSoc;
          activeSession.durationSeconds = nextDuration;
          activeSession.averageKw = toFixedDecimal(
            nextEnergy / Math.max(1 / 3600, nextDuration / 3600),
            3,
          );
          activeSession.runningCostInr = toFixedDecimal(nextRunningInr, 2);
          activeSession.updatedAt = tNow;
          charger.updatedAt = tNow;

          const lastReading = activeSession.meterReadings[activeSession.meterReadings.length - 1];
          const nextWh = (lastReading?.meterWh ?? 50000) + Math.round(deltaKwh * 1000);
          if (tickCount % 3 === 0) {
            activeSession.meterReadings.push({
              recordedAt: tNow,
              kind: 'SAMPLE',
              meterWh: nextWh,
              powerKw: activeSession.powerKw,
              socPct: nextSoc,
            });
            if (activeSession.meterReadings.length > 60) {
              activeSession.meterReadings.splice(1, 1);
            }
          }

          const meterUpdate: MeterUpdate = {
            sessionId: activeSession.sessionId,
            powerKw: activeSession.powerKw,
            energyKwh: activeSession.energyKwh,
            socPct: activeSession.socPct,
            runningCostInr: activeSession.runningCostInr,
            updatedAt: tNow,
          };
          this.emit({ event: 'METER_UPDATE', data: meterUpdate });
          touchedSites.add(charger.siteId);

          // Emit periodic MeterValues OCPP frame (rotate across chargers so terminal stays crisp & realistic)
          if (
            (tickCount + charger.chargePointId.charCodeAt(charger.chargePointId.length - 1)) % 3 ===
            0
          ) {
            this.pushLog(charger, 'INBOUND', 'MeterValues', [
              2,
              `mv-${seqCounter + 1}`,
              'MeterValues',
              {
                connectorId: 1,
                transactionId: 10000 + (seqCounter % 900),
                meterValue: [
                  {
                    timestamp: tNow,
                    sampledValue: [
                      { value: String(nextWh), measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
                      {
                        value: String(Math.round(nextKw * 1000)),
                        measurand: 'Power.Active.Import',
                        unit: 'W',
                      },
                      { value: String(nextSoc), measurand: 'SoC', unit: 'Percent' },
                    ],
                  },
                ],
              },
            ]);
          }
        } else if (tickCount % 4 === 0) {
          // Heartbeat for idle/paused online bays
          charger.updatedAt = tNow;
          if (charger.siteId === GURUGRAM_SITE_ID && tickCount % 8 === 0) {
            this.pushLog(charger, 'INBOUND', 'Heartbeat', [2, `hb-${seqCounter + 1}`, 'Heartbeat', {}]);
          }
        }
      }

      for (const siteId of touchedSites) {
        this.recomputeLoad(siteId, true);
      }
    }, 2500);
  }

  public subscribe(auth: AuthContext, listener: (event: DepotEvent) => void): () => void {
    const sub: StreamSubscriber = { auth, listener };
    this.subscribers.add(sub);
    return () => {
      this.subscribers.delete(sub);
    };
  }

  // --- READ ENDPOINTS ---

  public getSites(_query?: PageQuery): SitesResponse {
    const content = [...this.sites].sort((a, b) => a.name.localeCompare(b.name));
    return {
      content,
      page: 0,
      size: 20,
      totalElements: content.length,
      totalPages: 1,
    };
  }

  public getSiteLoad(siteId: UUID): Load {
    return this.loads.get(siteId) ?? this.recomputeLoad(siteId, false);
  }

  public getChargers(query?: ChargersQuery): ChargersResponse {
    let items = [...this.chargers];
    if (query?.siteId) {
      items = items.filter((c) => c.siteId === query.siteId);
    }
    if (query?.status) {
      items = items.filter((c) => c.status === query.status);
    }
    items.sort((a, b) => a.chargePointId.localeCompare(b.chargePointId));
    return {
      content: items,
      page: query?.page ?? 0,
      size: query?.size ?? 50,
      totalElements: items.length,
      totalPages: items.length > 0 ? 1 : 0,
    };
  }

  public getLogs(chargerId?: UUID, query?: LogsQuery): LogsResponse {
    let items = [...this.logs];
    if (chargerId) {
      items = items.filter((l) => l.chargerId === chargerId);
    }
    if (query?.action) {
      items = items.filter((l) => l.action === query.action);
    }
    if (query?.errorCode) {
      items = items.filter((l) => l.errorCode === query.errorCode);
    }
    return {
      content: items,
      page: query?.page ?? 0,
      size: query?.size ?? 500,
      totalElements: items.length,
      totalPages: items.length > 0 ? 1 : 0,
    };
  }

  public getAlerts(siteId?: UUID): OpsAlert[] {
    return siteId ? this.alerts.filter((a) => a.siteId === siteId) : [...this.alerts];
  }

  public getDriverVehicles(auth: AuthContext, query?: PageQuery) {
    const content = this.vehicles.filter(vehicle => vehicle.driverId === auth.userId && vehicle.fleetId === auth.fleetId);
    return { content, page: query?.page ?? 0, size: query?.size ?? 100,
      totalElements: content.length, totalPages: content.length ? 1 : 0 };
  }

  public getActiveSession(auth: AuthContext) {
    const active = Array.from(this.sessions.values()).find(session => session.status === 'ACTIVE' &&
      session.vehicle.driverId === auth.userId && session.vehicle.fleetId === auth.fleetId);
    return {
      session: active ? this.getSessionDetail(auth, active.sessionId) : null,
      pausedByLoadManager: !!active && !!this.loads.get(active.siteId)?.pausedConnectors.some(
        connector => connector.chargerId === active.chargerId && connector.connectorNo === active.connectorNo),
    };
  }

  public getSessions(auth: AuthContext, query?: SessionsQuery): SessionsResponse {
    let items = Array.from(this.sessions.values());
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId) {
      items = items.filter((s) => s.vehicle.fleetId === auth.fleetId);
    }
    if (auth.role === 'DRIVER') items = items.filter(s => s.vehicle.driverId === auth.userId && s.vehicle.fleetId === auth.fleetId);
    if (query?.fleetId) {
      items = items.filter((s) => s.vehicle.fleetId === query.fleetId);
    }
    if (query?.siteId) {
      items = items.filter((s) => s.siteId === query.siteId);
    }
    if (query?.status) {
      items = items.filter((s) => s.status === query.status);
    }
    if (query?.vehicleId) {
      items = items.filter((s) => s.vehicle.vehicleId === query.vehicleId);
    }
    if (query?.chargerId) {
      items = items.filter((s) => s.chargerId === query.chargerId);
    }

    items.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const summaries: Session[] = items.map(({ meterReadings: _m, receipt: _r, ...rest }) => rest);

    return {
      content: summaries,
      page: query?.page ?? 0,
      size: query?.size ?? 100,
      totalElements: summaries.length,
      totalPages: summaries.length > 0 ? 1 : 0,
    };
  }

  public getSessionDetail(auth: AuthContext, sessionId: UUID): SessionDetail {
    const detail = this.sessions.get(sessionId);
    if (!detail) {
      throw new Error('Session not found');
    }
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId && detail.vehicle.fleetId !== auth.fleetId) {
      throw new Error('CROSS_TENANT_FORBIDDEN');
    }
    if (auth.role === 'DRIVER' && (detail.vehicle.driverId !== auth.userId || detail.vehicle.fleetId !== auth.fleetId)) {
      throw new Error('FORBIDDEN');
    }
    return {
      ...detail,
      meterReadings: [...detail.meterReadings],
      receipt: detail.receipt ? { ...detail.receipt, lines: [...detail.receipt.lines] } : null,
    };
  }

  public getFleetMatrix(auth: AuthContext, fleetId?: UUID): MatrixResponse {
    const effectiveFleetId = auth.role === 'FLEET_MANAGER' ? auth.fleetId : fleetId;
    let vehicles = [...this.vehicles];
    if (effectiveFleetId) {
      vehicles = vehicles.filter((v) => v.fleetId === effectiveFleetId);
    }
    vehicles.sort((a, b) => a.registration.localeCompare(b.registration));

    const allSessions = Array.from(this.sessions.values()).sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt),
    );

    const rows: MatrixRow[] = vehicles.map((vehicle) => {
      const latest = allSessions.find((s) => s.vehicle.vehicleId === vehicle.vehicleId) ?? null;
      if (!latest) {
        return { vehicle, latestSession: null };
      }
      const { meterReadings: _m, receipt: _r, ...summary } = latest;
      return { vehicle, latestSession: summary };
    });

    return {
      content: rows,
      page: 0,
      size: 100,
      totalElements: rows.length,
      totalPages: rows.length > 0 ? 1 : 0,
    };
  }

  public getVehicles(auth: AuthContext): Vehicle[] {
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId) {
      return this.vehicles.filter((v) => v.fleetId === auth.fleetId);
    }
    return [...this.vehicles];
  }

  public getFleetInvoices(auth: AuthContext, fleetId?: UUID): InvoicesResponse {
    const breakdowns = this.getInvoiceBreakdowns(auth, fleetId);
    const content: FleetInvoice[] = breakdowns.map((b) => ({
      fleetId: b.fleetId,
      cycle: b.cycle,
      sessionCount: b.sessionCount,
      energyKwh: b.energyKwh,
      totalInr: b.totalInr,
    }));
    return {
      content,
      page: 0,
      size: 50,
      totalElements: content.length,
      totalPages: content.length > 0 ? 1 : 0,
    };
  }

  public getInvoiceBreakdowns(auth: AuthContext, fleetId?: UUID): InvoiceBreakdown[] {
    const scopedFleet = auth.role === 'FLEET_MANAGER' ? auth.fleetId : fleetId;
    const rows = scopedFleet
      ? this.cycleLedger.filter((r) => r.fleetId === scopedFleet)
      : this.cycleLedger;

    const grouped = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = `${row.fleetId}::${row.receipt.cycle}`;
      const list = grouped.get(key) ?? [];
      list.push(row);
      grouped.set(key, list);
    }

    const result: InvoiceBreakdown[] = [];
    for (const [, list] of grouped.entries()) {
      const first = list[0];
      const fleetMeta = FLEET_DIRECTORY[first.fleetId] ?? {
        name: 'Commercial Fleet',
        shortCode: 'FLT',
      };
      const cycle = first.receipt.cycle;
      let energyKwh = 0;
      let energyInr = 0;
      let idleInr = 0;
      let cgstInr = 0;
      let sgstInr = 0;
      let totalInr = 0;

      for (const item of list) {
        const kwh = item.receipt.lines.reduce((acc, l) => acc + parseDecimal(l.energyKwh), 0);
        energyKwh += kwh;
        energyInr += parseDecimal(item.receipt.energyInr);
        idleInr += parseDecimal(item.receipt.idleInr);
        cgstInr += parseDecimal(item.receipt.cgstInr);
        sgstInr += parseDecimal(item.receipt.sgstInr);
        totalInr += parseDecimal(item.receipt.totalInr);
      }

      const status: InvoiceBreakdown['status'] =
        cycle === '2026-12' ? 'CURRENT CYCLE' : cycle === '2026-11' ? 'ISSUED' : 'PAID';

      result.push({
        invoiceNumber: `INV-${cycle.replace('-', '')}-${fleetMeta.shortCode}`,
        fleetId: first.fleetId,
        fleetName: fleetMeta.name,
        cycle,
        sessionCount: list.length,
        energyKwh: toFixedDecimal(energyKwh, 3),
        energySubtotalInr: toFixedDecimal(energyInr, 2),
        idleInr: toFixedDecimal(idleInr, 2),
        cgstInr: toFixedDecimal(cgstInr, 2),
        sgstInr: toFixedDecimal(sgstInr, 2),
        totalInr: toFixedDecimal(totalInr, 2),
        status,
      });
    }

    result.sort((a, b) => {
      const cmp = b.cycle.localeCompare(a.cycle);
      return cmp !== 0 ? cmp : a.fleetName.localeCompare(b.fleetName);
    });
    return result;
  }

  public getThrottleLimitKw(chargerId: UUID): Decimal | null {
    return this.throttleLimitsKw.get(chargerId) ?? null;
  }

  public exportInvoiceCsv(auth: AuthContext, fleetId: UUID, cycle: Cycle): Uint8Array {
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId !== fleetId) {
      throw new Error('CROSS_TENANT_FORBIDDEN');
    }
    const items = this.cycleLedger.filter(
      (r) => r.fleetId === fleetId && r.receipt.cycle === cycle,
    );
    const csvRows: CsvReceiptRow[] = items.map((item) => {
      const kwh = item.receipt.lines.reduce((acc, l) => acc + parseDecimal(l.energyKwh), 0);
      return {
        invoiceId: item.receipt.invoiceId,
        sessionId: item.sessionId,
        registration: item.registration,
        issuedAt: item.receipt.issuedAt,
        energyKwh: toFixedDecimal(kwh, 3),
        energyInr: item.receipt.energyInr,
        idleInr: item.receipt.idleInr,
        cgstInr: item.receipt.cgstInr,
        sgstInr: item.receipt.sgstInr,
        totalInr: item.receipt.totalInr,
      };
    });
    return generateInvoiceCsvBytes(csvRows);
  }

  public exportInvoicePdf(auth: AuthContext, fleetId: UUID, cycle: Cycle): Uint8Array {
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId !== fleetId) {
      throw new Error('CROSS_TENANT_FORBIDDEN');
    }
    const breakdown = this.getInvoiceBreakdowns(auth, fleetId).find(
      (b) => b.fleetId === fleetId && b.cycle === cycle,
    );
    if (!breakdown) {
      throw new Error('NOT_FOUND');
    }
    const items = this.cycleLedger.filter(
      (r) => r.fleetId === fleetId && r.receipt.cycle === cycle,
    );
    return generateInvoicePdfBytes({
      invoice: {
        fleetId: breakdown.fleetId,
        cycle: breakdown.cycle,
        sessionCount: breakdown.sessionCount,
        energyKwh: breakdown.energyKwh,
        totalInr: breakdown.totalInr,
      },
      fleetName: breakdown.fleetName,
      invoiceNumber: breakdown.invoiceNumber,
      energySubtotalInr: breakdown.energySubtotalInr,
      idleInr: breakdown.idleInr,
      cgstInr: breakdown.cgstInr,
      sgstInr: breakdown.sgstInr,
      rows: items.map((i) => ({
        registration: i.registration,
        sessionId: i.sessionId,
        receipt: i.receipt,
      })),
    });
  }

  // --- COMMAND & MUTATION ENDPOINTS ---

  public remoteStart(
    auth: AuthContext,
    chargerId: UUID,
    body: RemoteStartRequest,
  ): CommandResponse {
    const charger = this.chargers.find((c) => c.chargerId === chargerId);
    if (!charger) throw new Error('Charger not found');
    if (charger.status === 'OFFLINE' || charger.status === 'FAULTED') {
      throw new Error('CHARGER_OFFLINE');
    }
    if (charger.status !== 'AVAILABLE') {
      throw new Error('CONNECTOR_BUSY');
    }

    const vehicle = this.vehicles.find(v => v.vehicleId === body.vehicleId);
    if (!vehicle) throw new Error('Vehicle not found');
    if (auth.role === 'DRIVER' && (vehicle.driverId !== auth.userId || vehicle.fleetId !== auth.fleetId)) {
      throw new Error('FORBIDDEN');
    }
    if (auth.role === 'DRIVER' && this.getActiveSession(auth).session) throw new Error('SESSION_CONFLICT');

    if (auth.role === 'FLEET_MANAGER' && auth.fleetId && vehicle.fleetId !== auth.fleetId) {
      throw new Error('CROSS_TENANT_FORBIDDEN');
    }

    const site = this.sites.find((s) => s.siteId === charger.siteId)!;
    const tNow = nowUtc();
    const startSoc = Math.floor(22 + Math.random() * 24);
    const startKw = parseDecimal(charger.maxKw) * 0.92;
    const sessionId = nextUuid('30000000');

    this.pushLog(charger, 'OUTBOUND', 'RemoteStartTransaction', [
      2,
      `rs-${seqCounter + 1}`,
      'RemoteStartTransaction',
      { connectorId: body.connectorNo, idTag: `RFID-${vehicle.registration.slice(-4)}` },
    ]);

    charger.status = 'CHARGING';
    charger.connectors = charger.connectors.map((c) =>
      c.connectorNo === body.connectorNo ? { ...c, status: 'CHARGING' } : c,
    );
    charger.errorCode = null;
    charger.updatedAt = tNow;

    const detail: SessionDetail = {
      sessionId,
      siteId: site.siteId,
      siteName: site.name,
      chargerId: charger.chargerId,
      connectorNo: body.connectorNo,
      vehicle,
      status: 'ACTIVE',
      startedAt: tNow,
      endedAt: null,
      durationSeconds: 1,
      startSocPct: startSoc,
      socPct: startSoc,
      powerKw: toFixedDecimal(startKw, 3),
      energyKwh: '0.000',
      averageKw: toFixedDecimal(startKw, 3),
      runningCostInr: '0.00',
      updatedAt: tNow,
      meterReadings: [
        {
          recordedAt: tNow,
          kind: 'START',
          meterWh: 64200,
          powerKw: toFixedDecimal(startKw, 3),
          socPct: startSoc,
        },
      ],
      receipt: null,
    };

    this.sessions.set(sessionId, detail);

    this.pushLog(charger, 'INBOUND', 'StartTransaction', [
      2,
      `st-${seqCounter + 1}`,
      'StartTransaction',
      {
        connectorId: body.connectorNo,
        idTag: `RFID-${vehicle.registration.slice(-4)}`,
        meterStart: 64200,
        timestamp: tNow,
      },
    ]);

    this.emit({ event: 'CHARGER_STATUS', data: { ...charger, connectors: [...charger.connectors] } });
    this.recomputeLoad(charger.siteId, true);

    return { commandId: nextUuid('40000000'), result: 'Accepted' };
  }

  public remoteStop(
    auth: AuthContext,
    chargerId: UUID,
    body: RemoteStopRequest,
  ): CommandResponse {
    const charger = this.chargers.find((c) => c.chargerId === chargerId);
    if (!charger) throw new Error('Charger not found');
    const session = this.sessions.get(body.sessionId);
    if (!session || (session.status !== 'ACTIVE' && session.status !== 'ORPHANED')) {
      throw new Error('SESSION_CONFLICT');
    }
    if (auth.role === 'FLEET_MANAGER' && auth.fleetId && session.vehicle.fleetId !== auth.fleetId) {
      throw new Error('CROSS_TENANT_FORBIDDEN');
    }

    if (auth.role === 'DRIVER' && (session.vehicle.driverId !== auth.userId || session.vehicle.fleetId !== auth.fleetId)) {
      throw new Error('FORBIDDEN');
    }

    const tNow = nowUtc();
    const energyKwh = parseDecimal(session.energyKwh);
    const receipt = buildReceipt({
      invoiceId: nextUuid('70000000'),
      issuedAt: tNow,
      energyKwh,
      idleMinutes: 0,
    });

    const lastWh =
      session.meterReadings[session.meterReadings.length - 1]?.meterWh ??
      Math.round(50000 + energyKwh * 1000);

    session.status = 'COMPLETED';
    session.endedAt = tNow;
    session.powerKw = null;
    session.runningCostInr = receipt.totalInr;
    session.updatedAt = tNow;
    session.receipt = receipt;
    session.meterReadings.push({
      recordedAt: tNow,
      kind: 'STOP',
      meterWh: lastWh,
      powerKw: null,
      socPct: session.socPct,
    });

    this.cycleLedger.push({
      fleetId: session.vehicle.fleetId,
      registration: session.vehicle.registration,
      sessionId: session.sessionId,
      receipt,
    });

    this.pushLog(charger, 'OUTBOUND', 'RemoteStopTransaction', [
      2,
      `rstp-${seqCounter + 1}`,
      'RemoteStopTransaction',
      { transactionId: 10042 },
    ]);

    this.pushLog(charger, 'INBOUND', 'StopTransaction', [
      2,
      `stp-${seqCounter + 1}`,
      'StopTransaction',
      {
        transactionId: 10042,
        meterStop: lastWh,
        timestamp: tNow,
        reason: 'Remote',
      },
    ]);

    charger.status = 'AVAILABLE';
    charger.connectors = charger.connectors.map((c) => ({ ...c, status: 'AVAILABLE' }));
    charger.updatedAt = tNow;

    this.emit({ event: 'CHARGER_STATUS', data: { ...charger, connectors: [...charger.connectors] } });
    this.recomputeLoad(charger.siteId, true);

    return { commandId: nextUuid('40000000'), result: 'Accepted' };
  }

  public resetCharger(auth: AuthContext, chargerId: UUID, body: ResetRequest): CommandResponse {
    if (auth.role !== 'CPO_ADMIN') throw new Error('FORBIDDEN');
    const charger = this.chargers.find((c) => c.chargerId === chargerId);
    if (!charger) throw new Error('Charger not found');
    const tNow = nowUtc();

    this.pushLog(charger, 'OUTBOUND', 'Reset', [
      2,
      `rst-${seqCounter + 1}`,
      'Reset',
      { type: body.type },
    ]);
    this.pushLog(charger, 'INBOUND', 'Reset', [3, `rst-${seqCounter}`, { status: 'Accepted' }]);

    if (charger.status === 'FAULTED' || charger.status === 'OFFLINE') {
      charger.status = 'AVAILABLE';
      charger.errorCode = null;
      charger.connectors = charger.connectors.map((c) => ({ ...c, status: 'AVAILABLE' }));
      charger.updatedAt = tNow;
      this.alerts = this.alerts.filter(
        (a) => !(a.chargerId === chargerId && (a.type === 'FAULT' || a.type === 'OFFLINE')),
      );
      this.pushLog(charger, 'INBOUND', 'BootNotification', [
        2,
        `bn-${seqCounter + 1}`,
        'BootNotification',
        { chargePointVendor: 'Exicom Power', chargePointModel: `${charger.chargerType}-${charger.maxKw}kW` },
      ]);
    } else {
      charger.updatedAt = tNow;
    }

    this.emit({ event: 'CHARGER_STATUS', data: { ...charger, connectors: [...charger.connectors] } });
    this.recomputeLoad(charger.siteId, true);
    return { commandId: nextUuid('40000000'), result: 'Accepted' };
  }

  public unlockConnector(
    auth: AuthContext,
    chargerId: UUID,
    body: UnlockRequest,
  ): CommandResponse {
    if (auth.role !== 'CPO_ADMIN') throw new Error('FORBIDDEN');
    const charger = this.chargers.find((c) => c.chargerId === chargerId);
    if (!charger) throw new Error('Charger not found');

    this.pushLog(charger, 'OUTBOUND', 'UnlockConnector', [
      2,
      `ulk-${seqCounter + 1}`,
      'UnlockConnector',
      { connectorId: body.connectorNo },
    ]);
    this.pushLog(charger, 'INBOUND', 'UnlockConnector', [
      3,
      `ulk-${seqCounter}`,
      { status: 'Unlocked' },
    ]);

    return { commandId: nextUuid('40000000'), result: 'Accepted' };
  }

  public reconcileSession(auth: AuthContext, sessionId: UUID): SessionDetail {
    if (auth.role !== 'CPO_ADMIN') throw new Error('FORBIDDEN');
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error('NOT_FOUND');
    if (session.status === 'RECONCILED') return this.getSessionDetail(auth, sessionId);
    if (session.status !== 'ORPHANED') throw new Error('SESSION_CONFLICT');

    const lastReading = session.meterReadings[session.meterReadings.length - 1];
    const closingTime = lastReading?.recordedAt ?? session.updatedAt;
    const closingWh = lastReading?.meterWh ?? 50000;
    const energyKwh = parseDecimal(session.energyKwh);

    const receipt = buildReceipt({
      invoiceId: nextUuid('70000000'),
      issuedAt: closingTime,
      energyKwh,
      idleMinutes: 0,
    });

    session.status = 'RECONCILED';
    session.endedAt = closingTime;
    session.powerKw = null;
    session.runningCostInr = receipt.totalInr;
    session.updatedAt = nowUtc();
    session.receipt = receipt;
    session.meterReadings.push({
      recordedAt: closingTime,
      kind: 'STOP',
      meterWh: closingWh,
      powerKw: null,
      socPct: session.socPct,
    });

    this.cycleLedger.push({
      fleetId: session.vehicle.fleetId,
      registration: session.vehicle.registration,
      sessionId: session.sessionId,
      receipt,
    });

    // Clear matching orphan alert
    this.alerts = this.alerts.filter((a) => a.sessionId !== sessionId);

    const charger = this.chargers.find((c) => c.chargerId === session.chargerId);
    if (charger) {
      this.emit({ event: 'CHARGER_STATUS', data: { ...charger, connectors: [...charger.connectors] } });
      this.recomputeLoad(charger.siteId, true);
    }

    return this.getSessionDetail(auth, sessionId);
  }

  // --- VIRTUAL DEPOT CHAOS SIMULATOR ---

  public triggerScenario(auth: AuthContext, action: SimulatorScenario): ScenarioResponse {
    if (auth.role !== 'CPO_ADMIN') throw new Error('FORBIDDEN');
    const tNow = nowUtc();

    const dc1 = this.chargers.find((c) => c.chargePointId === 'GGM-DC-01')!;
    const dc2 = this.chargers.find((c) => c.chargePointId === 'GGM-DC-02')!;
    const ac1 = this.chargers.find((c) => c.chargePointId === 'GGM-AC-01')!;
    const ac3 = this.chargers.find((c) => c.chargePointId === 'GGM-AC-03')!;

    if (action === 'start-dc') {
      // Ensure GGM-DC-01 is online and actively charging at 60 kW
      const existing = this.findActiveSessionByCharger(dc1.chargerId);
      dc1.status = 'CHARGING';
      dc1.errorCode = null;
      dc1.connectors = [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }];
      dc1.updatedAt = tNow;
      this.throttleLimitsKw.delete(dc1.chargerId);

      if (existing) {
        existing.powerKw = '59.600';
        existing.updatedAt = tNow;
        this.emit({
          event: 'METER_UPDATE',
          data: {
            sessionId: existing.sessionId,
            powerKw: existing.powerKw,
            energyKwh: existing.energyKwh,
            socPct: existing.socPct,
            runningCostInr: existing.runningCostInr,
            updatedAt: tNow,
          },
        });
      } else {
        const vehicle = this.vehicles.find((v) => v.registration === 'HR-55-EV-1042')!;
        const sessionId = nextUuid('31000000');
        const newSession: SessionDetail = {
          sessionId,
          siteId: GURUGRAM_SITE_ID,
          siteName: 'Gurugram Depot 1',
          chargerId: dc1.chargerId,
          connectorNo: 1,
          vehicle,
          status: 'ACTIVE',
          startedAt: tNow,
          endedAt: null,
          durationSeconds: 1,
          startSocPct: 24,
          socPct: 24,
          powerKw: '59.800',
          energyKwh: '0.120',
          averageKw: '59.800',
          runningCostInr: '1.91',
          updatedAt: tNow,
          meterReadings: [
            { recordedAt: tNow, kind: 'START', meterWh: 215800, powerKw: '59.800', socPct: 24 },
          ],
          receipt: null,
        };
        this.sessions.set(sessionId, newSession);
      }

      this.pushLog(dc1, 'INBOUND', 'StartTransaction', [
        2,
        `st-sim-${seqCounter + 1}`,
        'StartTransaction',
        { connectorId: 1, idTag: 'RFID-BSF-1042', meterStart: 215800, timestamp: tNow },
      ]);
      this.pushLog(dc1, 'INBOUND', 'MeterValues', [
        2,
        `mv-sim-${seqCounter + 1}`,
        'MeterValues',
        {
          connectorId: 1,
          transactionId: 10842,
          meterValue: [
            {
              timestamp: tNow,
              sampledValue: [
                { value: '215920', measurand: 'Energy.Active.Import.Register', unit: 'Wh' },
                { value: '59800', measurand: 'Power.Active.Import', unit: 'W' },
                { value: '24', measurand: 'SoC', unit: 'Percent' },
              ],
            },
          ],
        },
      ]);

      this.emit({ event: 'CHARGER_STATUS', data: { ...dc1, connectors: [...dc1.connectors] } });
      this.recomputeLoad(GURUGRAM_SITE_ID, true);
    } else if (action === 'drop-4g') {
      // Drop 4G link on GGM-DC-01, mark active session ORPHANED, raise alert
      const staleTs = minutesAgoUtc(4);
      dc1.status = 'OFFLINE';
      dc1.connectors = [{ connectorNo: 1, connectorType: 'CCS2', status: 'OFFLINE' }];
      dc1.errorCode = 'HeartbeatTimeout';
      dc1.updatedAt = staleTs;

      const active = this.findActiveSessionByCharger(dc1.chargerId);
      let orphanSessionId: UUID | null = null;
      if (active) {
        active.status = 'ORPHANED';
        active.powerKw = null;
        active.updatedAt = staleTs;
        orphanSessionId = active.sessionId;
      }

      this.pushLog(
        dc1,
        'INBOUND',
        'CALLERROR',
        [
          4,
          `hb-drop-${seqCounter + 1}`,
          'InternalError',
          '4G cellular modem link lost; WebSocket ping timeout (180s)',
          { rssiDbm: -116, carrier: 'Airtel-IoT-NCR' },
        ],
        'HeartbeatTimeout',
        null,
      );

      this.pushAlert({
        siteId: GURUGRAM_SITE_ID,
        chargerId: dc1.chargerId,
        sessionId: orphanSessionId,
        severity: 'CRITICAL',
        type: orphanSessionId ? 'ORPHAN_SESSION' : 'OFFLINE',
        message: orphanSessionId
          ? `GGM-DC-01 cellular drop · Active session orphaned (${active?.vehicle.registration}) — ready for reconciliation`
          : 'GGM-DC-01 offline · 4G heartbeat lost at Gurugram Depot 1',
      });

      this.emit({ event: 'CHARGER_STATUS', data: { ...dc1, connectors: [...dc1.connectors] } });
      this.recomputeLoad(GURUGRAM_SITE_ID, true);
    } else if (action === 'fault') {
      // Inject GroundFailure fault on GGM-DC-02
      dc2.status = 'FAULTED';
      dc2.errorCode = 'GroundFailure';
      dc2.connectors = [{ connectorNo: 1, connectorType: 'CCS2', status: 'FAULTED' }];
      dc2.updatedAt = tNow;

      const active2 = this.findActiveSessionByCharger(dc2.chargerId);
      if (active2) {
        active2.powerKw = '0.000';
        active2.updatedAt = tNow;
      }

      this.pushLog(
        dc2,
        'INBOUND',
        'StatusNotification',
        [
          2,
          `sn-flt-${seqCounter + 1}`,
          'StatusNotification',
          {
            connectorId: 1,
            errorCode: 'GroundFailure',
            info: 'PE-N earth leakage exceeded 30mA IMD trip threshold',
            status: 'Faulted',
            vendorId: 'EXICOM',
            vendorErrorCode: 'IMD-E04',
            timestamp: tNow,
          },
        ],
        'GroundFailure',
        15,
      );

      this.pushAlert({
        siteId: GURUGRAM_SITE_ID,
        chargerId: dc2.chargerId,
        sessionId: active2?.sessionId ?? null,
        severity: 'CRITICAL',
        type: 'FAULT',
        message: 'GGM-DC-02 tripped on GroundFailure (IMD-E04) · Contactor opened immediately',
      });

      this.emit({ event: 'CHARGER_STATUS', data: { ...dc2, connectors: [...dc2.connectors] } });
      this.recomputeLoad(GURUGRAM_SITE_ID, true);
    } else if (action === 'peak-load') {
      // Saturate 200 kW transformer at Gurugram Depot 1 (>85% throttle threshold)
      this.peakLoadInjectedSites.add(GURUGRAM_SITE_ID);

      // Ensure DC bays are healthy & throttled via SetChargingProfile
      for (const dc of [dc1, dc2]) {
        if (dc.status === 'OFFLINE' || dc.status === 'FAULTED') {
          dc.status = 'CHARGING';
          dc.errorCode = null;
          dc.connectors = [{ connectorNo: 1, connectorType: 'CCS2', status: 'CHARGING' }];
        }
        dc.updatedAt = tNow;
        this.throttleLimitsKw.set(dc.chargerId, '45.000');

        const s = this.findActiveSessionByCharger(dc.chargerId);
        if (s) {
          s.powerKw = '45.000';
          s.updatedAt = tNow;
        }

        this.pushLog(dc, 'OUTBOUND', 'SetChargingProfile', [
          2,
          `scp-${seqCounter + 1}`,
          'SetChargingProfile',
          {
            connectorId: 1,
            csChargingProfiles: {
              chargingProfileId: 101,
              stackLevel: 1,
              chargingProfilePurpose: 'TxProfile',
              chargingProfileKind: 'Absolute',
              chargingSchedule: {
                chargingRateUnit: 'W',
                chargingSchedulePeriod: [{ startPeriod: 0, limit: 45000 }],
              },
            },
          },
        ]);
        this.emit({ event: 'CHARGER_STATUS', data: { ...dc, connectors: [...dc.connectors] } });
      }

      // Pause AC bays (GGM-AC-01, GGM-AC-03) via Grid Cap -> SUSPENDED_EVSE
      for (const ac of [ac1, ac3]) {
        ac.status = 'SUSPENDED_EVSE';
        ac.connectors = [{ connectorNo: 1, connectorType: 'TYPE2', status: 'SUSPENDED_EVSE' }];
        ac.updatedAt = tNow;
        this.throttleLimitsKw.set(ac.chargerId, '0.000');

        const s = this.findActiveSessionByCharger(ac.chargerId);
        if (s) {
          s.powerKw = '0.000';
          s.updatedAt = tNow;
          this.emit({
            event: 'METER_UPDATE',
            data: {
              sessionId: s.sessionId,
              powerKw: '0.000',
              energyKwh: s.energyKwh,
              socPct: s.socPct,
              runningCostInr: s.runningCostInr,
              updatedAt: tNow,
            },
          });
        }

        this.pushLog(ac, 'OUTBOUND', 'SetChargingProfile', [
          2,
          `scp-ac-${seqCounter + 1}`,
          'SetChargingProfile',
          {
            connectorId: 1,
            csChargingProfiles: {
              chargingProfileId: 202,
              stackLevel: 2,
              chargingProfilePurpose: 'TxProfile',
              chargingProfileKind: 'Absolute',
              chargingSchedule: {
                chargingRateUnit: 'A',
                chargingSchedulePeriod: [{ startPeriod: 0, limit: 0 }],
              },
            },
          },
        ]);
        this.pushLog(ac, 'INBOUND', 'StatusNotification', [
          2,
          `sn-sus-${seqCounter + 1}`,
          'StatusNotification',
          { connectorId: 1, errorCode: 'NoError', status: 'SuspendedEVSE', timestamp: tNow },
        ]);
        this.emit({ event: 'CHARGER_STATUS', data: { ...ac, connectors: [...ac.connectors] } });
      }

      this.recomputeLoad(GURUGRAM_SITE_ID, true);
    } else if (action === 'recover-all') {
      this.peakLoadInjectedSites.clear();
      this.throttleLimitsKw.clear();
      this.alerts = [];

      for (const charger of this.chargers) {
        const hadFaultOrOffline =
          charger.status === 'OFFLINE' ||
          charger.status === 'FAULTED' ||
          charger.status === 'SUSPENDED_EVSE';
        const active = this.findActiveSessionByCharger(charger.chargerId);
        const orphan = Array.from(this.sessions.values()).find(
          (s) => s.chargerId === charger.chargerId && s.status === 'ORPHANED',
        );

        if (orphan) {
          orphan.status = 'ACTIVE';
          orphan.powerKw = toFixedDecimal(parseDecimal(charger.maxKw) * 0.9, 3);
          orphan.updatedAt = tNow;
        }

        const nextStatus: ChargerStatus = active || orphan ? 'CHARGING' : 'AVAILABLE';
        charger.status = nextStatus;
        charger.errorCode = null;
        charger.connectors = charger.connectors.map((c) => ({ ...c, status: nextStatus }));
        charger.updatedAt = tNow;

        if (hadFaultOrOffline) {
          this.pushLog(charger, 'INBOUND', 'StatusNotification', [
            2,
            `sn-rec-${seqCounter + 1}`,
            'StatusNotification',
            {
              connectorId: 1,
              errorCode: 'NoError',
              status: nextStatus === 'CHARGING' ? 'Charging' : 'Available',
              timestamp: tNow,
            },
          ]);
        }
        this.emit({ event: 'CHARGER_STATUS', data: { ...charger, connectors: [...charger.connectors] } });
      }

      this.recomputeLoad(GURUGRAM_SITE_ID, true);
      this.recomputeLoad(MANESAR_SITE_ID, true);
    }

    return { action, accepted: true };
  }
}

export const mockEngine = new ChargeBayMockEngine();
