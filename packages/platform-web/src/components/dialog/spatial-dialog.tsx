// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef, useState } from 'react';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';
import { FocusTrapPortal } from '../../primitives/focus-trap-portal.js';
import { SpatialSurface } from '../../primitives/spatial-surface.js';
import { useSpringDriver } from '../../runtime/use-spring-value.js';

export interface SpatialDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly children: React.ReactNode;
}

export function SpatialDialog({
  open,
  onOpenChange,
  title,
  children,
}: SpatialDialogProps): React.ReactElement | null {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const [shouldRender, setShouldRender] = useState(open);

  const { setTarget } = useSpringDriver(
    open ? 1 : 0,
    SPRING_PRESETS.spatial,
    (progress) => {
      const backdrop = backdropRef.current;
      const surface = surfaceRef.current;
      if (backdrop) {
        backdrop.style.opacity = `${Math.max(0, Math.min(1, progress))}`;
      }
      if (surface) {
        const scale = 0.94 + 0.06 * progress;
        const translateY = (1 - progress) * 14;
        surface.style.opacity = `${Math.max(0, Math.min(1, progress * 1.15))}`;
        surface.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale})`;
      }
    },
    // Discrete lifecycle event: unmount once, only after the closing spring is at rest
    (finalProgress) => {
      if (!openRef.current && finalProgress <= 0.005) {
        setShouldRender(false);
      }
    }
  );

  useEffect(() => {
    if (open) {
      setShouldRender(true);
      setTarget(1, SPRING_PRESETS.spatial);
    } else {
      setTarget(0, SPRING_PRESETS.snappy);
    }
  }, [open, setTarget]);

  if (!shouldRender) return null;

  return (
    <FocusTrapPortal
      trapId={`dialog-${title}`}
      active={shouldRender && open}
      containerRef={surfaceRef}
      onEscapeKeyDown={() => onOpenChange(false)}
    >
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          ref={backdropRef}
          data-testid="dialog-backdrop"
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm will-change-[opacity]"
        />
        <SpatialSurface
          ref={surfaceRef}
          elevation="overlay"
          interactiveLight
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="z-10 w-full max-w-md p-6 will-change-[transform,opacity]"
        >
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <div className="mt-4">{children}</div>
        </SpatialSurface>
      </div>
    </FocusTrapPortal>
  );
}
