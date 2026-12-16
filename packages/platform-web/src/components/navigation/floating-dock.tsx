// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef } from 'react';
import { SPRING_PRESETS, stepSpringParticle } from '@lexsank/core-kinematics';
import type { KinematicParticle } from '@lexsank/core-kinematics';
import { getWebScheduler } from '../../runtime/use-spring-value.js';
import { cn } from '../../utils/cn.js';

export interface DockItem {
  readonly id: string;
  readonly label: string;
  readonly icon: React.ReactNode;
  readonly active?: boolean;
  readonly onClick: () => void;
}

export interface FloatingDockProps {
  readonly items: ReadonlyArray<DockItem>;
  /** Set true when a SpatialBottomSheet (Z4) is open to enforce bottom-edge mutual exclusion */
  readonly hidden?: boolean;
  readonly className?: string;
}

export function FloatingDock({
  items,
  hidden = false,
  className,
}: FloatingDockProps): React.ReactElement {
  const dockRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const particlesRef = useRef<KinematicParticle[]>([]);

  if (particlesRef.current.length !== items.length) {
    particlesRef.current = items.map(() => ({
      position: 1,
      velocity: 0,
      target: 1,
      config: SPRING_PRESETS.snappy,
      isAtRest: true,
    }));
  }

  useEffect(() => {
    const dockEl = dockRef.current;
    if (!dockEl) return;

    const scheduler = getWebScheduler();
    let unregister: (() => void) | null = null;

    const frameTask = (_ts: number, dt: number): boolean => {
      let anyActive = false;
      particlesRef.current.forEach((p, idx) => {
        if (!p.isAtRest) {
          stepSpringParticle(p, dt);
          anyActive = true;
        }
        const btn = itemRefs.current[idx];
        if (btn) {
          const sizePx = 40 * p.position;
          btn.style.width = `${sizePx}px`;
          btn.style.height = `${sizePx}px`;
        }
      });
      if (!anyActive) {
        // Scheduler drops the task on `false`; forget the handle so we can re-register later
        unregister = null;
      }
      return anyActive;
    };

    const ensureRunning = (): void => {
      if (unregister === null) {
        unregister = scheduler.register(frameTask);
      }
    };

    const handlePointerMove = (e: PointerEvent): void => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const sigma = 90;

      itemRefs.current.forEach((btn, idx) => {
        const p = particlesRef.current[idx];
        if (!btn || !p) return;
        const rect = btn.getBoundingClientRect();
        const centerX = rect.left + rect.width * 0.5;
        const dist = Math.abs(e.clientX - centerX);
        const gaussian = Math.exp(-(dist * dist) / (2 * sigma * sigma));
        p.target = 1 + gaussian * 0.35;
        p.isAtRest = false;
      });
      ensureRunning();
    };

    const handlePointerLeave = (): void => {
      for (const p of particlesRef.current) {
        p.target = 1;
        p.isAtRest = false;
      }
      ensureRunning();
    };

    dockEl.addEventListener('pointermove', handlePointerMove, { passive: true });
    dockEl.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      dockEl.removeEventListener('pointermove', handlePointerMove);
      dockEl.removeEventListener('pointerleave', handlePointerLeave);
      unregister?.();
      unregister = null;
    };
  }, [items.length]);

  return (
    <nav
      ref={dockRef}
      aria-label="Navegación rápida"
      aria-hidden={hidden || undefined}
      data-hidden={hidden ? 'true' : 'false'}
      style={{
        bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
        transform: hidden ? 'translate(-50%, 120%)' : 'translate(-50%, 0)',
      }}
      className={cn(
        'fixed left-1/2 z-40 flex items-end gap-2 rounded-full px-3 py-2 transition-transform duration-200 will-change-transform sdk-surface-floating sdk-material-grain',
        hidden && 'pointer-events-none',
        className
      )}
    >
      {items.map((item, idx) => (
        <button
          key={item.id}
          ref={(el) => {
            itemRefs.current[idx] = el;
          }}
          type="button"
          aria-label={item.label}
          aria-current={item.active ? 'page' : undefined}
          onClick={item.onClick}
          style={{ width: '40px', height: '40px' }}
          className={cn(
            'relative flex items-center justify-center rounded-full sdk-surface-raised text-zinc-200 hover:text-white transition-colors outline-none sdk-focus-ring',
            item.active && 'ring-1 ring-[var(--color-accent-primary-focus-ring)] text-white'
          )}
        >
          {item.icon}
          {item.active && (
            <span
              aria-hidden="true"
              className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-[var(--color-accent-primary-focus-ring)]"
            />
          )}
        </button>
      ))}
    </nav>
  );
}
