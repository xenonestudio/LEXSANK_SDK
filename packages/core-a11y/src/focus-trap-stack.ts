// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

export interface FocusTrapEntry {
  readonly trapId: string;
  /** Returns the ordered list of focusable nodes inside the modal layer */
  readonly getFocusableNodes: () => ReadonlyArray<unknown>;
  /** Focuses a platform-specific node (HTMLElement.focus() or FocusRequester.requestFocus()) */
  readonly focusNode: (node: unknown) => void;
  /** Reference to the node that held focus prior to opening this layer */
  readonly returnFocusTo: unknown | null;
  /** Callback invoked when Escape is pressed on the topmost layer */
  readonly onEscapeKeyDown?: () => void;
}

export class FocusTrapStack {
  private static readonly stack: FocusTrapEntry[] = [];

  public static get depth(): number {
    return this.stack.length;
  }

  public static push(entry: FocusTrapEntry): () => void {
    const existingIdx = this.stack.findIndex((item) => item.trapId === entry.trapId);
    if (existingIdx !== -1) {
      this.stack.splice(existingIdx, 1);
    }

    this.stack.push(entry);

    const nodes = entry.getFocusableNodes();
    if (nodes.length > 0) {
      entry.focusNode(nodes[0]);
    }

    return () => this.remove(entry.trapId);
  }

  public static remove(trapId: string): void {
    const idx = this.stack.findIndex((item) => item.trapId === trapId);
    if (idx === -1) return;

    const isTopMost = idx === this.stack.length - 1;
    const [removed] = this.stack.splice(idx, 1);

    if (isTopMost && removed && removed.returnFocusTo !== null && removed.returnFocusTo !== undefined) {
      removed.focusNode(removed.returnFocusTo);
    }
  }

  public static isTopMost(trapId: string): boolean {
    const top = this.stack[this.stack.length - 1];
    return top !== undefined && top.trapId === trapId;
  }

  /**
   * Intercepts Tab / Shift+Tab on the topmost layer to enforce closed focus cycling.
   * Returns true if the event was consumed by the trap.
   */
  public static handleTabNavigation(
    trapId: string,
    activeNode: unknown,
    shiftKey: boolean
  ): boolean {
    if (!this.isTopMost(trapId)) return false;

    const topTrap = this.stack[this.stack.length - 1];
    if (!topTrap) return false;

    const nodes = topTrap.getFocusableNodes();
    if (nodes.length === 0) return true;

    const firstNode = nodes[0];
    const lastNode = nodes[nodes.length - 1];

    if (shiftKey) {
      if (activeNode === firstNode || !nodes.includes(activeNode)) {
        topTrap.focusNode(lastNode);
        return true;
      }
    } else {
      if (activeNode === lastNode || !nodes.includes(activeNode)) {
        topTrap.focusNode(firstNode);
        return true;
      }
    }

    return false;
  }

  public static handleEscapeKey(trapId: string): boolean {
    if (!this.isTopMost(trapId)) return false;
    const topTrap = this.stack[this.stack.length - 1];
    topTrap?.onEscapeKeyDown?.();
    return true;
  }

  public static resetForTesting(): void {
    this.stack.length = 0;
  }
}
