// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef } from 'react';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';
import { useSpringDriver } from '../../runtime/use-spring-value.js';
import { cn } from '../../utils/cn.js';

export interface SpatialSwitchProps {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  readonly 'aria-label'?: string;
  readonly className?: string;
}

export function SpatialSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  'aria-label': ariaLabel,
  className,
}: SpatialSwitchProps): React.ReactElement {
  const thumbRef = useRef<HTMLSpanElement | null>(null);

  const { setTarget } = useSpringDriver(checked ? 1 : 0, SPRING_PRESETS.snappy, (progress) => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    thumb.style.transform = `translate3d(${progress * 18}px, 0, 0)`;
  });

  useEffect(() => {
    setTarget(checked ? 1 : 0, SPRING_PRESETS.snappy);
  }, [checked, setTarget]);

  const toggle = (): void => {
    if (!disabled) onCheckedChange(!checked);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={toggle}
      className={cn(
        'relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 outline-none sdk-focus-ring',
        'after:content-[""] after:absolute after:-inset-2.5',
        checked ? 'bg-[var(--color-accent-primary)]' : 'sdk-surface-sunken',
        disabled && 'opacity-50 cursor-not-allowed pointer-events-none',
        className
      )}
    >
      <span
        ref={thumbRef}
        aria-hidden="true"
        className="block h-[18px] w-[18px] rounded-full bg-white shadow-[inset_0_1px_0_0_oklch(1_0_0/0.6),0_1px_3px_0_oklch(0_0_0/0.35)] will-change-transform"
      />
    </button>
  );
}
