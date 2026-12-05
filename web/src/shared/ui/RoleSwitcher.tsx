import { Car, Shield, Truck } from 'lucide-react';
import { DEMO, DEMO_ACCOUNTS, DEMO_ROLES } from '../api/client';
import { useConsole } from '../state/ConsoleContext';

const icons = { CPO_ADMIN: Shield, FLEET_MANAGER: Truck, DRIVER: Car };

type Layout = 'inline' | 'stacked' | 'icons';

export function RoleSwitcher({ layout = 'inline' }: { layout?: Layout }) {
  const { auth, showLanding, setRole } = useConsole();
  if (!DEMO) return null;

  const iconOnly = layout === 'icons';
  const stacked = layout === 'stacked';

  return (
    <div role="group" aria-label="Switch demo role"
      className={`grid gap-1 rounded-lg border border-slate-700 bg-[#080a0e] p-1 text-slate-200 shadow-lg ${iconOnly ? 'grid-cols-1' : 'grid-cols-3'}`}>
      {DEMO_ROLES.map(role => {
        const Icon = icons[role];
        const label = DEMO_ACCOUNTS[role].label;
        const active = !showLanding && auth.role === role;
        return (
          <button key={role} type="button" title={label} aria-label={label} aria-pressed={active}
            onClick={() => setRole(role)}
            className={`flex min-h-11 min-w-0 items-center justify-center gap-1 rounded text-center text-xs font-medium focus-visible:outline focus-visible:outline-emerald-400 ${stacked ? 'flex-col px-0.5 py-1.5' : 'px-1.5 sm:px-2'} ${active ? 'bg-slate-700 text-white' : 'hover:bg-slate-800'}`}>
            <Icon className="size-3.5 shrink-0 sm:size-4" aria-hidden="true" />
            {!iconOnly && <span className={stacked ? 'flex min-h-7 items-center leading-[14px]' : 'leading-tight'}>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
