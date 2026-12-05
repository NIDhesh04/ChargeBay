import { Car, Shield, Truck } from 'lucide-react';
import { DEMO, DEMO_ACCOUNTS, DEMO_ROLES } from '../api/client';
import { useConsole } from '../state/ConsoleContext';

const icons = { CPO_ADMIN: Shield, FLEET_MANAGER: Truck, DRIVER: Car };

export function RoleSwitcher({ compact = false }: { compact?: boolean }) {
  const { auth, showLanding, setRole } = useConsole();
  if (!DEMO) return null;

  return (
    <div role="group" aria-label="Switch demo role"
      className={`grid gap-1 rounded-lg border border-slate-700 bg-[#080a0e] p-1 text-slate-200 shadow-lg ${compact ? 'grid-cols-1' : 'grid-cols-3'}`}>
      {DEMO_ROLES.map(role => {
        const Icon = icons[role];
        const label = DEMO_ACCOUNTS[role].label;
        const active = !showLanding && auth.role === role;
        return (
          <button key={role} type="button" title={label} aria-label={label} aria-pressed={active}
            onClick={() => setRole(role)}
            className={`flex min-h-11 items-center justify-center gap-1 rounded px-2 text-xs font-medium leading-tight focus-visible:outline focus-visible:outline-emerald-400 ${active ? 'bg-slate-700 text-white' : 'hover:bg-slate-800'}`}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            {!compact && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
