// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { FlipTransition, SPRING_PRESETS } from '@lexsank/core-kinematics';
import type { Rect2D } from '@lexsank/core-kinematics';
import { useAccessibilityGovernor } from '../../runtime/a11y-provider.js';
import { useBusSelector } from '../../runtime/use-bus-selector.js';
import { getWebScheduler } from '../../runtime/use-spring-value.js';
import { cn } from '../../utils/cn.js';
import { useTabsContext } from './tabs-state.js';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function SpatialTabsList({
  children,
  className,
}: {
  readonly children: React.ReactNode;
  readonly className?: string;
}): React.ReactElement {
  const ctx = useTabsContext();
  const governor = useAccessibilityGovernor();
  const listRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const prevRectRef = useRef<Rect2D | null>(null);

  const selectedId = useBusSelector(ctx.bus, (s) => s.selectedId);

  const measureTriggerRelative = useCallback(
    (id: string): Rect2D | null => {
      const listEl = listRef.current;
      const triggerEl = ctx.triggerRefs.current.get(id);
      if (!listEl || !triggerEl) return null;

      const listBox = listEl.getBoundingClientRect();
      const trigBox = triggerEl.getBoundingClientRect();
      return {
        x: trigBox.left - listBox.left,
        y: trigBox.top - listBox.top,
        width: trigBox.width,
        height: trigBox.height,
        borderRadius: 8,
      };
    },
    [ctx]
  );

  // FLIP: measure ONCE before paint per selection change (CLS = 0), then play on shared rAF loop
  useIsomorphicLayoutEffect(() => {
    const indicator = indicatorRef.current;
    const nextRect = measureTriggerRelative(selectedId);
    if (!indicator || !nextRect) return;

    indicator.style.width = `${nextRect.width}px`;
    indicator.style.height = `${nextRect.height}px`;
    indicator.style.left = `${nextRect.x}px`;
    indicator.style.top = `${nextRect.y}px`;

    const firstRect = prevRectRef.current;
    prevRectRef.current = nextRect;
    if (!firstRect) return;

    const config = governor.getEnvironment().prefersReducedMotion
      ? SPRING_PRESETS.instant
      : SPRING_PRESETS.snappy;
    const flip = new FlipTransition(firstRect, nextRect, config);

    const unregister = getWebScheduler().register((_ts, dt) => {
      const { transform, done } = flip.step(dt);
      indicator.style.transformOrigin = '0 0';
      indicator.style.transform = done
        ? 'none'
        : `translate3d(${transform.translateX}px, ${transform.translateY}px, 0) scale(${transform.scaleX}, ${transform.scaleY})`;
      return !done;
    });

    return unregister;
  }, [selectedId, measureTriggerRelative, governor]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const snapshot = ctx.bus.getSnapshot();
    const res = ctx.rovingEngine.handleKeyDown(e.key, snapshot.items, snapshot.focusedId);
    if (!res.handled || !res.nextFocusedId) return;

    e.preventDefault();
    ctx.bus.dispatch({
      type: 'FOCUS_TAB',
      sourceId: 'TabsList',
      timestamp: performance.now(),
      payload: { id: res.nextFocusedId },
    });

    ctx.triggerRefs.current.get(res.nextFocusedId)?.focus();

    if (res.shouldActivate) {
      ctx.bus.dispatch({
        type: 'SELECT_TAB',
        sourceId: 'TabsList',
        timestamp: performance.now(),
        payload: { id: res.nextFocusedId },
      });
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      onKeyDown={handleKeyDown}
      className={cn(
        'relative inline-flex items-center gap-1 rounded-xl bg-surface-sunken p-1 border border-white/[0.05]',
        className
      )}
    >
      <div
        ref={indicatorRef}
        data-testid="tabs-flip-indicator"
        aria-hidden="true"
        className="pointer-events-none absolute rounded-lg bg-surface-raised sdk-specular-raised will-change-transform"
      />
      {children}
    </div>
  );
}
