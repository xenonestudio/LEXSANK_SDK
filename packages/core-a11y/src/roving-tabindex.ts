// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { FocusableItemDescriptor, RovingFocusConfig } from './types.js';

export interface RovingNavigationResult {
  readonly nextFocusedId: string | null;
  readonly shouldActivate: boolean;
  readonly handled: boolean;
}

export class RovingTabindexEngine {
  private typeaheadBuffer = '';
  private lastKeyTimestamp = 0;
  private readonly typeaheadTimeoutMs = 650;

  constructor(private readonly config: RovingFocusConfig) {}

  public resetTypeahead(): void {
    this.typeaheadBuffer = '';
    this.lastKeyTimestamp = 0;
  }

  public handleKeyDown(
    key: string,
    items: ReadonlyArray<FocusableItemDescriptor>,
    currentFocusedId: string | null,
    isRtl = false,
    nowMs = performance.now()
  ): RovingNavigationResult {
    const enabledItems = items.filter((item) => !item.disabled);
    if (enabledItems.length === 0) {
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    }

    const currentIndex = enabledItems.findIndex((item) => item.id === currentFocusedId);

    const prevHorizontalKey = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const nextHorizontalKey = isRtl ? 'ArrowLeft' : 'ArrowRight';

    const isHorizontal =
      this.config.orientation === 'horizontal' || this.config.orientation === 'both';
    const isVertical =
      this.config.orientation === 'vertical' || this.config.orientation === 'both';

    let targetIndex: number | null = null;

    if ((isHorizontal && key === nextHorizontalKey) || (isVertical && key === 'ArrowDown')) {
      targetIndex = this.computeNextIndex(currentIndex, 1, enabledItems.length);
    } else if ((isHorizontal && key === prevHorizontalKey) || (isVertical && key === 'ArrowUp')) {
      targetIndex = this.computeNextIndex(currentIndex, -1, enabledItems.length);
    } else if (key === 'Home') {
      targetIndex = 0;
    } else if (key === 'End') {
      targetIndex = enabledItems.length - 1;
    } else if (key === 'Enter' || key === ' ') {
      if (currentFocusedId && enabledItems.some((i) => i.id === currentFocusedId)) {
        return {
          nextFocusedId: currentFocusedId,
          shouldActivate: true,
          handled: true,
        };
      }
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    } else if (this.config.enableTypeahead && key.length === 1 && !/\s/.test(key)) {
      const matched = this.findTypeaheadMatch(key, enabledItems, currentIndex, nowMs);
      if (matched) {
        return {
          nextFocusedId: matched.id,
          shouldActivate: this.config.activationMode === 'automatic',
          handled: true,
        };
      }
    }

    if (targetIndex === null) {
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    }

    const nextItem = enabledItems[targetIndex];
    if (!nextItem) {
      return { nextFocusedId: null, shouldActivate: false, handled: false };
    }

    return {
      nextFocusedId: nextItem.id,
      shouldActivate: this.config.activationMode === 'automatic',
      handled: true,
    };
  }

  private computeNextIndex(currentIndex: number, delta: 1 | -1, total: number): number {
    if (currentIndex === -1) {
      return delta === 1 ? 0 : total - 1;
    }
    const rawNext = currentIndex + delta;
    if (this.config.loop) {
      return (rawNext + total) % total;
    }
    return Math.max(0, Math.min(total - 1, rawNext));
  }

  private findTypeaheadMatch(
    char: string,
    enabledItems: ReadonlyArray<FocusableItemDescriptor>,
    currentIndex: number,
    nowMs: number
  ): FocusableItemDescriptor | null {
    if (nowMs - this.lastKeyTimestamp > this.typeaheadTimeoutMs) {
      this.typeaheadBuffer = '';
    }
    this.lastKeyTimestamp = nowMs;
    this.typeaheadBuffer += char.toLowerCase();

    const startIdx =
      this.typeaheadBuffer.length === 1
        ? currentIndex >= 0
          ? (currentIndex + 1) % enabledItems.length
          : 0
        : currentIndex >= 0
          ? currentIndex
          : 0;

    const ordered = [
      ...enabledItems.slice(startIdx),
      ...enabledItems.slice(0, startIdx),
    ];

    return (
      ordered.find((item) =>
        item.textValue?.trim().toLowerCase().startsWith(this.typeaheadBuffer)
      ) ?? null
    );
  }
}
