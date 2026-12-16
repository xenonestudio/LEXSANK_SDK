// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { AccessibilityGovernor } from '@lexsank/core-a11y';

const defaultGovernor = new AccessibilityGovernor();
const AccessibilityContext = createContext<AccessibilityGovernor>(defaultGovernor);

export interface AccessibilityProviderProps {
  readonly governor?: AccessibilityGovernor;
  readonly children: React.ReactNode;
}

export function AccessibilityProvider({
  governor: customGovernor,
  children,
}: AccessibilityProviderProps): React.ReactElement {
  const governor = useMemo(() => customGovernor ?? new AccessibilityGovernor(), [customGovernor]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const contrastMq = window.matchMedia('(prefers-contrast: more)');

    governor.updateEnvironment({
      prefersReducedMotion: motionMq.matches,
      prefersHighContrast: contrastMq.matches,
    });

    const onMotionChange = (e: MediaQueryListEvent): void => {
      governor.updateEnvironment({ prefersReducedMotion: e.matches });
    };
    const onContrastChange = (e: MediaQueryListEvent): void => {
      governor.updateEnvironment({ prefersHighContrast: e.matches });
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Tab' || e.key.startsWith('Arrow')) {
        governor.updateEnvironment({ isKeyboardNavigationActive: true });
      }
    };
    const onPointerDown = (): void => {
      governor.updateEnvironment({ isKeyboardNavigationActive: false });
    };

    motionMq.addEventListener('change', onMotionChange);
    contrastMq.addEventListener('change', onContrastChange);
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });

    return () => {
      motionMq.removeEventListener('change', onMotionChange);
      contrastMq.removeEventListener('change', onContrastChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [governor]);

  return <AccessibilityContext.Provider value={governor}>{children}</AccessibilityContext.Provider>;
}

export function useAccessibilityGovernor(): AccessibilityGovernor {
  return useContext(AccessibilityContext);
}
