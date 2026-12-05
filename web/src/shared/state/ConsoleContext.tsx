import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDepotStream } from '../api/useDepotStream';
import { activate, allPages, USE_MOCKS, DEMO } from '../api/client';
import type { LoginRequest, LoginResponse } from '../api/contracts';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  apiClient,
  GURUGRAM_SITE_ID,
  PERSONAS,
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
  role?: PortalRole;
  siteId?: UUID;
  route?: NavRoute;
}

interface ConsoleContextValue {
  showLanding: boolean;
  demoSession:boolean;
  portal:import('../api/contracts').Portal | undefined;
  fleetNames:Record<string,{name:string}>;
  pauses:Set<string>;
  enterConsole: (options?: EnterConsoleOptions) => void;
  returnToLanding: () => void;
  role: PortalRole;
  auth: AuthContext;
  setRole: (role: PortalRole) => void;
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
  const auth = login ?? PERSONAS[role];
  const cache = useQueryClient();
  const signedIn = !showLanding;
  const enabled = signedIn && login?.role !== 'DRIVER';
  const key=(name:string)=>[auth.userId,name];
  const [demoSession,setDemoSession]=useState(false);
  const livePortal=useQuery({queryKey:key('portal'),enabled:enabled&&!USE_MOCKS,
    queryFn:apiClient.getPortal,refetchInterval:15000}).data;
  const portal=USE_MOCKS ? mockPolicy : livePortal;
  const directory=useQuery({queryKey:key('fleets'),enabled,refetchInterval:60000,queryFn:()=>apiClient.getFleets(auth)}).data;
  const fleets=directory ?? [];
  useEffect(()=>{
    if(directory) for(const name of ['matrix','invoices'])
      void cache.invalidateQueries({queryKey:[auth.userId,name]});
  },[directory,auth.userId,cache]);
  const fleetNames=Object.fromEntries(fleets.map(f=>[f.fleetId,f]));
  const sites=useQuery({queryKey:key('sites'),enabled,queryFn:()=>allPages(apiClient.getSites)}).data ?? [];
  const allChargers=useQuery({queryKey:key('chargers'),enabled,queryFn:()=>allPages(apiClient.getChargers)}).data ?? [];
  const chargers=allChargers.filter(c=>c.siteId===activeSiteId);
  const load=useQuery({queryKey:[...key('load'),activeSiteId],enabled:enabled && !!activeSiteId,
    queryFn:()=>apiClient.getSiteLoad(activeSiteId)}).data ?? null;
  const sessions=useQuery({queryKey:key('sessions'),enabled,
    queryFn:()=>allPages(q=>apiClient.getSessions(auth,q))}).data ?? [];
  const matrixRows=useQuery({queryKey:key('matrix'),enabled:enabled && !!directory,queryFn:async ()=>
    (await Promise.all(fleets.map(id=>allPages(q=>apiClient.getFleetMatrix(auth,id.fleetId,q))))).flat()}).data ?? [];
  const vehicles=matrixRows.map(row=>row.vehicle);
  const invoices=useQuery({queryKey:key('invoices'),enabled:enabled && !!directory,queryFn:async ()=>
    (await Promise.all(fleets.map(id=>apiClient.getInvoiceBreakdowns(auth,id)))).flat()}).data ?? [];
  const received=useQuery<OpsAlert[]>({queryKey:key('alerts'),enabled:false,initialData:[]})
    .data.filter(a=>a.siteId===activeSiteId);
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
  const ocppFrames=useQuery<OcppFrame[]>({queryKey:key('frames'),enabled:false,initialData:[]}).data;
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
      if (login?.role === 'DRIVER') {
        window.history.replaceState(null, '', '/driver');
        return;
      }
      const route = portalRoute(role, requestedRoute());
      if (window.location.pathname !== routes[route]) window.history.replaceState(null, '', routes[route]);
      setActiveRouteState(route);
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [login, role, signedIn]);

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

  async function enterConsole(options?:EnterConsoleOptions) {
    if(!options?.credentials && !DEMO) return;
    const requested=options?.role ?? role;
    const seq=++attempt.current;
    try {
      const result=USE_MOCKS?undefined:await apiClient.login(options?.credentials ?? (import.meta.env.VITE_DEMO==='true' ? {
        email:requested==='CPO_ADMIN'?'admin@example.in':'manager@example.in',password:'example-only'
      } : {email:'',password:''}));
      if(seq!==attempt.current) return;
      const next=result?.role ?? requested;
      if (result?.role === 'DRIVER') {
        activate(result);
        cache.clear();
        window.history.replaceState(null, '', '/driver');
        setLogin(result);
        setShowLanding(false);
        window.scrollTo({top: 0});
        return;
      }
      if (next === 'DRIVER') return;
      // Keep the current dashboard and credentials until the new scope is ready.
      const available=await allPages(q=>apiClient.getSites(q,result?.accessToken));
      if(seq!==attempt.current) return;
      activate(result);
      cache.clear();
      cache.setQueryData([(result ?? PERSONAS[next]).userId,'sites'],available);
      setOcppDrawerOpen(false);
      setVirtualDepotOpen(false);
      setSelectedSessionId(null);
      setReconcileSessionId(null);
      setDemoSession(DEMO && !options?.credentials);
      setLogin(result);
      setRoleState(next);
      setActiveSiteIdState(available.find(s=>s.siteId===(options?.siteId ?? activeSiteId))?.siteId ?? available[0]?.siteId ?? '');
      const route=portalRoute(next, options?.route ?? requestedRoute());
      window.history.replaceState(null, '', routes[route]);
      setActiveRouteState(route);
      setShowLanding(false);
    } catch(error) {
      if(error instanceof Error && error.name!=='AbortError') toast.error(error.message);
    }
  }
  const setRole=(next:PortalRole)=>void enterConsole({role:next});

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

  const value: ConsoleContextValue = {
    showLanding, demoSession, portal, fleetNames, pauses,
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
