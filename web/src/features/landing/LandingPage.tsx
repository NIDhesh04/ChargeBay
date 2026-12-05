import { DEMO, DEMO_ACCOUNTS, DEMO_ROLES } from '../../shared/api/client';
import { RoleSwitcher } from '../../shared/ui/RoleSwitcher';
import { useRef as useDialogRef } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Shield,
  Truck,
  Zap,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { GURUGRAM_SITE_ID, MANESAR_SITE_ID } from '../../shared/api/client';
import { cn } from '../../shared/lib/cn';
import { useConsole } from '../../shared/state/ConsoleContext';
import { Button } from '../../shared/ui/Primitives';

const HERO_IMG = '/src/assets/images/hero_ev_depot_1796454749371.jpg';
const SWITCHGEAR_IMG = '/src/assets/images/bento_power_switchgear_1796454749827.jpg';
const LOGISTICS_IMG = '/src/assets/images/bento_fleet_logistics_1796454749948.jpg';

function ResilientImage({
  src,
  alt,
  className,
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center bg-[#080A0E] text-[#8B95A7] p-6 text-center',
          className,
        )}
      >
        <Zap className="h-6 w-6 text-emerald-400 mb-2" strokeWidth={1.5} />
        <span className="text-xs font-medium text-[#F3F5F8]">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LandingPage() {
  const signIn = useDialogRef<HTMLDialogElement>(null);
  const { enterConsole: login, loginPending, loginError, cancelLogin } = useConsole();
  const pending=useDialogRef<Parameters<typeof login>[0]>(undefined);
  const enterConsole:typeof login = options=>{
    if(options?.credentials) login({...pending.current,...options});
    else if(DEMO) login(options);
    else { pending.current=options; signIn.current?.showModal(); }
  };

  // Onboarding request form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [sanctionedKw, setSanctionedKw] = useState('');
  const [persona, setPersona] = useState<'CPO Operator' | 'Commercial Fleet Manager'>(
    'CPO Operator',
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
    if (!name.trim() || !organization.trim()) {
      setFormError('Please enter your name and organization.');
      return;
    }
    if (!emailValid) {
      setFormError('Please enter a valid work email address.');
      return;
    }
    const kwNum = Number(sanctionedKw);
    if (!Number.isFinite(kwNum) || kwNum < 20) {
      setFormError('Please enter a valid sanctioned depot load (at least 20 kW).');
      return;
    }

    setFormError(null);
    setSubmitted(true);

  };

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F3F5F8] flex flex-col">
      {/* Top Bar Contract: 1-row, 3-zone header separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#0B0D11]/95 border-b border-[#232A38]">
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 min-h-16 flex items-center justify-between gap-3 lg:gap-8">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            className="text-[17px] font-semibold tracking-[-0.02em] text-[#F3F5F8] whitespace-nowrap shrink-0"
          >
            ChargeBay
          </a>

          {/* Zone 2: 4 concise single-line text navigation links */}
          <nav
            aria-label="Landing navigation"
            className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#8B95A7]"
          >
            <a
              href="#capabilities"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#architecture"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#deployments"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Deployments
            </a>
            <a
              href="#contact"
              className="hover:text-[#F3F5F8] transition-colors whitespace-nowrap shrink-0"
            >
              Profile preview
            </a>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="shrink-0">
            <Button
              variant="primary"
              size="md"
              onClick={() => signIn.current?.showModal()}
            >
              <span>Open Console</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Button>
          </div>
        </div>
      </header>
      {DEMO && <div className="fixed bottom-3 inset-x-3 z-40 w-fit max-w-[calc(100%_-_1.5rem)]"><RoleSwitcher /></div>}
      <dialog ref={signIn} onClose={() => { pending.current = undefined; cancelLogin(); }} className="m-auto w-[min(26rem,92vw)] max-h-[90dvh] overflow-y-auto rounded-xl border border-[#313B4F] bg-[#12161E] text-white p-6 sm:p-8 backdrop:bg-black/70">
        <form className="grid gap-4" onSubmit={event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          enterConsole({credentials:{email:String(data.get('email')), password:String(data.get('password'))}});
        }}>
          <h2 className="text-xl font-semibold">Sign in to ChargeBay</h2>
          <label>Email <input className="mt-1 block w-full border rounded p-2.5 text-base" type="email" name="email" autoComplete="username" required /></label>
          <label>Password <input className="mt-1 block w-full border rounded p-2.5 text-base" type="password" name="password" autoComplete="current-password" required /></label>
          <Button type="submit" variant="primary" disabled={loginPending}>
            {loginPending ? 'Connecting…' : 'Sign in'}
          </Button>
          {loginPending && <p role="status" className="text-sm text-sky-200">
            Waiting for the live server. If it was idle, startup may take about a minute.
          </p>}
          {loginError && <p role="alert" className="text-sm text-red-300">{loginError}</p>}
          {DEMO && DEMO_ROLES.map(role => (
            <Button key={role} type="button" onClick={() => {
              void login({ role, route: role === 'FLEET_MANAGER' ? 'fleet' : 'ops' });
            }}>Demo · {DEMO_ACCOUNTS[role].label}</Button>
          ))}
          <button type="button" className="min-h-11" onClick={()=>signIn.current?.close()}>Cancel</button>
        </form>
      </dialog>

      <main id="top" className="flex-1">
        {/* Hero Section: Balanced 2-Column Split */}
        <section className="max-w-[1280px] mx-auto px-6 pt-12 pb-14 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Proposition Column */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="text-xs font-medium text-[#8B95A7] flex items-center gap-2">
                <span>Commercial EV Depot Control</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-mono">OCPP 1.6J</span>
                <span aria-hidden="true">·</span>
                <span>India NCR</span>
              </div>

              <h1
                className="font-semibold tracking-[-0.025em] leading-[1.08] text-[#F3F5F8]"
                style={{
                  fontSize: 'clamp(2.25rem, 3.8vw, 3.5rem)',
                  textWrap: 'balance',
                }}
              >
                Industrial charge point operations for 24/7 commercial EV fleets.
              </h1>

              <p className="text-[15px] leading-[1.65] text-[#8B95A7] max-w-[56ch]">
                ChargeBay unifies live OCPP 1.6J bay telemetry, automated transformer load
                curtailment, orphaned session recovery, and Asia/Kolkata Time-of-Day GST billing in
                a single control room engineered for 12-hour depot shifts.
              </p>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <Button
                  variant="primary"
                  size="md"
                  className="h-10 px-5 text-[13px]"
                  onClick={() => enterConsole({ role: 'CPO_ADMIN', route: 'ops' })}
                >
                  <span>Launch Operations Console</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </Button>

                <button
                  type="button"
                  onClick={() => enterConsole({ role: 'FLEET_MANAGER', route: 'fleet' })}
                  className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-[#8B95A7] hover:text-[#F3F5F8] transition-colors whitespace-nowrap"
                >
                  <span>Preview Fleet Manager View</span>
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>

            {/* Right Dominant Hero Visual */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-6 relative rounded-lg overflow-hidden border border-[#232A38] bg-[#12161E] min-h-[300px] lg:min-h-[420px]"
            >
              <ResilientImage
                src={HERO_IMG}
                alt="Commercial electric vehicle fleet charging depot at dusk with 60 kW DC CCS2 fast chargers"
                fallbackTitle="Gurugram Commercial EV Depot · 200 kW Sanctioned Grid"
                className="w-full h-full lg:h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#080A0E]/90 via-[#080A0E]/55 to-transparent px-5 pt-12 pb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-[#F3F5F8]">
                    Gurugram Sector 18 Commercial Depot
                  </div>
                  <div className="tabular-mono text-[11px] text-[#8B95A7] mt-0.5">
                    2× 60 kW DC CCS2 · 3× 22 kW AC Type2 · 200 kW Transformer
                  </div>
                </div>
                <span className="tabular-mono text-[11px] text-emerald-400">
                  Example depot
                </span>
              </div>
            </motion.div>
          </div>

          {/* 4-Column Quantitative Proof Strip */}
          <div className="mt-12 pt-8 border-t border-[#232A38] grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
            <div>
              <div className="tabular-mono text-2xl font-semibold text-[#F3F5F8]">24 hours</div>
              <div className="text-xs text-[#8B95A7] mt-1">
                Trailing 24h weighted depot charger uptime SLA
              </div>
            </div>
            <div>
              <div className="tabular-mono text-2xl font-semibold text-[#F3F5F8]">85% / 75%</div>
              <div className="text-xs text-[#8B95A7] mt-1">
                Automated grid-cap throttle and release hysteresis
              </div>
            </div>
            <div>
              <div className="tabular-mono text-2xl font-semibold text-[#F3F5F8]">500 Frames</div>
              <div className="text-xs text-[#8B95A7] mt-1">
                Live OCPP 1.6J wire buffer with instant fault triage
              </div>
            </div>
            <div>
              <div className="tabular-mono text-2xl font-semibold text-[#F3F5F8]">9% + 9%</div>
              <div className="text-xs text-[#8B95A7] mt-1">
                Automated CGST &amp; SGST split across IST ToD slabs
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Core Capabilities (Asymmetric Bento Grid) */}
        <section id="capabilities" className="border-t border-[#232A38] bg-[#0B0D11]">
          <div className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <div className="text-xs font-medium text-[#8B95A7]">Core Capabilities</div>
              <h2
                className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F3F5F8]"
                style={{ textWrap: 'balance' }}
              >
                Built for grid constraints, unreliable 4G links, and Indian commercial tariffs.
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* 01: Wide Card (col-span-2) */}
              <article className="lg:col-span-2 machined-surface rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-6 p-6 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <div className="tabular-mono text-xs text-[#8B95A7]">01. Load Protection</div>
                    <h3 className="text-lg font-semibold tracking-[-0.015em] text-[#F3F5F8]">
                      Dynamic Load Management &amp; Transformer Curtailment
                    </h3>
                    <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                      Monitors real-time active draw against sanctioned DISCOM transformer capacity
                      (200 kW–300 kW). Crossing the 85% threshold automatically dispatches OCPP{' '}
                      <span className="tabular-mono text-[#F3F5F8]">SetChargingProfile</span> limits
                      to DC fast chargers and queues lower-priority AC bays into{' '}
                      <span className="tabular-mono text-[#F3F5F8]">SuspendedEVSE</span> without
                      triggering idle penalties.
                    </p>
                  </div>
                  <div className="pt-4 border-t border-[#232A38] flex items-center justify-between text-xs tabular-mono">
                    <span className="text-[#8B95A7]">Zero breaker trips across peak shifts</span>
                    <span className="text-emerald-400">75% Release</span>
                  </div>
                </div>
                <div className="md:col-span-6 relative min-h-[220px] border-t md:border-t-0 md:border-l border-[#232A38] bg-[#080A0E]">
                  <ResilientImage
                    src={SWITCHGEAR_IMG}
                    alt="Commercial EV depot electrical distribution and dynamic load management switchgear"
                    fallbackTitle="Dynamic Load Management Switchgear"
                    className="w-full h-full object-cover"
                  />
                </div>
              </article>

              {/* 02: Compact Card (col-span-1) */}
              <article className="lg:col-span-1 machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="tabular-mono text-xs text-[#8B95A7]">02. Protocol Telemetry</div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-[#F3F5F8]">
                    Raw OCPP 1.6J Wire-Log Inspector
                  </h3>
                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    Stream every inbound and outbound JSON frame with millisecond IST timestamps and
                    round-trip latency. Filter by bay ID or error code and open structured hardware
                    remediation playbooks directly on{' '}
                    <span className="tabular-mono text-red-400">GroundFailure</span> or{' '}
                    <span className="tabular-mono text-red-400">CALLERROR</span> frames.
                  </p>
                </div>
                <div className="pt-4 border-t border-[#232A38] space-y-2 tabular-mono text-[11px] text-[#8B95A7]">
                  <div className="flex justify-between">
                    <span>Sample [IN] GGM-DC-01</span>
                    <span className="text-emerald-400">MeterValues · 16 ms</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Sample [OUT] GGM-DC-02</span>
                    <span className="text-amber-400">SetChargingProfile · 14 ms</span>
                  </div>
                </div>
              </article>

              {/* 03: Compact Card (col-span-1) */}
              <article className="lg:col-span-1 machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="tabular-mono text-xs text-[#8B95A7]">03. Fault Recovery</div>
                  <h3 className="text-lg font-semibold tracking-[-0.015em] text-[#F3F5F8]">
                    Orphaned Session Reconciliation
                  </h3>
                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    When 4G cellular modems drop mid-session, ChargeBay detects heartbeat stalls,
                    flags the session as orphaned, and lets operators reconcile energy delivered from
                    the last validated Wh register—locking an auditable GST receipt cleanly.
                  </p>
                </div>
                <div className="pt-4 border-t border-[#232A38] flex items-center justify-between text-xs tabular-mono">
                  <span className="text-[#8B95A7]">Last Valid Wh Settlement</span>
                  <span className="text-sky-400">Meter-based settlement</span>
                </div>
              </article>

              {/* 04: Wide Card (col-span-2) */}
              <article className="lg:col-span-2 machined-surface rounded-lg overflow-hidden grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-6 p-6 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <div className="tabular-mono text-xs text-[#8B95A7]">
                      04. Commercial Settlement
                    </div>
                    <h3 className="text-lg font-semibold tracking-[-0.015em] text-[#F3F5F8]">
                      Indian Time-of-Day Tariffs &amp; GST Invoicing
                    </h3>
                    <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                      Splits charging intervals proportionally across Asia/Kolkata tariff slabs
                      (demo rates · Off-Peak ₹11.00, Standard ₹13.50, Peak ₹16.00/kWh) using fixed-decimal
                      arithmetic, applies 15-minute grace idle policies at ₹2.00/min, and generates
                      downloadable PDF and RFC-4180 CSV statements with 9% CGST + 9% SGST.
                    </p>
                  </div>
                  <div className="pt-4 border-t border-[#232A38] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-mono">
                    <span className="text-emerald-400">22:00–06:00 ₹11.00</span>
                    <span className="text-sky-400">06:00–18:00 ₹13.50</span>
                    <span className="text-amber-400">18:00–22:00 ₹16.00</span>
                  </div>
                </div>
                <div className="md:col-span-6 relative min-h-[220px] border-t md:border-t-0 md:border-l border-[#232A38] bg-[#080A0E]">
                  <ResilientImage
                    src={LOGISTICS_IMG}
                    alt="Evening view of an organized electric commercial logistics charging hub"
                    fallbackTitle="Commercial EV Logistics Charging Hub"
                    className="w-full h-full object-cover"
                  />
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Section 3: Role-Isolated Architecture */}
        <section id="architecture" className="border-t border-[#232A38] bg-[#0E1117]">
          <div className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <div className="text-xs font-medium text-[#8B95A7]">Multi-Tenant RBAC Architecture</div>
              <h2
                className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F3F5F8]"
                style={{ textWrap: 'balance' }}
              >
                One real-time telemetry plane. Two strictly isolated operational views.
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* CPO Admin Panel */}
              <div className="machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Shield className="h-4 w-4 text-emerald-400" strokeWidth={1.5} />
                      <h3 className="text-base font-semibold text-[#F3F5F8]">
                        CPO Admin Control Room
                      </h3>
                    </div>
                    <span className="tabular-mono text-xs text-[#8B95A7]">CPO_ADMIN</span>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    Full operational command over all depots, sanctioned grid thresholds, remote
                    charger actions, protocol diagnostics, and chaos simulation testing.
                  </p>

                  <ul className="space-y-2 text-[13px] text-[#F3F5F8] pt-2 border-t border-[#232A38]">
                    <li className="flex items-center justify-between py-1">
                      <span className="text-[#8B95A7]">Hardware Controls</span>
                      <span className="tabular-mono text-xs">Start · Stop · Soft Reset · Unlock</span>
                    </li>
                    <li className="flex items-center justify-between py-1 border-t border-[#232A38]/60">
                      <span className="text-[#8B95A7]">Diagnostics</span>
                      <span className="tabular-mono text-xs">OCPP Wire Log · Virtual Depot</span>
                    </li>
                    <li className="flex items-center justify-between py-1 border-t border-[#232A38]/60">
                      <span className="text-[#8B95A7]">Settlement</span>
                      <span className="tabular-mono text-xs">All Fleets · Orphan Reconcile</span>
                    </li>
                  </ul>
                </div>

                <div>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => enterConsole({ role: 'CPO_ADMIN', route: 'ops' })}
                  >
                    <span>Enter as CPO Admin</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                </div>
              </div>

              {/* Fleet Manager Panel */}
              <div className="machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Truck className="h-4 w-4 text-sky-400" strokeWidth={1.5} />
                      <h3 className="text-base font-semibold text-[#F3F5F8]">
                        Commercial Fleet Portal
                      </h3>
                    </div>
                    <span className="tabular-mono text-xs text-[#8B95A7]">FLEET_MANAGER</span>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    Strictly scoped to a single fleet account (e.g. Gurugram Transit).
                    Removes all cross-tenant vehicles, hardware reset tools, and raw wire logs from
                    the DOM.
                  </p>

                  <ul className="space-y-2 text-[13px] text-[#F3F5F8] pt-2 border-t border-[#232A38]">
                    <li className="flex items-center justify-between py-1">
                      <span className="text-[#8B95A7]">Fleet Telemetry</span>
                      <span className="tabular-mono text-xs">Vehicle Matrix · Dual-Axis SoC Curve</span>
                    </li>
                    <li className="flex items-center justify-between py-1 border-t border-[#232A38]/60">
                      <span className="text-[#8B95A7]">Tenant Isolation</span>
                      <span className="tabular-mono text-xs">Own Fleet Sessions &amp; Drivers Only</span>
                    </li>
                    <li className="flex items-center justify-between py-1 border-t border-[#232A38]/60">
                      <span className="text-[#8B95A7]">Billing Statements</span>
                      <span className="tabular-mono text-xs">Monthly GST PDF &amp; RFC-4180 CSV</span>
                    </li>
                  </ul>
                </div>

                <div>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => enterConsole({ role: 'FLEET_MANAGER', route: 'fleet' })}
                  >
                    <span>Enter as Fleet Manager</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Live NCR Depot Deployments (Proof of Impact) */}
        <section id="deployments" className="border-t border-[#232A38] bg-[#0B0D11]">
          <div className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <div className="text-xs font-medium text-[#8B95A7]">Active NCR Depots</div>
              <h2
                className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F3F5F8]"
                style={{ textWrap: 'balance' }}
              >
                Example configurations from the NCR demo. Sign in for current telemetry.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Gurugram Depot 1 */}
              <div className="machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
                      <h3 className="text-base font-semibold text-[#F3F5F8]">Gurugram Depot 1</h3>
                    </div>
                    <span className="tabular-mono text-xs text-emerald-400">200 kW Sanctioned</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    High-turnaround urban hub servicing Gurugram Transit and Manesar Freight
                    NCR across two 60 kW DC CCS2 fast chargers and three 22 kW AC Type2 bays.
                  </p>
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#232A38]">
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">5 Bays</div>
                      <div className="text-[11px] text-[#8B95A7]">2 DC · 3 AC</div>
                    </div>
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">170 kW</div>
                      <div className="text-[11px] text-[#8B95A7]">85% Cap Trigger</div>
                    </div>
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">24 hours</div>
                      <div className="text-[11px] text-[#8B95A7]">Uptime window</div>
                    </div>
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      enterConsole({
                        role: 'CPO_ADMIN',
                        siteId: GURUGRAM_SITE_ID,
                        route: 'ops',
                      })
                    }
                    className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[#F3F5F8] hover:text-emerald-400 transition-colors"
                  >
                    <span>Open Gurugram example</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {/* Manesar Logistics Hub */}
              <div className="machined-surface rounded-lg p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#8B95A7]" strokeWidth={1.5} />
                      <h3 className="text-base font-semibold text-[#F3F5F8]">
                        Manesar Logistics Hub
                      </h3>
                    </div>
                    <span className="tabular-mono text-xs text-sky-400">300 kW Sanctioned</span>
                  </div>
                  <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                    Manesar Freight demo depot with one 60 kW DC charger and one 22 kW AC charger.
                  </p>
                  <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#232A38]">
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">2 Bays</div>
                      <div className="text-[11px] text-[#8B95A7]">1 DC · 1 AC</div>
                    </div>
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">255 kW</div>
                      <div className="text-[11px] text-[#8B95A7]">85% Cap Trigger</div>
                    </div>
                    <div>
                      <div className="tabular-mono text-base font-semibold text-[#F3F5F8]">24 hours</div>
                      <div className="text-[11px] text-[#8B95A7]">Uptime window</div>
                    </div>
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      enterConsole({
                        role: 'CPO_ADMIN',
                        siteId: MANESAR_SITE_ID,
                        route: 'ops',
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F3F5F8] hover:text-sky-400 transition-colors"
                  >
                    <span>Open Manesar example</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Interactive Depot Onboarding Request */}
        <section id="contact" className="border-t border-[#232A38] bg-[#0E1117]">
          <div className="max-w-[1280px] mx-auto px-6 py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5 space-y-3">
                <div className="text-xs font-medium text-[#8B95A7]">Depot Onboarding</div>
                <h2
                  className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#F3F5F8]"
                  style={{ textWrap: 'balance' }}
                >
                  Preview a depot profile
                </h2>
                <p className="text-[13px] leading-relaxed text-[#8B95A7]">
                  This local preview keeps your entries on this page. Nothing is submitted or saved.
                </p>
                <div className="pt-3 text-xs text-[#8B95A7] space-y-1.5 tabular-mono">
                  <div>Protocol · OCPP 1.6J</div>
                  <div>Settlement Region · Asia/Kolkata (IST) · INR GST Ready</div>
                </div>
              </div>

              <div className="lg:col-span-7 machined-surface rounded-lg p-6">
                {submitted ? (
                  <div className="py-8 text-center space-y-3">
                    <CheckCircle2
                      className="h-8 w-8 text-emerald-400 mx-auto"
                      strokeWidth={1.5}
                    />
                    <h3 className="text-base font-semibold text-[#F3F5F8]">
                      Profile preview · {organization}
                    </h3>
                    <p className="text-xs text-[#8B95A7] max-w-md mx-auto">
                      {name} · {email} · {persona} · {sanctionedKw} kW
                    </p>
                    <div className="pt-2 flex items-center justify-center gap-3">
                      <Button
                        variant="primary"
                        size="md"
                        onClick={() => enterConsole({ role: 'CPO_ADMIN', route: 'ops' })}
                      >
                        <span>Launch Operations Console</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="md"
                        onClick={() => {
                          setSubmitted(false);
                          setName('');
                          setEmail('');
                          setOrganization('');
                        }}
                      >
                        Edit profile
                      </Button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="cb-name"
                          className="block text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]"
                        >
                          Full Name
                        </label>
                        <input
                          id="cb-name"
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Rohan Kulkarni"
                          className="w-full min-h-11 px-3 rounded-md bg-[#080A0E] border border-[#232A38] text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F] focus:ring-1 focus:ring-sky-400/60"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="cb-email"
                          className="block text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]"
                        >
                          Work Email
                        </label>
                        <input
                          id="cb-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="ops@fleet-ncr.in"
                          className="w-full min-h-11 px-3 rounded-md bg-[#080A0E] border border-[#232A38] text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F] focus:ring-1 focus:ring-sky-400/60"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="cb-org"
                          className="block text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]"
                        >
                          Operator / Fleet Name
                        </label>
                        <input
                          id="cb-org"
                          type="text"
                          value={organization}
                          onChange={(e) => setOrganization(e.target.value)}
                          placeholder="NCR Commercial Mobility Pvt. Ltd."
                          className="w-full min-h-11 px-3 rounded-md bg-[#080A0E] border border-[#232A38] text-xs text-[#F3F5F8] placeholder:text-[#5E687A] focus:outline-none focus:border-[#313B4F] focus:ring-1 focus:ring-sky-400/60"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="cb-kw"
                          className="block text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]"
                        >
                          Sanctioned Depot Load (kW)
                        </label>
                        <input
                          id="cb-kw"
                          type="number"
                          min={20}
                          max={5000}
                          value={sanctionedKw}
                          onChange={(e) => setSanctionedKw(e.target.value)}
                          className="w-full min-h-11 px-3 rounded-md bg-[#080A0E] border border-[#232A38] tabular-mono text-xs text-[#F3F5F8] focus:outline-none focus:border-[#313B4F] focus:ring-1 focus:ring-sky-400/60"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium uppercase tracking-wider text-[#8B95A7]">
                        Primary Role
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {(['CPO Operator', 'Commercial Fleet Manager'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setPersona(opt)}
                            className={cn(
                              'min-h-11 px-3 rounded-md border text-xs font-medium transition-colors text-left',
                              persona === opt
                                ? 'bg-[#191F2B] border-[#3E4B63] text-[#F3F5F8]'
                                : 'bg-[#080A0E] border-[#232A38] text-[#8B95A7] hover:text-[#F3F5F8]',
                            )}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {formError && (
                      <div className="rounded bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400">
                        {formError}
                      </div>
                    )}

                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[11px] text-[#5E687A]">
                        Local preview only
                      </span>
                      <Button type="submit" variant="primary" size="md">
                        Preview profile
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className={`border-t border-[#232A38] bg-[#0B0D11] ${DEMO ? 'pb-20' : ''}`}>
        <div className="max-w-[1280px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#8B95A7]">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-[#F3F5F8]">ChargeBay</span>
            <span aria-hidden="true">·</span>
            <span>Gurugram · Manesar · Asia/Kolkata (IST)</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#capabilities" className="hover:text-[#F3F5F8] transition-colors">
              Capabilities
            </a>
            <a href="#architecture" className="hover:text-[#F3F5F8] transition-colors">
              Architecture
            </a>
            <a href="#deployments" className="hover:text-[#F3F5F8] transition-colors">
              Deployments
            </a>
            <button
              type="button"
              onClick={() => enterConsole({ role: 'CPO_ADMIN', route: 'ops' })}
              className="min-h-11 text-[#F3F5F8] hover:text-emerald-400 transition-colors font-medium"
            >
              Open Operations Console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
