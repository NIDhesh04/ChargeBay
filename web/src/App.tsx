import * as Tooltip from '@radix-ui/react-tooltip';
import { lazy, Suspense } from 'react';
import { Toaster } from 'sonner';
const BillingView = lazy(() => import('./features/billing/BillingView').then(module => ({default: module.BillingView})));
const FleetMatrixView = lazy(() => import('./features/fleet-portal/FleetMatrixView').then(module => ({default: module.FleetMatrixView})));
const SessionDrillDownDrawer = lazy(() => import('./features/fleet-portal/SessionDrillDownDrawer').then(module => ({default: module.SessionDrillDownDrawer})));
const SessionsLedgerView = lazy(() => import('./features/fleet-portal/SessionsLedgerView').then(module => ({default: module.SessionsLedgerView})));
import { LandingPage } from './features/landing/LandingPage';
const OcppInspectorDrawer = lazy(() => import('./features/ocpp-inspector/OcppInspectorDrawer').then(module => ({default: module.OcppInspectorDrawer})));
const OpsDashboardView = lazy(() => import('./features/ops-dashboard/OpsDashboardView').then(module => ({default: module.OpsDashboardView})));
const ReconcileModal = lazy(() => import('./features/ops-dashboard/ReconcileModal').then(module => ({default: module.ReconcileModal})));
const VirtualDepotDrawer = lazy(() => import('./features/virtual-depot/VirtualDepotDrawer').then(module => ({default: module.VirtualDepotDrawer})));
import { DemoConnectionBanner } from './shared/ui/DemoConnectionBanner';
import { AppShell } from './shared/layout/AppShell';
import { ConsoleProvider, useConsole } from './shared/state/ConsoleContext';

const DriverView = lazy(() => import('./features/driver/DriverView'));

function PortalWorkspace() {
  const { showLanding, activeRoute, role, auth } = useConsole();

  if (showLanding) {
    return <LandingPage />;
  }

  if (auth.role === 'DRIVER') return <DriverView key={auth.userId} />;

  return (
    <>
      <AppShell>
        <DemoConnectionBanner />
        {activeRoute === 'ops' && role === 'CPO_ADMIN' && <OpsDashboardView />}
        {activeRoute === 'fleet' && <FleetMatrixView />}
        {activeRoute === 'sessions' && <SessionsLedgerView />}
        {activeRoute === 'billing' && <BillingView />}
      </AppShell>

      {/* Shared Session Telemetry Drill-Down Drawer */}
      <SessionDrillDownDrawer />

      {/* Strictly CPO_ADMIN-Only Overlays (omitted from DOM for FLEET_MANAGER) */}
      {role === 'CPO_ADMIN' && (
        <>
          <OcppInspectorDrawer />
          <VirtualDepotDrawer />
          <ReconcileModal />
        </>
      )}
    </>
  );
}

export default function App() {
  return (
    <Tooltip.Provider delayDuration={200}>
      <ConsoleProvider>
        <Suspense fallback={<div role="status" className="p-6 text-slate-300">Loading ChargeBay…</div>}>
          <PortalWorkspace />
        </Suspense>
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#12161E',
              border: '1px solid #313B4F',
              color: '#F3F5F8',
              fontFamily: 'Inter, sans-serif',
              fontSize: '12px',
            },
          }}
        />
      </ConsoleProvider>
    </Tooltip.Provider>
  );
}
