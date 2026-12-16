// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { SemanticAriaSnapshot } from './types.js';

export interface TabTriggerSemanticsInput {
  readonly id: string;
  readonly panelId: string;
  readonly isSelected: boolean;
  readonly isFocused: boolean;
  readonly isDisabled: boolean;
  readonly showFocusRing: boolean;
}

export function buildTabTriggerSemantics(input: TabTriggerSemanticsInput): SemanticAriaSnapshot {
  return {
    role: 'tab',
    tabIndex: input.isFocused && !input.isDisabled ? 0 : -1,
    'aria-selected': input.isSelected,
    'aria-controls': input.panelId,
    ...(input.isDisabled ? { 'aria-disabled': true } : {}),
    ...(input.showFocusRing ? { 'data-focus-visible': true } : {}),
  };
}

export interface OverlayTriggerSemanticsInput {
  readonly triggerId: string;
  readonly overlayId: string;
  readonly isOpen: boolean;
  readonly isDisabled: boolean;
  readonly popupType: 'menu' | 'listbox' | 'dialog';
  readonly showFocusRing: boolean;
}

export function buildOverlayTriggerSemantics(
  input: OverlayTriggerSemanticsInput
): SemanticAriaSnapshot {
  return {
    role: 'button',
    tabIndex: input.isDisabled ? -1 : 0,
    'aria-haspopup': input.popupType,
    'aria-expanded': input.isOpen,
    ...(input.isOpen ? { 'aria-controls': input.overlayId } : {}),
    ...(input.isDisabled ? { 'aria-disabled': true } : {}),
    ...(input.showFocusRing ? { 'data-focus-visible': true } : {}),
  };
}
