// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React from 'react';
import { SpatialSurface } from '../../primitives/spatial-surface.js';
import type { SpatialSurfaceProps } from '../../primitives/spatial-surface.js';
import { cn } from '../../utils/cn.js';

export type BentoCellSpan = '1x1' | '2x1' | '1x2' | '2x2';

const SPAN_CLASSES: Readonly<Record<BentoCellSpan, string>> = {
  '1x1': '',
  '2x1': 'sdk-bento-2x1',
  '1x2': 'sdk-bento-1x2',
  '2x2': 'sdk-bento-2x2',
};

export interface BentoGridProps extends React.HTMLAttributes<HTMLDivElement> {
  readonly children: React.ReactNode;
}

export function BentoGrid({ className, children, ...props }: BentoGridProps): React.ReactElement {
  return (
    <div className={cn('sdk-bento-grid', className)} {...props}>
      {children}
    </div>
  );
}

export interface BentoCellProps extends Omit<SpatialSurfaceProps, 'elevation'> {
  readonly span?: BentoCellSpan;
}

export const BentoCell = React.forwardRef<HTMLDivElement, BentoCellProps>(
  ({ span = '1x1', interactiveLight = true, className, style, children, ...props }, ref) => (
    <SpatialSurface
      ref={ref}
      elevation="raised"
      interactiveLight={interactiveLight}
      style={{
        padding: 'var(--sdk-card-padding, 1rem)',
        borderRadius: 'var(--sdk-radius-outer, 1.5rem)',
        ...style,
      }}
      className={cn(SPAN_CLASSES[span], className)}
      {...props}
    >
      {children}
    </SpatialSurface>
  )
);
BentoCell.displayName = 'BentoCell';
