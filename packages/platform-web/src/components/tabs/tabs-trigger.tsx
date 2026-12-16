// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect } from 'react';
import { SubscriptionScope } from '@lexsank/core-bus';
import { buildTabTriggerSemantics } from '@lexsank/core-a11y';
import { useBusSelector } from '../../runtime/use-bus-selector.js';
import { cn } from '../../utils/cn.js';
import { useTabsContext } from './tabs-state.js';

export function SpatialTabsTrigger({
  value,
  disabled = false,
  children,
  className,
}: {
  readonly value: string;
  readonly disabled?: boolean;
  readonly children: React.ReactNode;
  readonly className?: string;
}): React.ReactElement {
  const ctx = useTabsContext();
  const isSelected = useBusSelector(ctx.bus, (s) => s.selectedId === value);
  const isFocused = useBusSelector(ctx.bus, (s) => s.focusedId === value);

  useEffect(() => {
    const scope = new SubscriptionScope();
    ctx.bus.dispatch({
      type: 'REGISTER_TAB',
      sourceId: value,
      timestamp: performance.now(),
      payload: { id: value, disabled },
    });
    scope.add(() =>
      ctx.bus.dispatch({
        type: 'UNREGISTER_TAB',
        sourceId: value,
        timestamp: performance.now(),
        payload: { id: value },
      })
    );
    return () => scope.dispose();
  }, [ctx.bus, value, disabled]);

  const ariaProps = buildTabTriggerSemantics({
    id: `tab-${value}`,
    panelId: `panel-${value}`,
    isSelected,
    isFocused,
    isDisabled: disabled,
    showFocusRing: isFocused,
  });

  return (
    <button
      ref={(el) => {
        if (el) ctx.triggerRefs.current.set(value, el);
        else ctx.triggerRefs.current.delete(value);
      }}
      id={`tab-${value}`}
      type="button"
      disabled={disabled}
      onClick={() =>
        ctx.bus.dispatch({
          type: 'SELECT_TAB',
          sourceId: value,
          timestamp: performance.now(),
          payload: { id: value },
        })
      }
      {...ariaProps}
      className={cn(
        'relative z-10 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 outline-none sdk-focus-ring',
        isSelected ? 'text-white' : 'text-zinc-400 hover:text-zinc-200',
        disabled && 'opacity-45 cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}

export function SpatialTabsPanel({
  value,
  children,
  className,
}: {
  readonly value: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}): React.ReactElement | null {
  const ctx = useTabsContext();
  const isSelected = useBusSelector(ctx.bus, (s) => s.selectedId === value);
  if (!isSelected) return null;

  return (
    <div
      id={`panel-${value}`}
      role="tabpanel"
      aria-labelledby={`tab-${value}`}
      className={cn('outline-none', className)}
    >
      {children}
    </div>
  );
}
