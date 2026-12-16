// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type {
  ActivationMode,
  FocusableItemDescriptor,
  Orientation,
  RovingFocusConfig,
  SemanticAriaSnapshot,
} from './types.js';

export type { RovingNavigationResult } from './roving-tabindex.js';
export { RovingTabindexEngine } from './roving-tabindex.js';

export type { FocusTrapEntry } from './focus-trap-stack.js';
export { FocusTrapStack } from './focus-trap-stack.js';

export type {
  OverlayTriggerSemanticsInput,
  TabTriggerSemanticsInput,
} from './semantics-bridge.js';
export {
  buildOverlayTriggerSemantics,
  buildTabTriggerSemantics,
} from './semantics-bridge.js';

export type { AccessibilityEnvironment } from './motion-preferences.js';
export { AccessibilityGovernor } from './motion-preferences.js';
