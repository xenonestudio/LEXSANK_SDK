// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef } from 'react';
import type { ElevationLevel } from '@lexsank/core-tokens';
import { cn } from '../utils/cn.js';

export interface SpatialSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly elevation?: ElevationLevel;
  readonly interactiveLight?: boolean;
  /** Compact (140px) for buttons/controls, default (240px) for cards and panels */
  readonly lightRadius?: 'compact' | 'default';
  /** Applies 128x128 stochastic micro-grain overlay; defaults to true on translucent Z3-Z5 layers */
  readonly grain?: boolean;
  readonly children: React.ReactNode;
}

const ELEVATION_CLASSES: Readonly<Record<ElevationLevel, string>> = {
  canvas: 'sdk-surface-canvas',
  sunken: 'sdk-surface-sunken',
  raised: 'sdk-surface-raised',
  floating: 'sdk-surface-floating',
  overlay: 'sdk-surface-overlay',
  top: 'sdk-surface-top',
};

const TRANSLUCENT_LEVELS = new Set<ElevationLevel>(['floating', 'overlay', 'top']);

export const SpatialSurface = React.forwardRef<HTMLDivElement, SpatialSurfaceProps>(
  (
    {
      elevation = 'raised',
      interactiveLight = false,
      lightRadius = 'default',
      grain,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const internalRef = useRef<HTMLDivElement | null>(null);
    const hasGrain = grain ?? TRANSLUCENT_LEVELS.has(elevation);

    useEffect(() => {
      if (!interactiveLight) return;
      const node = internalRef.current;
      if (!node) return;

      let rafId: number | null = null;
      const handlePointerMove = (e: PointerEvent): void => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          const rect = node.getBoundingClientRect();
          const x = e.clientX - rect.left;
          const y = e.clientY - rect.top;
          node.style.setProperty('--pointer-x', `${x}px`);
          node.style.setProperty('--pointer-y', `${y}px`);
          rafId = null;
        });
      };

      const clearPointerVars = (e: PointerEvent): void => {
        if (e.pointerType === 'touch') {
          if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          node.style.removeProperty('--pointer-x');
          node.style.removeProperty('--pointer-y');
        }
      };

      node.addEventListener('pointermove', handlePointerMove, { passive: true });
      node.addEventListener('pointerup', clearPointerVars, { passive: true });
      node.addEventListener('pointercancel', clearPointerVars, { passive: true });
      return () => {
        node.removeEventListener('pointermove', handlePointerMove);
        node.removeEventListener('pointerup', clearPointerVars);
        node.removeEventListener('pointercancel', clearPointerVars);
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }, [interactiveLight]);

    const glowClass =
      lightRadius === 'compact'
        ? 'before:pointer-events-none before:absolute before:inset-0 before:opacity-0 hover:before:opacity-100 before:transition-opacity before:duration-300 before:bg-[radial-gradient(140px_circle_at_var(--pointer-x)_var(--pointer-y),oklch(1_0_0/0.09),transparent_80%)]'
        : 'before:pointer-events-none before:absolute before:inset-0 before:opacity-0 hover:before:opacity-100 before:transition-opacity before:duration-300 before:bg-[radial-gradient(240px_circle_at_var(--pointer-x)_var(--pointer-y),oklch(1_0_0/0.09),transparent_80%)]';

    return (
      <div
        ref={(el) => {
          internalRef.current = el;
          if (typeof ref === 'function') ref(el);
          else if (ref) ref.current = el;
        }}
        data-elevation={elevation}
        data-grain={hasGrain ? 'true' : undefined}
        className={cn(
          'relative overflow-hidden rounded-xl transition-colors duration-150',
          ELEVATION_CLASSES[elevation],
          hasGrain && 'sdk-material-grain',
          interactiveLight && glowClass,
          className
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);
SpatialSurface.displayName = 'SpatialSurface';
