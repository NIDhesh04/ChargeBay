import type { ComponentPropsWithoutRef } from 'react';

type Props = ComponentPropsWithoutRef<'td'> & { label: string; primary?: boolean };

export function RecordCell({ label, primary = false, children, ...props }: Props) {
  return (
    <td {...props} data-primary={primary || undefined}>
      <span className="record-label">{label}</span>
      <div className="record-value">{children}</div>
    </td>
  );
}
