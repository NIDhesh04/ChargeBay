import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  ReceiptIndianRupee,
  Shield,
  Terminal,
  Truck,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { USE_MOCKS, SITE_SANCTIONED_KW } from '../api/client';
import { cn } from '../lib/cn';
import { formatIstTime, getTodForDate, parseDecimal } from '../lib/formatters';
import { useConsole, type NavRoute, type PortalRole } from '../state/ConsoleContext';
import { Button, InfoTooltip } from '../ui/Primitives';

interface NavItemConfig {
  id: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: 'ops', label: 'Ops Dashboard', icon: LayoutDashboard, adminOnly: true },
  { id: 'fleet', label: 'Fleet Matrix', icon: Truck },
  { id: 'sessions', label: 'Sessions', icon: ListChecks },
  { id: 'billing', label: 'Billing & ToD', icon: ReceiptIndianRupee },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    returnToLanding,
    role,
    auth,
    setRole,
    activeRoute,
    setActiveRoute,
    sites,
    activeSiteId, load, demoSession, portal, fleetNames:FLEET_DIRECTORY,
    setActiveSiteId,
    activeSite,
    ocppFrames,
    alerts,
    sseStatus,
    setOcppDrawerOpen,
    openOcppForCharger,
    setVirtualDepotOpen,
    scrollToAlerts,
  } = useConsole();

  const [collapsed, setCollapsed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const visibleNav = NAV_ITEMS.filter((item) => !(item.adminOnly && role !== 'CPO_ADMIN'));
  const tod = getTodForDate(now,portal?.rates);
  const capacity=(id:string)=>portal?.sites.find(s=>s.siteId===id)?.sanctionedKw ?? (USE_MOCKS?SITE_SANCTIONED_KW[id]:undefined);
  const sanctioned=load?.sanctionedKw ?? capacity(activeSiteId);
  const scopedFleetName = auth.fleetId ? FLEET_DIRECTORY[auth.fleetId]?.name : null;

  const todStyles =
    tod.slab === 'PEAK'
      ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
      : tod.slab === 'OFF_PEAK'
        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
        : 'bg-sky-500/10 border-sky-500/25 text-sky-400';

  return (
    <div className="min-h-screen flex bg-[#0B0D11] text-[#F3F5F8]">
      {/* Collapsible Left Navigation Rail */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 64 : 220 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="shrink-0 sticky top-0 h-screen flex flex-col bg-[#12161E] border-r border-[#232A38] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] z-30 select-none"
      >
        {/* Brand Header + Live SSE indicator */}
        <div className="h-12 px-3 flex items-center justify-between border-b border-[#232A38] shrink-0">
          <button
            type="button"
            onClick={returnToLanding}
            title="Return to ChargeBay overview"
            className="flex items-center gap-2 min-w-0 text-left hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400 rounded"
          >
            <div className="h-7 w-7 rounded-md bg-[#191F2B] border border-[#2A3344] flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M9.2 1.5L3.2 9.1H7.6L6.8 14.5L12.8 6.9H8.4L9.2 1.5Z"
                  stroke="#10B981"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            {!collapsed && (
              <div className="min-w-0 flex flex-col">
                <span className="text-[13px] font-semibold tracking-[-0.015em] text-[#F3F5F8] leading-none truncate">
                  ChargeBay
                </span>
                <div className="flex items-center gap-1.5 mt-1">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full shrink-0',
                      sseStatus === 'LIVE' ? 'bg-emerald-400' : 'bg-amber-400',
                    )}
                  />
                  <span
                    className={cn(
                      'tabular-mono text-[10px] font-medium tracking-wider leading-none',
                      sseStatus === 'LIVE' ? 'text-emerald-400' : 'text-amber-400',
                    )}
                  >
                    {sseStatus === 'LIVE' ? (USE_MOCKS?'MOCK DATA':'LIVE · SSE') : 'RECONNECTING'}
                  </span>
                </div>
              </div>
            )}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse navigation rail"
              className="h-6 w-6 inline-flex items-center justify-center rounded text-[#8B95A7] hover:text-[#F3F5F8] hover:bg-[#191F2B] transition-colors"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          )}
        </div>

        {/* Depot Selector Dropdown */}
        <div className={cn('p-2.5 border-b border-[#232A38] shrink-0', collapsed && 'px-2')}>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Select depot"
                className={cn(
                  'w-full flex items-center justify-between gap-2 rounded-md bg-[#080A0E] border border-[#232A38] hover:border-[#313B4F] transition-colors text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400',
                  collapsed ? 'h-9 justify-center px-0' : 'px-2.5 py-2',
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Building2 className="h-3.5 w-3.5 text-[#8B95A7] shrink-0" strokeWidth={1.5} />
                  {!collapsed && (
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F3F5F8] truncate">
                        {activeSite?.name ?? 'Gurugram Depot 1'}
                      </div>
                      <div className="tabular-mono text-[10px] text-[#8B95A7]">
                        {sanctioned ? Number(sanctioned) : '—'} kW Sanctioned
                      </div>
                    </div>
                  )}
                </div>
                {!collapsed && (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5E687A] shrink-0" strokeWidth={1.5} />
                )}
              </button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                sideOffset={6}
                align="start"
                className="z-50 w-60 rounded-lg bg-[#12161E] border border-[#313B4F] p-1 shadow-xl"
              >
                <div className="px-2 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Select Commercial Depot
                </div>
                {sites.map((site) => {
                  const kw=capacity(site.siteId);
                  const isActive = site.siteId === activeSiteId;
                  return (
                    <DropdownMenu.Item
                      key={site.siteId}
                      onSelect={() => setActiveSiteId(site.siteId)}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md px-2 py-2 text-xs cursor-pointer outline-none transition-colors',
                        isActive
                          ? 'bg-[#191F2B] text-[#F3F5F8]'
                          : 'text-[#8B95A7] hover:bg-[#191F2B] hover:text-[#F3F5F8]',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#F3F5F8] truncate">{site.name}</div>
                        <div className="tabular-mono text-[11px] text-[#8B95A7]">
                          {site.city} · {kw ? Number(kw) : '—'} kW
                        </div>
                      </div>
                      {isActive && <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} />}
                    </DropdownMenu.Item>
                  );
                })}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {/* Primary Navigation */}
        <nav className="flex-1 px-2 py-3 space-y-1 overflow-y-auto" aria-label="Primary navigation">
          {!collapsed && (
            <div className="px-2 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
              Control Views
            </div>
          )}
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            const btn = (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveRoute(item.id)}
                className={cn(
                  'relative w-full flex items-center gap-2.5 rounded-md transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400',
                  collapsed ? 'h-9 justify-center px-0' : 'h-8 px-2.5',
                  isActive
                    ? 'bg-[#191F2B] text-[#F3F5F8] font-medium'
                    : 'text-[#8B95A7] hover:bg-[#191F2B]/60 hover:text-[#F3F5F8]',
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="active-nav-indicator"
                    transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[#F3F5F8]"
                  />
                )}
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                {!collapsed && <span className="text-[13px] truncate">{item.label}</span>}
              </button>
            );

            return collapsed ? (
              <InfoTooltip key={item.id} content={item.label}>
                {btn}
              </InfoTooltip>
            ) : (
              btn
            );
          })}
        </nav>

        {/* Bottom Rail: Collapse expand button (when collapsed) & RBAC Role Switcher */}
        <div className="p-2.5 border-t border-[#232A38] space-y-2.5 shrink-0">
          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              aria-label="Expand navigation rail"
              className="w-full h-8 inline-flex items-center justify-center rounded-md text-[#8B95A7] hover:text-[#F3F5F8] hover:bg-[#191F2B] transition-colors"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}

          {!demoSession ? <span title={auth.displayName} className="text-xs">{collapsed ? auth.displayName[0] : auth.displayName+' · '+role}</span> : collapsed ? (
            <InfoTooltip content={`Role: ${role} (click to switch)`}>
              <button
                type="button"
                onClick={() => setRole(role === 'CPO_ADMIN' ? 'FLEET_MANAGER' : 'CPO_ADMIN')}
                className="w-full h-9 inline-flex items-center justify-center rounded-md bg-[#080A0E] border border-[#232A38] hover:border-[#313B4F] text-[#F3F5F8]"
              >
                {role === 'CPO_ADMIN' ? (
                  <Shield className="h-4 w-4 text-emerald-400" strokeWidth={1.5} />
                ) : (
                  <Truck className="h-4 w-4 text-sky-400" strokeWidth={1.5} />
                )}
              </button>
            </InfoTooltip>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#5E687A]">
                  Demo accounts
                </span>
                <span className="text-[11px] text-[#8B95A7] truncate max-w-[96px]">
                  {auth.displayName.split(' ')[0]}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Switch RBAC role"
                className="grid grid-cols-2 p-0.5 rounded-md bg-[#080A0E] border border-[#232A38]"
              >
                {(['CPO_ADMIN', 'FLEET_MANAGER'] as PortalRole[]).map((targetRole) => {
                  const active = role === targetRole;
                  return (
                    <button
                      key={targetRole}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setRole(targetRole)}
                      className={cn(
                        'relative h-7 rounded text-[11px] font-medium transition-colors z-10 whitespace-nowrap focus-visible:outline-none',
                        active ? 'text-[#F3F5F8]' : 'text-[#5E687A] hover:text-[#8B95A7]',
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="role-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded bg-[#191F2B] border border-[#313B4F] -z-10"
                        />
                      )}
                      {targetRole === 'CPO_ADMIN' ? 'CPO Admin' : 'Fleet Mgr'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </motion.aside>

      {/* Main Column: Slim Top Telemetry Bar + Active View */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-12 px-4 lg:px-5 flex items-center justify-between gap-4 bg-[#12161E] border-b border-[#232A38] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] shrink-0">
          {/* Left: Depot name + sanctioned capacity tag (+ Fleet Scope badge for FLEET_MANAGER) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Cpu className="h-3.5 w-3.5 text-[#5E687A] shrink-0 hidden sm:block" strokeWidth={1.5} />
              <span className="text-[13px] font-semibold tracking-[-0.01em] text-[#F3F5F8] truncate">
                {activeSite?.name ?? 'Gurugram Depot 1'}
              </span>
              <span className="tabular-mono text-[11px] text-[#8B95A7] bg-[#080A0E] border border-[#232A38] rounded px-1.5 py-0.5 whitespace-nowrap shrink-0">
                {sanctioned ? Number(sanctioned) : '—'} kW
              </span>
            </div>

            {role === 'FLEET_MANAGER' && scopedFleetName && (
              <div className="hidden md:flex items-center gap-1.5 pl-2.5 border-l border-[#232A38] min-w-0">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />
                <span className="text-xs text-[#8B95A7] truncate">
                  Scoped: <span className="text-[#F3F5F8] font-medium">{scopedFleetName}</span>
                </span>
              </div>
            )}
          </div>

          {/* Right: IST Clock, ToD Tariff Badge, Alert Trigger, CPO_ADMIN Drawers */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Live IST Clock */}
            <div className="hidden sm:flex items-center gap-1.5 px-2 h-7 rounded-md bg-[#080A0E] border border-[#232A38]">
              <Activity className="h-3 w-3 text-[#5E687A]" strokeWidth={1.5} />
              <span className="tabular-mono text-xs text-[#F3F5F8] whitespace-nowrap">
                {formatIstTime(now)} IST
              </span>
            </div>

            {/* Active ToD Tariff */}
            <InfoTooltip content={`Active Asia/Kolkata ToD window: ${tod.window}`}>
              <div
                className={cn(
                  'hidden md:inline-flex items-center gap-1.5 px-2 h-7 rounded-md border tabular-mono text-[11px] font-medium whitespace-nowrap shrink-0',
                  todStyles,
                )}
              >
                <span>{tod.shortLabel}</span>
                <span className="opacity-60">·</span>
                <span>₹{tod.rateInr}/kWh</span>
              </div>
            </InfoTooltip>

            {/* CPO_ADMIN Only Controls */}
            {role === 'CPO_ADMIN' && (
              <>
                <button
                  type="button"
                  onClick={scrollToAlerts}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2 h-7 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400',
                    alerts.length > 0
                      ? 'bg-red-500/10 border-red-500/35 text-red-400 hover:bg-red-500/20'
                      : 'bg-[#080A0E] border-[#232A38] text-[#8B95A7] hover:border-[#313B4F] hover:text-[#F3F5F8]',
                  )}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                  <span className="tabular-mono">{alerts.length}</span>
                  <span className="hidden xl:inline">{alerts.length === 1 ? 'Alert' : 'Alerts'}</span>
                </button>

                <div className="h-4 w-px bg-[#232A38] hidden sm:block" />

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    openOcppForCharger('');
                    setOcppDrawerOpen(true);
                  }}
                >
                  <Terminal className="h-3.5 w-3.5 text-[#8B95A7]" strokeWidth={1.5} />
                  <span className="hidden lg:inline">OCPP Wire Log</span>
                  <span className="tabular-mono text-[11px] text-[#8B95A7] bg-[#080A0E] border border-[#232A38] rounded px-1 py-0.25">
                    {ocppFrames.length}
                  </span>
                </Button>

                {(portal?.simulator || USE_MOCKS) && <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setVirtualDepotOpen(true)}
                >
                  <FlaskConical className="h-3.5 w-3.5 text-amber-400" strokeWidth={1.5} />
                  <span className="hidden lg:inline">Virtual Depot</span>
                </Button>}
              </>
            )}
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 lg:p-5 max-w-[1680px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
