import { Button } from './Primitives';
import { useConsole } from '../state/ConsoleContext';

export function DemoConnectionBanner() {
  const { previewConnection, connectLiveDemo } = useConsole();
  if (!previewConnection) return null;

  return (
    <section className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/30 bg-sky-950/35 p-3 text-sm">
      <div role="status" className="min-w-0">
        <p className="font-semibold text-sky-200">Interactive demo · Simulated data</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
          {previewConnection === 'connecting' && 'Connecting to the live server. You can explore and try controls now.'}
          {previewConnection === 'ready' && 'Live data is ready. Switching replaces your simulated view.'}
          {previewConnection === 'unavailable' && 'Live data couldn’t connect. The simulation is still available.'}
        </p>
      </div>
      {previewConnection !== 'connecting' && (
        <Button size="sm" onClick={connectLiveDemo}>
          {previewConnection === 'ready' ? 'Switch to live' : 'Retry live connection'}
        </Button>
      )}
    </section>
  );
}
