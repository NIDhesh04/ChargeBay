import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import React from 'react';
import { cn } from '../lib/cn';

export type ButtonVariant = 'primary' | 'emerald' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'md', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-md font-medium max-w-full select-none text-center leading-tight lg:whitespace-nowrap',
          'transition-all duration-150 active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/80 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0B0D11]',
          size === 'sm' ? 'min-h-11 py-1.5 lg:min-h-7 px-2.5 text-xs' : 'min-h-11 py-1.5 lg:min-h-8 px-3 text-[13px]',
          variant === 'primary' &&
            'bg-[#F3F5F8] text-[#0B0D11] hover:bg-white shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]',
          variant === 'emerald' &&
            'bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 hover:border-emerald-500/55',
          variant === 'secondary' &&
            'bg-[#191F2B] border border-[#2A3344] text-[#F3F5F8] hover:border-[#3E4B63] hover:bg-[#1F2736] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]',
          variant === 'ghost' &&
            'bg-transparent text-[#8B95A7] hover:bg-[#191F2B] hover:text-[#F3F5F8]',
          variant === 'danger' &&
            'bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20 hover:border-red-500/50',
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export type SemanticTone = 'emerald' | 'sky' | 'amber' | 'red' | 'neutral';

export function StatusBadge({
  tone,
  label,
  className,
  showDot = true,
}: {
  tone: SemanticTone;
  label: string;
  className?: string;
  showDot?: boolean;
}) {
  const styles: Record<SemanticTone, { box: string; dot: string }> = {
    emerald: {
      box: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400',
      dot: 'bg-emerald-400',
    },
    sky: {
      box: 'bg-sky-500/10 border-sky-500/25 text-sky-400',
      dot: 'bg-sky-400',
    },
    amber: {
      box: 'bg-amber-500/10 border-amber-500/25 text-amber-400',
      dot: 'bg-amber-400',
    },
    red: {
      box: 'bg-red-500/10 border-red-500/25 text-red-400',
      dot: 'bg-red-400',
    },
    neutral: {
      box: 'bg-[#191F2B] border-[#2A3344] text-[#8B95A7]',
      dot: 'bg-[#8B95A7]',
    },
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap shrink-0',
        styles[tone].box,
        className,
      )}
    >
      {showDot && <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', styles[tone].dot)} />}
      <span>{label}</span>
    </span>
  );
}

export function SlideOverDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  widthClass = 'w-full max-w-[560px]',
  headerRight,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  widthClass?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-40 bg-[#080A0E]/75"
              />
            </Dialog.Overlay>
            <Dialog.Content asChild>
              <motion.aside
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className={cn(
                  'fixed top-0 right-0 z-50 flex h-dvh max-w-full flex-col bg-[#12161E] border-l border-[#232A38]',
                  'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] focus:outline-none',
                  widthClass,
                )}
              >
                <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-[#232A38] shrink-0">
                  <div className="min-w-0">
                    <Dialog.Title className="text-sm font-semibold tracking-[-0.01em] text-[#F3F5F8] break-words sm:truncate">
                      {title}
                    </Dialog.Title>
                    {subtitle && (
                      <Dialog.Description className="text-xs text-[#8B95A7] mt-0.5 break-words sm:truncate">
                        {subtitle}
                      </Dialog.Description>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {headerRight}
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Close drawer"
                        className="size-11 lg:size-7 inline-flex items-center justify-center rounded-md text-[#8B95A7] hover:text-[#F3F5F8] hover:bg-[#191F2B] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400"
                      >
                        <X className="h-4 w-4" strokeWidth={1.5} />
                      </button>
                    </Dialog.Close>
                  </div>
                </div>
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
              </motion.aside>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

export function InfoTooltip({
  content,
  children,
}: {
  content: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Tooltip.Root delayDuration={200}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="z-50 max-w-xs rounded-md bg-[#12161E] border border-[#313B4F] px-2.5 py-1.5 text-xs text-[#F3F5F8] shadow-lg"
        >
          {content}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn('rounded bg-[#191F2B] animate-pulse', className)} />;
}
