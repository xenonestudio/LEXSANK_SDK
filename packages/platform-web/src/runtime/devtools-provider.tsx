// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { MemoryAuditor } from '@lexsank/core-bus';
import { setWebTimeScale } from './use-spring-value.js';

export interface SdkDevToolsState {
  readonly enabled: boolean;
  readonly timeScale: number;
  readonly showFlipOverlay: boolean;
  readonly activeBusCount: number;
  readonly frameBudgetWarnMs: number;
}

const DEFAULT_DEVTOOLS: SdkDevToolsState = {
  enabled: false,
  timeScale: 1,
  showFlipOverlay: false,
  activeBusCount: 0,
  frameBudgetWarnMs: 2.5,
};

const DevToolsContext = createContext<SdkDevToolsState>(DEFAULT_DEVTOOLS);

export interface SdkDevToolsProviderProps {
  readonly enabled?: boolean;
  /** Slow-motion multiplier for KinematicScheduler (e.g. 0.2 = 20% speed) */
  readonly timeScale?: number;
  readonly showFlipOverlay?: boolean;
  readonly frameBudgetWarnMs?: number;
  readonly children: React.ReactNode;
}

/**
 * Lazy-initialized, SSR-safe DevTools provider with zero overhead when disabled.
 */
export function SdkDevToolsProvider({
  enabled = false,
  timeScale = 1,
  showFlipOverlay = false,
  frameBudgetWarnMs = 2.5,
  children,
}: SdkDevToolsProviderProps): React.ReactElement {
  const [activeBusCount, setActiveBusCount] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setWebTimeScale(1);
      return;
    }

    setWebTimeScale(timeScale);
    setActiveBusCount(MemoryAuditor.getActiveBusCount());

    const timer = setInterval(() => {
      setActiveBusCount(MemoryAuditor.getActiveBusCount());
    }, 1000);

    return () => {
      clearInterval(timer);
      setWebTimeScale(1);
    };
  }, [enabled, timeScale]);

  const value = useMemo<SdkDevToolsState>(
    () => ({
      enabled,
      timeScale: enabled ? timeScale : 1,
      showFlipOverlay: enabled && showFlipOverlay,
      activeBusCount: enabled ? activeBusCount : 0,
      frameBudgetWarnMs,
    }),
    [enabled, timeScale, showFlipOverlay, activeBusCount, frameBudgetWarnMs]
  );

  return (
    <DevToolsContext.Provider value={value}>
      <div
        data-sdk-devtools={enabled ? 'true' : undefined}
        data-sdk-debug-flip={enabled && showFlipOverlay ? 'true' : undefined}
      >
        {children}
      </div>
    </DevToolsContext.Provider>
  );
}

export function useSdkDevTools(): SdkDevToolsState {
  return useContext(DevToolsContext);
}
