// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { FocusTrapStack } from '@lexsank/core-a11y';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface FocusTrapPortalProps {
  readonly trapId: string;
  readonly active: boolean;
  readonly containerRef: React.RefObject<HTMLElement | null>;
  readonly onEscapeKeyDown?: () => void;
  readonly mountNode?: Element | null;
  readonly children: React.ReactNode;
}

export function FocusTrapPortal({
  trapId,
  active,
  containerRef,
  onEscapeKeyDown,
  mountNode,
  children,
}: FocusTrapPortalProps): React.ReactPortal | null {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const releaseTrap = FocusTrapStack.push({
      trapId,
      getFocusableNodes: () => {
        const container = containerRef.current;
        if (!container) return [];
        return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      },
      focusNode: (node) => {
        if (node && typeof (node as HTMLElement).focus === 'function') {
          (node as HTMLElement).focus();
        }
      },
      returnFocusTo: previousFocusRef.current,
      ...(onEscapeKeyDown ? { onEscapeKeyDown } : {}),
    });

    const handleGlobalKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (FocusTrapStack.handleEscapeKey(trapId)) {
          e.preventDefault();
        }
      } else if (e.key === 'Tab') {
        if (FocusTrapStack.handleTabNavigation(trapId, document.activeElement, e.shiftKey)) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      releaseTrap();
    };
  }, [active, trapId, containerRef, onEscapeKeyDown]);

  if (typeof document === 'undefined') return null;
  const target = mountNode ?? document.body;
  return createPortal(children, target);
}
