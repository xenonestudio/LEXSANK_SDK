// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useState } from 'react';
import { cn } from '../../utils/cn.js';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface ToastItem {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly tone?: ToastTone;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export interface SpatialToastStackProps {
  readonly toasts: ReadonlyArray<ToastItem>;
  readonly onDismiss: (id: string) => void;
  readonly autoDismissMs?: number;
}

const TONE_ACCENT: Readonly<Record<ToastTone, string>> = {
  neutral: 'bg-[var(--color-accent-primary-focus-ring)]',
  success: 'bg-[var(--color-badge-success-fg)]',
  warning: 'bg-[var(--color-badge-warning-fg)]',
  danger: 'bg-[var(--color-badge-danger-fg)]',
};

export function SpatialToastStack({
  toasts,
  onDismiss,
  autoDismissMs = 4500,
}: SpatialToastStackProps): React.ReactElement | null {
  const [isExpanded, setIsExpanded] = useState(false);
  const visibleToasts = toasts.slice(0, 4);

  useEffect(() => {
    if (isExpanded || visibleToasts.length === 0) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const toast of visibleToasts) {
      // Danger toasts or toasts with actions require explicit user dismissal
      if (toast.tone === 'danger' || toast.actionLabel) continue;
      timers.push(setTimeout(() => onDismiss(toast.id), autoDismissMs));
    }
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [isExpanded, visibleToasts, onDismiss, autoDismissMs]);

  if (visibleToasts.length === 0) return null;

  return (
    <section
      aria-live="polite"
      aria-label="Notificaciones del sistema"
      onMouseEnter={() => setIsExpanded(true)}
      onMouseLeave={() => setIsExpanded(false)}
      onFocus={() => setIsExpanded(true)}
      onBlur={() => setIsExpanded(false)}
      className="fixed bottom-4 right-4 z-50 flex w-full max-w-[380px] flex-col items-end pointer-events-none"
    >
      <div className="relative w-full pointer-events-auto">
        {visibleToasts.map((toast, index) => {
          const scale = isExpanded ? 1 : Math.max(0.84, 1 - index * 0.06);
          const translateY = isExpanded ? -(index * 84) : -(index * 12);
          const opacity = isExpanded ? 1 : Math.max(0.4, 1 - index * 0.22);

          return (
            <div
              key={toast.id}
              role="status"
              data-toast-id={toast.id}
              style={{
                zIndex: 50 - index,
                opacity,
                transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                transition: 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease',
              }}
              className={cn(
                'absolute bottom-0 right-0 w-full rounded-2xl p-4 origin-bottom will-change-transform',
                'sdk-surface-top sdk-material-grain'
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                    TONE_ACCENT[toast.tone ?? 'neutral']
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-white">{toast.title}</p>
                  {toast.description && (
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-zinc-400">
                      {toast.description}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {toast.actionLabel && (
                    <button
                      type="button"
                      onClick={toast.onAction}
                      className="rounded-md px-2 py-1 text-[12px] font-medium text-[var(--color-accent-primary-focus-ring)] hover:bg-white/[0.06] transition-colors sdk-focus-ring"
                    >
                      {toast.actionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Cerrar notificación"
                    onClick={() => onDismiss(toast.id)}
                    className="rounded-md p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white transition-colors sdk-focus-ring"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
