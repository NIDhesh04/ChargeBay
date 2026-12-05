import * as Tooltip from '@radix-ui/react-tooltip';
import { lazy, Suspense, type ReactNode } from 'react';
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
import DriverView from './features/driver/DriverView';
import { DashboardDataNotice, WorkspaceBoundary, WorkspaceLoading } from './shared/ui/WorkspaceFeedback';
import { DemoConnectionBanner } from './shared/ui/DemoConnectionBanner';
import { AppShell } from './shared/layout/AppShell';
import { ConsoleProvider, useConsole } from './shared/state/ConsoleContext';

function PortalWorkspace() {
  const { showLanding, activeRoute, role, auth, dashboardData, refreshAll, selectedSessionId,
    setSelectedSessionId, ocppDrawerOpen, setOcppDrawerOpen, virtualDepotOpen, setVirtualDepotOpen,
    reconcileSessionId, setReconcileSessionId } = useConsole();

  if (showLanding) {
    return <LandingPage />;
  }

  if (auth.role === 'DRIVER') return (
    <div className="mx-auto w-full">
      <WorkspaceBoundary key={auth.userId}><DriverView key={auth.userId} /></WorkspaceBoundary>
    </div>
  );

  return (
    <>
      <AppShell>
        <DemoConnectionBanner />
        <DashboardDataNotice status={dashboardData[activeRoute]} retry={() => void refreshAll()} />
        <WorkspaceBoundary key={auth.userId + ':' + activeRoute}>
          <Suspense fallback={<WorkspaceLoading />}>
            {activeRoute === 'ops' && role === 'CPO_ADMIN' && <OpsDashboardView />}
            {activeRoute === 'fleet' && <FleetMatrixView />}
            {activeRoute === 'sessions' && <SessionsLedgerView />}
            {activeRoute === 'billing' && <BillingView />}
          </Suspense>
        </WorkspaceBoundary>
      </AppShell>

      <WorkspaceOverlay open={!!selectedSessionId} onClose={() => setSelectedSessionId(null)}>
        <SessionDrillDownDrawer />
      </WorkspaceOverlay>
      {role === 'CPO_ADMIN' && <>
        <WorkspaceOverlay open={ocppDrawerOpen} onClose={() => setOcppDrawerOpen(false)}>
          <OcppInspectorDrawer />
        </WorkspaceOverlay>
        <WorkspaceOverlay open={virtualDepotOpen} onClose={() => setVirtualDepotOpen(false)}>
          <VirtualDepotDrawer />
        </WorkspaceOverlay>
        <WorkspaceOverlay open={!!reconcileSessionId} onClose={() => setReconcileSessionId(null)}>
          <ReconcileModal />
        </WorkspaceOverlay>
      </>}
    </>
  );
}

function WorkspaceOverlay({ children, open, onClose }: { children: ReactNode; open: boolean; onClose: () => void }) {
  return (
    <WorkspaceBoundary onClose={onClose} showFailure={open}>
      <Suspense fallback={open ? <OverlayLoading onClose={onClose} /> : null}>{children}</Suspense>
    </WorkspaceBoundary>
  );
}

function OverlayLoading({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-x-3 bottom-4 z-50 mx-auto max-w-sm rounded-lg border border-slate-700 bg-[#12161e] p-4 shadow-lg">
      <p role="status" className="mb-2 text-sm">Loading panel…</p>
      <button type="button" className="min-h-11 text-sm underline" onClick={onClose}>Cancel</button>
    </div>
  );
}

export default function App() {
  return (
    <Tooltip.Provider delayDuration={200}>
      <WorkspaceBoundary>
        <ConsoleProvider>
          <PortalWorkspace />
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
      </WorkspaceBoundary>
    </Tooltip.Provider>
  );
}
