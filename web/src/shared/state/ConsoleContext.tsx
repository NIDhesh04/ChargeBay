import { skipToken, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDepotStream } from '../api/useDepotStream';
import { activate, allPages, hasPreviewChanges, startPreview, USE_MOCKS, DEMO, warmBackend, FLEET_BLUSMART_ID } from '../api/client';
import type { LoginRequest, LoginResponse, Role } from '../api/contracts';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  apiClient,
  GURUGRAM_SITE_ID,
  PERSONAS,
  DEMO_ACCOUNTS,
  type AuthContext,
  type InvoiceBreakdown,
} from '../api/client';
import type {
  Charger,
  DepotEvent,
  Load,
  MatrixRow,
  OcppFrame,
  OpsAlert,
  Session,
  Site,
  UUID,
  Vehicle,
} from '../api/contracts';

export type NavRoute = 'ops' | 'fleet' | 'sessions' | 'billing';
const routes: Record<NavRoute, string> = {ops: '/ops', fleet: '/fleet', sessions: '/sessions', billing: '/billing'};
function requestedRoute(): NavRoute | undefined {
  return (Object.keys(routes) as NavRoute[]).find(route => routes[route] === window.location.pathname);
}
function portalRoute(role: PortalRole, route: NavRoute = 'ops'): NavRoute {
  return role === 'FLEET_MANAGER' && route === 'ops' ? 'fleet' : route;
}
export type PortalRole = 'CPO_ADMIN' | 'FLEET_MANAGER';

interface EnterConsoleOptions {
  credentials?: LoginRequest;
  role?: Role;
  siteId?: UUID;
  route?: NavRoute;
}

const driverPreview: AuthContext = {
  userId: '00000000-0000-4000-8000-000000000005',
  role: 'DRIVER',
  fleetId: FLEET_BLUSMART_ID,
  displayName: 'Asha Singh',
};

type DataStatus = 'loading' | 'error' | 'ready';
function dataStatus(...queries: { isPending: boolean; isError: boolean }[]): DataStatus {
  if (queries.some(query => query.isError)) return 'error';
  return queries.some(query => query.isPending) ? 'loading' : 'ready';
}

interface ConsoleContextValue {
  dashboardData: Record<NavRoute, DataStatus>;
  opsData: { bays: DataStatus; load: DataStatus; sessions: DataStatus };
  showLanding: boolean;
  loginPending: boolean;
  loginError: string;
  cancelLogin: () => void;
  previewConnection: 'connecting' | 'ready' | 'unavailable' | null;
  connectLiveDemo: () => void;
  portal:import('../api/contracts').Portal | undefined;
  fleetNames:Record<string,{name:string}>;
  pauses:Set<string>;
  enterConsole: (options?: EnterConsoleOptions) => void;
  returnToLanding: () => void;
  role: PortalRole;
  auth: AuthContext;
  setRole: (role: Role) => void;
  activeRoute: NavRoute;
  setActiveRoute: (route: NavRoute) => void;
  sites: Site[];
  activeSiteId: UUID;
  setActiveSiteId: (siteId: UUID) => void;
  activeSite: Site | undefined;
  load: Load | null;
  chargers: Charger[];
  allChargers: Charger[];
  sessions: Session[];
  matrixRows: MatrixRow[];
  vehicles: Vehicle[];
  invoices: InvoiceBreakdown[];
  ocppFrames: OcppFrame[];
  alerts: OpsAlert[];
  sseStatus: 'LIVE' | 'RECONNECTING';
  isTransitioning: boolean;
  // Drawers & Modals
  ocppDrawerOpen: boolean;
  setOcppDrawerOpen: (open: boolean) => void;
  ocppFilterChargePointId: string;
  openOcppForCharger: (chargePointId: string) => void;
  clearOcppFrames: () => void;
  virtualDepotOpen: boolean;
  setVirtualDepotOpen: (open: boolean) => void;
  selectedSessionId: UUID | null;
  setSelectedSessionId: (id: UUID | null) => void;
  reconcileSessionId: UUID | null;
  setReconcileSessionId: (id: UUID | null) => void;
  refreshAll: () => Promise<void>;
  scrollToAlerts: () => void;
  alertsAnchorRef: React.RefObject<HTMLDivElement | null>;
}

const mockPolicy:import('../api/contracts').Portal={
  day:'',sites:[],eligible:[],graceMinutes:15,idleRateInr:'2.00',gstComponentPct:9,simulator:true,virtualPoints:[],
  rates:[{slab:'STANDARD',start:'06:00',end:'18:00',rateInr:'13.50'},
    {slab:'PEAK',start:'18:00',end:'22:00',rateInr:'16.00'},
    {slab:'OFF_PEAK',start:'22:00',end:'06:00',rateInr:'11.00'}]
};

const ConsoleContext = createContext<ConsoleContextValue | null>(null);

export function ConsoleProvider({ children }: { children: React.ReactNode }) {
  const [showLanding, setShowLanding] = useState(true);
  const [role, setRoleState] = useState<PortalRole>('CPO_ADMIN');
  const [activeRoute, setActiveRouteState] = useState<NavRoute>('ops');
  const [activeSiteId, setActiveSiteIdState] = useState<UUID>(GURUGRAM_SITE_ID);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const [ocppDrawerOpen, setOcppDrawerOpen] = useState(false);
  const [ocppFilterChargePointId, setOcppFilterChargePointId] = useState('');
  const [virtualDepotOpen, setVirtualDepotOpen] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<UUID | null>(null);
  const [reconcileSessionId, setReconcileSessionId] = useState<UUID | null>(null);

  const alertsAnchorRef = useRef<HTMLDivElement | null>(null);
  const [login,setLogin]=useState<LoginResponse>();
  const [preview, setPreview] = useState<Role>();
  const [previewConnection, setPreviewConnection] = useState<ConsoleContextValue['previewConnection']>(null);
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState('');
  const auth = login ?? (preview === 'DRIVER' ? driverPreview : PERSONAS[role]);
  useEffect(() => {
    if (DEMO) void warmBackend().catch(() => { /* Demo remains available locally. */ });
  }, []);
  const cache = useQueryClient();
  const signedIn = !showLanding;
  const enabled = signedIn && auth.role !== 'DRIVER';
  const key=(name:string)=>[auth.userId,name];
  const livePortal=useQuery({queryKey:key('portal'),enabled:enabled&&!USE_MOCKS,
    queryFn:apiClient.getPortal,refetchInterval:15000}).data;
  const portal=USE_MOCKS ? mockPolicy : livePortal;
  const directoryQuery=useQuery({queryKey:key('fleets'),enabled,refetchInterval:60000,queryFn:()=>apiClient.getFleets(auth)});
  const directory = directoryQuery.data;
  const fleets=directory ?? [];
  useEffect(()=>{
    if(directory) for(const name of ['matrix','invoices'])
      void cache.invalidateQueries({queryKey:[auth.userId,name]});
  },[directory,auth.userId,cache]);
  const fleetNames=Object.fromEntries(fleets.map(f=>[f.fleetId,f]));
  const sites=useQuery({queryKey:key('sites'),enabled,queryFn:()=>allPages(apiClient.getSites)}).data ?? [];
  const chargersQuery=useQuery({queryKey:key('chargers'),enabled,queryFn:()=>allPages(apiClient.getChargers)});
  const allChargers = chargersQuery.data ?? [];
  const chargers=allChargers.filter(c=>c.siteId===activeSiteId);
  const loadQuery=useQuery({queryKey:[...key('load'),activeSiteId],enabled:enabled && !!activeSiteId,
    queryFn:()=>apiClient.getSiteLoad(activeSiteId)});
  const load = loadQuery.data ?? null;
  const sessionsQuery=useQuery({queryKey:key('sessions'),enabled,
    queryFn:()=>allPages(q=>apiClient.getSessions(auth,q))});
  const sessions = sessionsQuery.data ?? [];
  const matrixQuery=useQuery({queryKey:key('matrix'),enabled:enabled && !!directory,queryFn:async ()=>
    (await Promise.all(fleets.map(id=>allPages(q=>apiClient.getFleetMatrix(auth,id.fleetId,q))))).flat()});
  const matrixRows = matrixQuery.data ?? [];
  const vehicles=matrixRows.map(row=>row.vehicle);
  const invoicesQuery=useQuery({queryKey:key('invoices'),enabled:enabled && !!directory,queryFn:async ()=>
    (await Promise.all(fleets.map(id=>apiClient.getInvoiceBreakdowns(auth,id)))).flat()});
  const invoices = invoicesQuery.data ?? [];
  const cachedAlerts=useQuery<OpsAlert[]>({queryKey:key('alerts'),queryFn:skipToken}).data ?? [];
  const received=cachedAlerts.filter(a=>a.siteId===activeSiteId);
  const alerts:OpsAlert[]=[];
  for(const c of chargers) {
    const type=c.status==='OFFLINE'?'OFFLINE':c.status==='FAULTED'||c.errorCode?'FAULT':null;
    if(!type) continue;
    const event=received.find(a=>a.chargerId===c.chargerId&&a.type===type);
    if(type==='OFFLINE'&&!event&&c.uptimePct===null) continue;
    alerts.push(event ?? {alertId:c.chargerId,chargerId:c.chargerId,siteId:activeSiteId,sessionId:null,
      type,severity:'WARNING',createdAt:c.updatedAt,message:c.errorCode ?? c.status});
  }
  for(const s of sessions) if(s.siteId===activeSiteId&&s.status==='ORPHANED')
    alerts.push({alertId:s.sessionId,sessionId:s.sessionId,chargerId:s.chargerId,siteId:s.siteId,
      createdAt:s.updatedAt,severity:'WARNING',type:'ORPHAN_SESSION',
      message:s.vehicle.registration+' · Connector #'+s.connectorNo+' · Awaiting reconciliation'});
  const loads=useQueries({queries:sites.filter(s=>s.siteId!==activeSiteId).map(s=>({
    queryKey:[...key('load'),s.siteId], enabled,queryFn:()=>apiClient.getSiteLoad(s.siteId)
  }))});
  const pauses=new Set([load,...loads.map(q=>q.data)].flatMap(l=>
    l?.pausedConnectors.map(p=>p.chargerId+':'+p.connectorNo) ?? []));
  const ocppFrames=useQuery<OcppFrame[]>({queryKey:key('frames'),queryFn:skipToken}).data ?? [];
  useQuery({queryKey:key('history'),enabled:enabled && role==='CPO_ADMIN' && allChargers.length>0,
    queryFn:async ({signal})=>{
      const pages=await Promise.all(allChargers.map(c=>apiClient.getLogs(c.chargerId,{size:100})));
      if(!signal.aborted) cache.setQueryData<OcppFrame[]>(key('frames'),(live=[])=>{
        const unique=new Map([...pages.flatMap(p=>p.content),...live].map(f=>[f.logId,f]));
        return [...unique.values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,500);
      });
      return true;
    }});
  const sseStatus=useDepotStream(auth,signedIn);
  const refreshAll=useCallback(()=>cache.invalidateQueries({queryKey:[auth.userId]}),[cache,auth]);

  const triggerTransition = useCallback(() => {
    setIsTransitioning(true);
    setTimeout(() => setIsTransitioning(false), 180);
  }, []);

  const setActiveRoute = useCallback(
    (route: NavRoute) => {
      const next = portalRoute(role, route);
      if (window.location.pathname !== routes[next]) window.history.pushState(null, '', routes[next]);
      setActiveRouteState(next);
    },
    [role],
  );

  useEffect(() => {
    if (!signedIn) return;
    const sync = () => {
      if (auth.role === 'DRIVER') {
        window.history.replaceState(null, '', '/driver');
        return;
      }
      const route = portalRoute(role, requestedRoute());
      if (window.location.pathname !== routes[route]) window.history.replaceState(null, '', routes[route]);
      setActiveRouteState(route);
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [auth.role, role, signedIn]);

  const setActiveSiteId = useCallback(
    (siteId: UUID) => {
      if (siteId === activeSiteId) return;
      triggerTransition();
      setActiveSiteIdState(siteId);
    },
    [activeSiteId, triggerTransition],
  );

  const attempt=useRef(0);
  const returnToLanding = useCallback(() => {
    setOcppDrawerOpen(false);
    setVirtualDepotOpen(false);
    setSelectedSessionId(null);
    setReconcileSessionId(null);
    attempt.current++;
    activate();
    cache.clear();
    setLogin(undefined);
    setPreview(undefined);
    setPreviewConnection(null);
    setLoginPending(false);
    setLoginError('');
    setShowLanding(true);
    window.history.replaceState(null, '', '/');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [cache]);

  useEffect(()=>{
    if(!login) return;
    const expire=()=>{returnToLanding(); toast.error('Session expired. Sign in again.');};
    const timer=setTimeout(expire,Math.max(0,Date.parse(login.expiresAt)-Date.now()));
    window.addEventListener('session-expired',expire);
    return ()=>{clearTimeout(timer);window.removeEventListener('session-expired',expire);};
  },[login,returnToLanding]);

  function openWorkspace(next: Role, options: EnterConsoleOptions, available: Site[], result?: LoginResponse, resetScroll = true) {
    cache.clear();
    setOcppDrawerOpen(false);
    setVirtualDepotOpen(false);
    setSelectedSessionId(null);
    setReconcileSessionId(null);
    setLogin(result);
    setPreview(result ? undefined : next);
    setShowLanding(false);
    if (next === 'DRIVER') {
      window.history.replaceState(null, '', '/driver');
    } else {
      const identity = result ?? PERSONAS[next];
      cache.setQueryData([identity.userId, 'sites'], available);
      setRoleState(next);
      setActiveSiteIdState(available.find(site => site.siteId === (options.siteId ?? activeSiteId))?.siteId ?? available[0]?.siteId ?? '');
      const route = portalRoute(next, options.route ?? requestedRoute());
      window.history.replaceState(null, '', routes[route]);
      setActiveRouteState(route);
    }
    if (resetScroll) window.scrollTo({top: 0});
  }

  async function connectDemo(
    next: Role, options: EnterConsoleOptions, seq: number, explicit = false,
  ) {
    setPreviewConnection('connecting');
    try {
      await warmBackend();
      if (seq !== attempt.current) return;
      const result = await apiClient.login({email: DEMO_ACCOUNTS[next].email, password: 'example-only'});
      if (seq !== attempt.current) return;
      if (result.role !== next) throw new Error('Live demo role is misconfigured.');
      const available = next === 'DRIVER' ? [] : await allPages(query => apiClient.getSites(query, result.accessToken));
      if (seq !== attempt.current) return;
      if (!explicit && hasPreviewChanges()) {
        setPreviewConnection('ready');
        return;
      }
      const route = requestedRoute() ?? options.route;
      activate(result);
      setPreviewConnection(null);
      openWorkspace(next, {...options, route}, available, result, false);
    } catch {
      if (seq === attempt.current) setPreviewConnection('unavailable');
    }
  }

  const cancelLogin = () => {
    if (loginPending) attempt.current++;
    setLoginPending(false);
    setLoginError('');
  };

  async function enterConsole(options: EnterConsoleOptions = {}) {
    if (!options.credentials && !DEMO) return;
    const seq = ++attempt.current;
    setLoginError('');
    if (!options.credentials) {
      const next = options.role ?? 'CPO_ADMIN';
      setLoginPending(false);
      startPreview(next === 'DRIVER' ? driverPreview : PERSONAS[next]);
      const available = next === 'DRIVER' ? [] : (await apiClient.getSites()).content;
      if (seq !== attempt.current) return;
      openWorkspace(next, options, available);
      void connectDemo(next, options, seq);
      return;
    }

    setLoginPending(true);
    try {
      const result = await apiClient.login(options.credentials);
      if (seq !== attempt.current) return;
      const available = result.role === 'DRIVER' ? [] :
        await allPages(query => apiClient.getSites(query, result.accessToken));
      if (seq !== attempt.current) return;
      activate(result);
      setPreviewConnection(null);
      openWorkspace(result.role, options, available, result);
    } catch (error) {
      if (seq === attempt.current) {
        setLoginError(error instanceof Error && !['AbortError','TimeoutError','TypeError','SyntaxError'].includes(error.name)
          ? error.message : 'The live server could not be reached. Try again in a moment.');
      }
    } finally {
      if (seq === attempt.current) setLoginPending(false);
    }
  }

  const connectLiveDemo = () => {
    if (preview) void connectDemo(preview, {}, ++attempt.current, true);
  };
  const setRole = (next: Role) => {
    if (DEMO && (showLanding || next !== auth.role)) {
      void enterConsole({ role: next, route: next === 'FLEET_MANAGER' ? 'fleet' : 'ops' });
    }
  };

  const openOcppForCharger = useCallback(
    (chargePointId: string) => {
      if (role !== 'CPO_ADMIN') return;
      setOcppFilterChargePointId(chargePointId);
      setOcppDrawerOpen(true);
    },
    [role],
  );

  const clearOcppFrames = useCallback(() => {
    cache.setQueryData([auth.userId,'frames'],[]);
  }, [auth,cache]);

  const scrollToAlerts = useCallback(() => {
    if (role !== 'CPO_ADMIN') return;
    if (activeRoute !== 'ops') {
      setActiveRoute('ops');
      setTimeout(() => {
        alertsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } else {
      alertsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeRoute, role, setActiveRoute]);

  const activeSite = useMemo(
    () => sites.find((s) => s.siteId === activeSiteId),
    [sites, activeSiteId],
  );

  const dashboardData: ConsoleContextValue['dashboardData'] = {
    ops: dataStatus(chargersQuery, sessionsQuery, ...(activeSiteId ? [loadQuery] : [])),
    fleet: dataStatus(directoryQuery, matrixQuery),
    sessions: dataStatus(sessionsQuery),
    billing: dataStatus(directoryQuery, invoicesQuery),
  };

  const value: ConsoleContextValue = {
    dashboardData,
    opsData: {
      bays: dataStatus(chargersQuery),
      load: activeSiteId ? dataStatus(loadQuery) : 'ready',
      sessions: dataStatus(sessionsQuery),
    },
    showLanding, portal, fleetNames, pauses,
    loginPending, loginError, cancelLogin, previewConnection, connectLiveDemo,
    enterConsole,
    returnToLanding,
    role,
    auth,
    setRole,
    activeRoute,
    setActiveRoute,
    sites,
    activeSiteId,
    setActiveSiteId,
    activeSite,
    load,
    chargers,
    allChargers,
    sessions,
    matrixRows,
    vehicles,
    invoices,
    ocppFrames,
    alerts,
    sseStatus,
    isTransitioning,
    ocppDrawerOpen,
    setOcppDrawerOpen,
    ocppFilterChargePointId,
    openOcppForCharger,
    clearOcppFrames,
    virtualDepotOpen,
    setVirtualDepotOpen,
    selectedSessionId,
    setSelectedSessionId,
    reconcileSessionId,
    setReconcileSessionId,
    refreshAll,
    scrollToAlerts,
    alertsAnchorRef,
  };

  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole(): ConsoleContextValue {
  const ctx = useContext(ConsoleContext);
  if (!ctx) throw new Error('useConsole must be used inside ConsoleProvider');
  return ctx;
}
