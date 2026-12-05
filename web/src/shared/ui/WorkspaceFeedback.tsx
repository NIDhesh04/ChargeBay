import { Component, type ReactNode } from 'react';
import { Button, SkeletonBlock } from './Primitives';

export function WorkspaceLoading({ title = 'Loading ChargeBay…' }: { title?: string }) {
  return (
    <section aria-busy="true" className="machined-surface space-y-4 rounded-lg p-4 text-slate-200">
      <h1 role="status" className="text-sm font-semibold">{title}</h1>
      <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map(index => <SkeletonBlock key={index} className="h-24 w-full" />)}
      </div>
    </section>
  );
}

export class WorkspaceBoundary extends Component<
  { children: ReactNode; onClose?: () => void; showFailure?: boolean },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.showFailure === false) return null;
    return (
      <section role="alert" className={`machined-surface space-y-3 rounded-lg p-4 ${this.props.onClose ? 'fixed inset-x-3 bottom-4 z-50 mx-auto max-w-sm shadow-lg' : ''}`}>
        <h1 className="text-base font-semibold">This view couldn’t load</h1>
        <p className="text-sm text-slate-300">Reload ChargeBay to try again.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => window.location.reload()}>Reload ChargeBay</Button>
          {this.props.onClose && <Button onClick={this.props.onClose}>Close</Button>}
        </div>
      </section>
    );
  }
}

export function DashboardDataNotice({ status, retry }: {
  status: 'loading' | 'error' | 'ready';
  retry: () => void;
}) {
  if (status === 'ready') return null;
  return status === 'loading' ? (
    <p role="status" className="mb-4 rounded-md border border-sky-500/30 bg-sky-950/30 px-3 py-2 text-sm text-sky-200">
      Loading dashboard data… You can keep using the navigation.
    </p>
  ) : (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-950/30 px-3 py-2 text-sm text-amber-100">
      <p>Some dashboard data couldn’t load.</p>
      <Button size="sm" onClick={retry}>Retry data</Button>
    </div>
  );
}
