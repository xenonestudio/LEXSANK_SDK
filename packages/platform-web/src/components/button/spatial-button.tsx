// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useRef } from 'react';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';
import { useSpringDriver } from '../../runtime/use-spring-value.js';
import { cn } from '../../utils/cn.js';

export type SpatialButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface SpatialButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: SpatialButtonVariant;
  readonly loading?: boolean;
  /** When true (recommended for critical/danger actions), ignores untrusted synthetic DOM clicks */
  readonly requireTrustedEvent?: boolean;
  readonly children: React.ReactNode;
}

const VARIANT_CLASSES: Readonly<Record<SpatialButtonVariant, string>> = {
  primary:
    'bg-[var(--color-accent-primary)] hover:bg-[var(--color-accent-primary-hover)] active:bg-[var(--color-accent-primary-pressed)] text-white shadow-[inset_0_1px_0_0_oklch(1_0_0/0.28),0_2px_8px_-2px_color-mix(in_oklch,var(--color-accent-primary)_45%,transparent)]',
  secondary:
    'sdk-surface-raised hover:bg-[color-mix(in_oklch,var(--color-surface-raised),white_4%)] text-zinc-100',
  ghost: 'bg-transparent hover:bg-white/[0.06] text-zinc-300 hover:text-white',
  danger:
    'bg-[var(--color-semantic-danger)] hover:bg-[var(--color-semantic-danger-hover)] active:bg-[var(--color-semantic-danger-pressed)] text-white shadow-[inset_0_1px_0_0_oklch(1_0_0/0.22),0_2px_8px_-2px_color-mix(in_oklch,var(--color-semantic-danger)_45%,transparent)]',
};

export const SpatialButton = React.forwardRef<HTMLButtonElement, SpatialButtonProps>(
  (
    {
      variant = 'primary',
      loading = false,
      disabled = false,
      requireTrustedEvent = false,
      className,
      onClick,
      onPointerDown,
      onPointerUp,
      onPointerLeave,
      children,
      ...props
    },
    ref
  ) => {
    const btnRef = useRef<HTMLButtonElement | null>(null);
    const isInactive = disabled || loading;

    const { setTarget } = useSpringDriver(1, SPRING_PRESETS.snappy, (scale) => {
      const el = btnRef.current;
      if (!el) return;
      el.style.transform = scale === 1 ? 'none' : `scale3d(${scale}, ${scale}, 1)`;
    });

    return (
      <button
        ref={(el) => {
          btnRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        type={props.type ?? 'button'}
        disabled={isInactive}
        aria-busy={loading || undefined}
        onClick={(e) => {
          if (requireTrustedEvent && !e.nativeEvent.isTrusted) return;
          onClick?.(e);
        }}
        onPointerDown={(e) => {
          if (!isInactive) setTarget(0.965, SPRING_PRESETS.snappy);
          onPointerDown?.(e);
        }}
        onPointerUp={(e) => {
          setTarget(1, SPRING_PRESETS.snappy);
          onPointerUp?.(e);
        }}
        onPointerLeave={(e) => {
          setTarget(1, SPRING_PRESETS.snappy);
          onPointerLeave?.(e);
        }}
        className={cn(
          'relative inline-flex h-[var(--sdk-control-height,2.25rem)] items-center justify-center gap-2 rounded-lg px-3.5 text-[13px] font-medium select-none outline-none transition-colors duration-150 will-change-transform sdk-focus-ring',
          'after:content-[""] after:absolute after:-inset-y-1.5 after:inset-x-0',
          VARIANT_CLASSES[variant],
          isInactive && 'opacity-50 cursor-not-allowed pointer-events-none',
          className
        )}
        {...props}
      >
        {loading && (
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        )}
        <span>{children}</span>
      </button>
    );
  }
);
SpatialButton.displayName = 'SpatialButton';
