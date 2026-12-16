// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React from 'react';
import { cn } from '../../utils/cn.js';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface SpatialBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  readonly tone?: BadgeTone;
  readonly pill?: boolean;
  readonly liveDot?: boolean;
  readonly children: React.ReactNode;
}

const TONE_CLASSES: Readonly<Record<BadgeTone, string>> = {
  neutral: 'bg-[var(--color-badge-neutral-bg)] text-[var(--color-badge-neutral-fg)]',
  info: 'bg-[var(--color-badge-info-bg)] text-[var(--color-badge-info-fg)]',
  success: 'bg-[var(--color-badge-success-bg)] text-[var(--color-badge-success-fg)]',
  warning: 'bg-[var(--color-badge-warning-bg)] text-[var(--color-badge-warning-fg)]',
  danger: 'bg-[var(--color-badge-danger-bg)] text-[var(--color-badge-danger-fg)]',
};

export function SpatialBadge({
  tone = 'neutral',
  pill = true,
  liveDot = false,
  className,
  children,
  ...props
}: SpatialBadgeProps): React.ReactElement {
  return (
    <span
      data-tone={tone}
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 px-2 text-xs font-medium leading-none shadow-[inset_0_1px_0_0_oklch(1_0_0/0.08)]',
        pill ? 'rounded-full' : 'rounded-[4px]',
        TONE_CLASSES[tone],
        className
      )}
      {...props}
    >
      {liveDot && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
