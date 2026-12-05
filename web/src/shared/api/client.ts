import type { Portal, FleetName, Statement } from './contracts';
import type {
  ChargersQuery,
  ChargersResponse,
  CommandResponse,
  Cycle,
  Decimal,
  DepotEvent,
  InvoicesResponse,
  Load,
  LogsQuery,
  LogsResponse,
  MatrixResponse,
  OpsAlert,
  PageQuery,
  RemoteStartRequest,
  RemoteStopRequest,
  ResetRequest,
  Role,
  ScenarioResponse,
  SessionDetail,
  SessionsQuery,
  SessionsResponse,
  SimulatorScenario,
  SitesResponse,
  StatementResponse,
  UnlockRequest,
  UUID,
  Vehicle,
} from './contracts';
import type { LoginRequest, LoginResponse, StreamTokenResponse, ProblemDetail, ActiveSessionResponse, VehiclesResponse, PageResponse } from './contracts';
import { mockEngine, FLEET_DIRECTORY as mockFleets, MANESAR_SITE_ID,
  GURUGRAM_SITE_ID, FLEET_BLUSMART_ID, SITE_SANCTIONED_KW, type AuthContext, type InvoiceBreakdown as MockStatement } from './mockEngine';
export { GURUGRAM_SITE_ID, FLEET_BLUSMART_ID, MANESAR_SITE_ID, SITE_SANCTIONED_KW };
export type { AuthContext };
export type InvoiceBreakdown = Omit<MockStatement,'status'>;
export const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';

export let USE_MOCKS = !DEMO && import.meta.env.VITE_USE_MOCK === 'true';

export const DEMO_ACCOUNTS = {
  CPO_ADMIN: { label: 'CPO Admin', email: 'admin@example.in' },
  FLEET_MANAGER: { label: 'Fleet Manager', email: 'manager@example.in' },
  DRIVER: { label: 'Driver', email: 'asha@example.in' },
} satisfies Record<Role, { label: string; email: string }>;
export const DEMO_ROLES = ['CPO_ADMIN', 'FLEET_MANAGER', 'DRIVER'] as const;
const base = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
const API_BASE = base.endsWith('/api/v1') ? base : base + '/api/v1';

export const PERSONAS: Record<Exclude<Role, 'DRIVER'>, AuthContext> = {
  CPO_ADMIN: {
    role: 'CPO_ADMIN',
    fleetId: null,
    userId: '00000000-0000-4000-8000-000000000001',
    displayName: 'Vikramaditya Rao',
  },
  FLEET_MANAGER: {
    role: 'FLEET_MANAGER',
    fleetId: FLEET_BLUSMART_ID,
    userId: '00000000-0000-4000-8000-000000000002',
    displayName: 'Priya Nair',
  },
};

let token: string | undefined;
let activeUserId: UUID | undefined;
let scope = new AbortController();
export function activate(login?: LoginResponse) {
  scope.abort();
  scope = new AbortController();
  token = login?.accessToken;
  activeUserId = login?.userId;
  USE_MOCKS = !DEMO && import.meta.env.VITE_USE_MOCK === 'true';
}

let previewChanged = false;
export function startPreview(auth: AuthContext) {
  const continuing = DEMO && USE_MOCKS;
  activate();
  activeUserId = auth.userId;
  USE_MOCKS = true;
  mockEngine.initialize();
  if (!continuing) previewChanged = false;
}

function requireCurrentUser(auth: AuthContext) {
  // Reject actions queued by a view that was replaced during a role or data-source switch.
  if (auth.userId !== activeUserId) throw new DOMException('The dashboard session changed.', 'AbortError');
}

export function hasPreviewChanges() { return previewChanged; }

function simulate<T>(command: () => T): T {
  const result = command();
  previewChanged = true;
  return result;
}

let warming: Promise<void> | undefined;
let lastReadyAt = 0;

export function warmBackend(): Promise<void> {
  if (warming) return warming;
  if (Date.now() - lastReadyAt < 10_000) return Promise.resolve();
  warming = (async () => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(API_BASE + '/health', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(Math.min(12_000, deadline - Date.now())),
        });
        if (response.ok && (await response.json())?.status === 'UP') {
          lastReadyAt = Date.now();
          return;
        }
      } catch {
        // Render can return an HTML wake-up page or a network error while starting.
      }
      const delay = Math.min(4000, deadline - Date.now());
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    }
    throw new Error('The live backend is still unavailable.');
  })().finally(() => { warming = undefined; });
  return warming;
}

export class ApiError extends Error {
  constructor(readonly problem: ProblemDetail) {
    super(`${problem.title} · ${problem.detail} (${problem.errorCode})`);
  }
}

async function request(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) headers.set('Accept','application/json, application/problem+json');
  if (init?.body) headers.set('Content-Type','application/json');
  if (path !== '/auth/login' && token && !headers.has('Authorization')) headers.set('Authorization','Bearer '+token);
  const signal = AbortSignal.any([scope.signal, ...(init?.signal ? [init.signal] : []), AbortSignal.timeout(90_000)]);
  const response = await fetch(API_BASE+path, {...init, headers, signal});
  if (!response.ok) {
    const problem: ProblemDetail | null = await response.json().catch(() => null);
    if (!signal.aborted && headers.get('Authorization')==='Bearer '+token && response.status===401 && path!=='/auth/login')
      window.dispatchEvent(new Event('session-expired'));
    if (problem?.errorCode) throw new ApiError(problem);
    if (response.status >= 500) throw new Error('The live backend is temporarily unavailable. Try again in a moment.');
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }
  return response;
}
async function fetchJson<T>(path:string, init?:RequestInit): Promise<T> {
  return (await request(path,init)).json();
}
function queryString(query?:object) {
  const params=new URLSearchParams();
  for (const [key,value] of Object.entries(query ?? {}))
    if (value!==undefined) params.set(key,String(value));
  return params.size ? '?'+params : '';
}
export async function allPages<T>(get:(query:PageQuery)=>Promise<PageResponse<T>>) {
  const signal=scope.signal;
  const rows:T[]=[];
  for(let page=0;;page++) {
    signal.throwIfAborted();
    const response=await get({page,size:100});
    rows.push(...response.content);
    if(page+1>=response.totalPages) return rows;
  }
}
export const apiClient = {
  login: (body:LoginRequest) => fetchJson<LoginResponse>('/auth/login',{method:'POST',body:JSON.stringify(body)}),
  streamToken: () => fetchJson<StreamTokenResponse>('/auth/stream-token',{method:'POST'}),
  getActiveSession: (auth: AuthContext) => USE_MOCKS
    ? Promise.resolve(mockEngine.getActiveSession(auth))
    : fetchJson<ActiveSessionResponse>('/driver/active-session'),
  getDriverVehicles: (auth: AuthContext, query?: PageQuery) => USE_MOCKS
    ? Promise.resolve(mockEngine.getDriverVehicles(auth, query))
    : fetchJson<VehiclesResponse>('/driver/vehicles'+queryString(query)),
  async getSites(query?:PageQuery, pendingToken?:string) {
    return USE_MOCKS && !pendingToken ? mockEngine.getSites(query) : fetchJson<SitesResponse>('/sites'+queryString(query),
      pendingToken ? {headers:{Authorization:'Bearer '+pendingToken}} : undefined);
  },
  async getSiteLoad(id:UUID) {
    return USE_MOCKS ? mockEngine.getSiteLoad(id) : fetchJson<Load>(`/sites/${id}/load`);
  },
  async getChargers(query?:ChargersQuery) {
    return USE_MOCKS ? mockEngine.getChargers(query) : fetchJson<ChargersResponse>('/chargers'+queryString(query));
  },
  async getLogs(id:UUID, query?:LogsQuery) {
    return USE_MOCKS ? mockEngine.getLogs(id,query) : fetchJson<LogsResponse>(`/chargers/${id}/logs`+queryString(query));
  },
  async getSessions(auth:AuthContext, query?:SessionsQuery) {
    return USE_MOCKS ? mockEngine.getSessions(auth,query) : fetchJson<SessionsResponse>('/sessions'+queryString(query));
  },
  async getSessionDetail(auth:AuthContext,id:UUID) {
    return USE_MOCKS ? mockEngine.getSessionDetail(auth,id) : fetchJson<SessionDetail>(`/sessions/${id}`);
  },
  async getFleetMatrix(auth:AuthContext,id:UUID,query?:PageQuery) {
    return USE_MOCKS ? mockEngine.getFleetMatrix(auth,id) : fetchJson<MatrixResponse>(`/fleets/${id}/matrix`+queryString(query));
  },
  async getFleetInvoices(auth:AuthContext,id:UUID,query?:PageQuery) {
    return USE_MOCKS ? mockEngine.getFleetInvoices(auth,id) : fetchJson<InvoicesResponse>(`/fleets/${id}/invoices`+queryString(query));
  },
  getPortal: () => fetchJson<Portal>('/portal'),
  async getFleets(auth:AuthContext):Promise<FleetName[]> {
    if(USE_MOCKS) return Object.entries(mockFleets).filter(([id])=>!auth.fleetId || id===auth.fleetId)
      .map(([fleetId,f])=>({fleetId,name:f.name}));
    return fetchJson<FleetName[]>('/fleets');
  },
  async getInvoiceBreakdowns(auth:AuthContext,fleet:FleetName): Promise<InvoiceBreakdown[]> {
    if(USE_MOCKS) return mockEngine.getInvoiceBreakdowns(auth,fleet.fleetId);
    const rows=await fetchJson<Statement[]>(`/fleets/${fleet.fleetId}/statements`);
    return rows.map(row=>({...row,invoiceNumber:fleet.name+' · '+row.cycle,fleetName:fleet.name}));
  },
  getThrottleLimitKw(chargerId: UUID): Decimal | null {
    if (USE_MOCKS) return mockEngine.getThrottleLimitKw(chargerId);
    return null;
  },

  async downloadInvoiceCsv(
    auth: AuthContext,
    fleetId: UUID,
    cycle: Cycle,
  ): Promise<StatementResponse> {
    if (USE_MOCKS) return mockEngine.exportInvoiceCsv(auth, fleetId, cycle);
    const res = await request(`/fleets/${fleetId}/invoices/${cycle}/csv`, { headers: { Accept: 'text/csv, application/problem+json' } });
    return new Uint8Array(await res.arrayBuffer());
  },

  async downloadInvoicePdf(
    auth: AuthContext,
    fleetId: UUID,
    cycle: Cycle,
  ): Promise<StatementResponse> {
    if (USE_MOCKS) return mockEngine.exportInvoicePdf(auth, fleetId, cycle);
    const res = await request(`/fleets/${fleetId}/invoices/${cycle}/pdf`, { headers: { Accept: 'application/pdf, application/problem+json' } });
    return new Uint8Array(await res.arrayBuffer());
  },

  async remoteStart(
    auth: AuthContext,
    chargerId: UUID,
    body: RemoteStartRequest,
  ): Promise<CommandResponse> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.remoteStart(auth, chargerId, body));
    return fetchJson<CommandResponse>(`/chargers/${chargerId}/remote-start`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async remoteStop(
    auth: AuthContext,
    chargerId: UUID,
    body: RemoteStopRequest,
  ): Promise<CommandResponse> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.remoteStop(auth, chargerId, body));
    return fetchJson<CommandResponse>(`/chargers/${chargerId}/remote-stop`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async resetCharger(
    auth: AuthContext,
    chargerId: UUID,
    body: ResetRequest,
  ): Promise<CommandResponse> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.resetCharger(auth, chargerId, body));
    return fetchJson<CommandResponse>(`/chargers/${chargerId}/commands/reset`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async unlockConnector(
    auth: AuthContext,
    chargerId: UUID,
    body: UnlockRequest,
  ): Promise<CommandResponse> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.unlockConnector(auth, chargerId, body));
    return fetchJson<CommandResponse>(`/chargers/${chargerId}/commands/unlock`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async reconcileSession(auth: AuthContext, sessionId: UUID): Promise<SessionDetail> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.reconcileSession(auth, sessionId));
    return fetchJson<SessionDetail>(`/sessions/${sessionId}/reconcile`, {
      method: 'POST',
    });
  },

  async triggerScenario(auth: AuthContext, action: SimulatorScenario): Promise<ScenarioResponse> {
    requireCurrentUser(auth);
    if (USE_MOCKS) return simulate(() => mockEngine.triggerScenario(auth, action));
    return fetchJson<ScenarioResponse>(`/simulator/scenarios/${action}`, {
      method: 'POST',
    });
  },

  subscribeStream(
    auth: AuthContext,
    handlers: {
      onEvent: (event: DepotEvent) => void;
      onStateChange?: (state: 'LIVE' | 'RECONNECTING') => void;
    },
  ): () => void {
    if (USE_MOCKS) {
      handlers.onStateChange?.('LIVE');
      return mockEngine.subscribe(auth, handlers.onEvent);
    }

    // Production SSE ticket-based stream client matching /api/v1/stream?ticket=...
    let closed = false;
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let retryMs = 1000;

    const connect = async () => {
      if (closed) return;
      handlers.onStateChange?.('RECONNECTING');
      try {
        const token = await apiClient.streamToken();
        if (closed) return;
        source = new EventSource(
          `${API_BASE}/stream?ticket=${encodeURIComponent(token.streamToken)}`,
        );
        source.onopen = () => {
          retryMs = 1000;
          handlers.onStateChange?.('LIVE');
        };
        const eventTypes = [
          'CHARGER_STATUS',
          'METER_UPDATE',
          'LOAD_UPDATE',
          'OCPP_FRAME',
          'OPS_ALERT',
        ] as const;
        for (const evType of eventTypes) {
          source.addEventListener(evType, (e: MessageEvent) => {
            try {
              if (closed) return;
              const parsed: unknown = JSON.parse(e.data);
              handlers.onEvent({ event: evType, data: parsed } as DepotEvent);
            } catch {
              // ignore malformed payload
            }
          });
        }
        source.onerror = () => {
          source?.close();
          handlers.onStateChange?.('RECONNECTING');
          if (!closed) {
            timer = setTimeout(connect, retryMs);
            retryMs = Math.min(30_000, retryMs * 2);
          }
        };
      } catch {
        if (!closed) {
          timer = setTimeout(connect, retryMs);
          retryMs = Math.min(30_000, retryMs * 2);
        }
      }
    };

    void connect();

    return () => {
      closed = true;
      clearTimeout(timer);
      source?.close();
    };
  },
};
