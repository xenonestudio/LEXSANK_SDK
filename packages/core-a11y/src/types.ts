// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export type Orientation = 'horizontal' | 'vertical' | 'both';

export type ActivationMode = 'automatic' | 'manual';

export interface FocusableItemDescriptor {
  readonly id: string;
  readonly disabled: boolean;
  /** Visible text used for character typeahead search */
  readonly textValue?: string;
}

export interface RovingFocusConfig {
  readonly orientation: Orientation;
  readonly activationMode: ActivationMode;
  readonly loop: boolean;
  readonly enableTypeahead: boolean;
}

export interface SemanticAriaSnapshot {
  readonly role: string;
  readonly tabIndex: 0 | -1;
  readonly 'aria-disabled'?: boolean;
  readonly 'aria-selected'?: boolean;
  readonly 'aria-expanded'?: boolean;
  readonly 'aria-checked'?: boolean | 'mixed';
  readonly 'aria-haspopup'?: 'menu' | 'listbox' | 'dialog' | 'true';
  readonly 'aria-controls'?: string;
  readonly 'aria-labelledby'?: string;
  readonly 'aria-activedescendant'?: string;
  readonly 'data-focus-visible'?: boolean;
}
