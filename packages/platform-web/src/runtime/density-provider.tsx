// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { createContext, useContext, useMemo } from 'react';

export type DensityMode = 'compact' | 'comfortable' | 'spacious';

export interface DensityMetrics {
  readonly mode: DensityMode;
  readonly controlHeightPx: number;
  readonly cardPaddingPx: number;
  readonly gridGapPx: number;
  readonly innerRadiusPx: number;
  readonly outerRadiusPx: number;
}

/**
 * Enforces the Concentric Curvature Law: R_outer = R_inner + Padding.
 */
export function resolveConcentricOuterRadius(innerRadiusPx: number, paddingPx: number): number {
  return innerRadiusPx + paddingPx;
}

export function resolveDensityMetrics(mode: DensityMode): DensityMetrics {
  const innerRadiusPx = 8;
  switch (mode) {
    case 'compact':
      return {
        mode,
        controlHeightPx: 30,
        cardPaddingPx: 12,
        gridGapPx: 8,
        innerRadiusPx,
        outerRadiusPx: resolveConcentricOuterRadius(innerRadiusPx, 12),
      };
    case 'spacious':
      return {
        mode,
        controlHeightPx: 44,
        cardPaddingPx: 24,
        gridGapPx: 20,
        innerRadiusPx,
        outerRadiusPx: resolveConcentricOuterRadius(innerRadiusPx, 24),
      };
    case 'comfortable':
    default:
      return {
        mode: 'comfortable',
        controlHeightPx: 36,
        cardPaddingPx: 16,
        gridGapPx: 16,
        innerRadiusPx,
        outerRadiusPx: resolveConcentricOuterRadius(innerRadiusPx, 16),
      };
  }
}

const DensityContext = createContext<DensityMetrics>(resolveDensityMetrics('comfortable'));

export interface SdkDensityProviderProps {
  readonly mode?: DensityMode;
  readonly children: React.ReactNode;
  readonly className?: string;
}

export function SdkDensityProvider({
  mode = 'comfortable',
  children,
  className,
}: SdkDensityProviderProps): React.ReactElement {
  const metrics = useMemo(() => resolveDensityMetrics(mode), [mode]);
  return (
    <DensityContext.Provider value={metrics}>
      <div data-density={mode} className={className}>
        {children}
      </div>
    </DensityContext.Provider>
  );
}

export function useDensity(): DensityMetrics {
  return useContext(DensityContext);
}
