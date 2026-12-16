// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React from 'react';
import { cn } from '../../utils/cn.js';

export type CheckedState = boolean | 'indeterminate';

export interface SpatialCheckboxProps {
  readonly checked: CheckedState;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  readonly 'aria-label'?: string;
  readonly className?: string;
}

export function SpatialCheckbox({
  checked,
  onCheckedChange,
  disabled = false,
  'aria-label': ariaLabel,
  className,
}: SpatialCheckboxProps): React.ReactElement {
  const isIndeterminate = checked === 'indeterminate';
  const isActive = checked === true || isIndeterminate;

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={isIndeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onCheckedChange(checked !== true);
      }}
      className={cn(
        'relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] transition-colors duration-150 outline-none sdk-focus-ring',
        'after:content-[""] after:absolute after:-inset-3',
        isActive ? 'bg-[var(--color-accent-primary)] text-white' : 'sdk-surface-sunken',
        disabled && 'opacity-50 cursor-not-allowed pointer-events-none',
        className
      )}
    >
      <svg viewBox="0 0 14 14" className="h-3 w-3" fill="none" aria-hidden="true">
        {isIndeterminate ? (
          <path
            d="M3 7h8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M2.5 7.5L5.5 10.5L11.5 3.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              strokeDasharray: 16,
              strokeDashoffset: checked === true ? 0 : 16,
              transition: 'stroke-dashoffset 140ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        )}
      </svg>
    </button>
  );
}
