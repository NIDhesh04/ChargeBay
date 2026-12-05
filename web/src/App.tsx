import * as Tooltip from '@radix-ui/react-tooltip';
import { Toaster } from 'sonner';
import { BillingView } from './features/billing/BillingView';
import { FleetMatrixView } from './features/fleet-portal/FleetMatrixView';
import { SessionDrillDownDrawer } from './features/fleet-portal/SessionDrillDownDrawer';
import { SessionsLedgerView } from './features/fleet-portal/SessionsLedgerView';
import { LandingPage } from './features/landing/LandingPage';
import { OcppInspectorDrawer } from './features/ocpp-inspector/OcppInspectorDrawer';
import { OpsDashboardView } from './features/ops-dashboard/OpsDashboardView';
import { ReconcileModal } from './features/ops-dashboard/ReconcileModal';
import { VirtualDepotDrawer } from './features/virtual-depot/VirtualDepotDrawer';
import { AppShell } from './shared/layout/AppShell';
import { ConsoleProvider, useConsole } from './shared/state/ConsoleContext';

function PortalWorkspace() {
  const { showLanding, activeRoute, role } = useConsole();

  if (showLanding) {
    return <LandingPage />;
  }

  return (
    <>
      <AppShell>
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
    </Tooltip.Provider>
  );
}
