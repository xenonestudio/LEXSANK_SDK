// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useRef, useState } from 'react';
import { cn } from '../../utils/cn.js';

export interface SpatialSliderProps {
  readonly value: number;
  readonly onValueChange: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly disabled?: boolean;
  readonly showValueBubble?: boolean;
  readonly 'aria-label'?: string;
  readonly className?: string;
}

export function SpatialSlider({
  value,
  onValueChange,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  showValueBubble = false,
  'aria-label': ariaLabel,
  className,
}: SpatialSliderProps): React.ReactElement {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.min(max, Math.max(min, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  const updateFromClientX = (clientX: number): void => {
    const track = trackRef.current;
    if (!track || disabled) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onValueChange(Math.min(max, Math.max(min, snapped)));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onValueChange(Math.min(max, clamped + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onValueChange(Math.max(min, clamped - step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onValueChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onValueChange(max);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-disabled={disabled || undefined}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => {
        if (disabled) return;
        setDragging(true);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (dragging) updateFromClientX(e.clientX);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      className={cn(
        'relative flex h-11 w-full cursor-pointer items-center select-none outline-none sdk-focus-ring rounded-lg',
        disabled && 'opacity-50 cursor-not-allowed pointer-events-none',
        className
      )}
    >
      <div className="relative h-1.5 w-full rounded-full sdk-surface-sunken">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[var(--color-accent-primary)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div
        className={cn(
          'absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_8px_0_oklch(0_0_0/0.4)] transition-[width,height] duration-150',
          dragging ? 'h-[22px] w-[22px]' : 'h-[18px] w-[18px]'
        )}
        style={{ left: `${pct}%` }}
      >
        {showValueBubble && dragging && (
          <span className="absolute -top-8 left-1/2 -translate-x-1/2 rounded-md px-1.5 py-0.5 text-xs text-white sdk-surface-floating sdk-tabular-metric">
            {clamped}
          </span>
        )}
      </div>
    </div>
  );
}
