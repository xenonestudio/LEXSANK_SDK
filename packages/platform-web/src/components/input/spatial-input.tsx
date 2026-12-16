// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useId } from 'react';
import { cn } from '../../utils/cn.js';

export interface SpatialInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  readonly label?: string;
  readonly leadingIcon?: React.ReactNode;
  readonly suffix?: React.ReactNode;
  readonly error?: string;
  readonly onClear?: () => void;
}

export const SpatialInput = React.forwardRef<HTMLInputElement, SpatialInputProps>(
  (
    {
      id,
      label,
      leadingIcon,
      suffix,
      error,
      disabled = false,
      value,
      onClear,
      className,
      ...props
    },
    ref
  ) => {
    const autoId = useId();
    const inputId = id ?? autoId;
    const errorId = `${inputId}-error`;
    const hasError = typeof error === 'string' && error.length > 0;
    const showClear = Boolean(onClear) && !disabled && typeof value === 'string' && value.length > 0;

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label htmlFor={inputId} className="sdk-type-label text-zinc-200">
            {label}
          </label>
        )}
        <div
          className={cn(
            'relative flex h-[var(--sdk-control-height,2.25rem)] items-center gap-2 rounded-lg px-3 transition-shadow duration-150 sdk-surface-sunken',
            'focus-within:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-accent-primary-focus-ring)_18%,transparent),inset_0_0_0_1px_var(--color-accent-primary-focus-ring)]',
            hasError &&
              'bg-[color-mix(in_oklch,var(--color-semantic-danger)_14%,var(--color-surface-sunken))] shadow-[inset_0_0_0_1px_var(--color-semantic-danger)]',
            disabled && 'opacity-50 pointer-events-none',
            className
          )}
        >
          {leadingIcon && <span className="shrink-0 text-zinc-400">{leadingIcon}</span>}
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            value={value}
            aria-invalid={hasError || undefined}
            aria-describedby={hasError ? errorId : props['aria-describedby']}
            className="w-full min-w-0 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
            {...props}
          />
          {showClear && (
            <button
              type="button"
              aria-label="Clear input"
              onClick={onClear}
              className="shrink-0 rounded px-1 text-xs text-zinc-400 hover:text-white sdk-focus-ring"
            >
              ×
            </button>
          )}
          {suffix && (
            <span className="shrink-0 font-mono text-xs text-zinc-400 select-none">{suffix}</span>
          )}
        </div>
        {hasError && (
          <p id={errorId} role="alert" className="sdk-type-caption text-[var(--color-badge-danger-fg)]">
            {error}
          </p>
        )}
      </div>
    );
  }
);
SpatialInput.displayName = 'SpatialInput';
