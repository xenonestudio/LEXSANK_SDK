// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React from 'react';
import { cn } from '../../utils/cn.js';

export interface SpatialSkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly className?: string;
}

/**
 * CLS=0 layout-matched placeholder with GPU-composited specular shimmer.
 */
export function SpatialSkeleton({ className, ...props }: SpatialSkeletonProps): React.ReactElement {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      className={cn(
        'sdk-skeleton-shimmer relative overflow-hidden rounded-lg bg-[var(--color-surface-sunken)]',
        'before:absolute before:inset-0 before:-translate-x-full before:animate-[sdk-shimmer_1.8s_infinite]',
        'before:bg-gradient-to-r before:from-transparent before:via-white/[0.05] before:to-transparent',
        className
      )}
      {...props}
    />
  );
}

export interface SpatialEmptyStateProps {
  readonly icon?: React.ReactNode;
  readonly title: string;
  readonly description: string;
  readonly action?: React.ReactNode;
  readonly className?: string;
}

export function SpatialEmptyState({
  icon,
  title,
  description,
  action,
  className,
}: SpatialEmptyStateProps): React.ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.10] p-8 text-center sdk-surface-sunken',
        className
      )}
    >
      {icon && (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl text-zinc-200 sdk-surface-raised">
          {icon}
        </div>
      )}
      <h3 className="sdk-type-h2 text-white">{title}</h3>
      <p className="mt-1.5 max-w-[38ch] sdk-type-body text-zinc-400">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
