// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { Window } from 'happy-dom';

export interface DomTestHarness {
  readonly window: Window;
  readonly container: HTMLDivElement;
  readonly flushRaf: (timestampMs?: number) => void;
  readonly cleanup: () => void;
}

export function createDomHarness(): DomTestHarness {
  const win = new Window({ url: 'http://localhost/' });
  let nextRafId = 1;
  const rafQueue = new Map<number, FrameRequestCallback>();

  const requestAnimationFrame = (cb: FrameRequestCallback): number => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  const cancelAnimationFrame = (id: number): void => {
    rafQueue.delete(id);
  };

  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    HTMLDivElement: win.HTMLDivElement,
    HTMLButtonElement: win.HTMLButtonElement,
    Node: win.Node,
    Element: win.Element,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
    KeyboardEvent: win.KeyboardEvent,
    PointerEvent: win.PointerEvent ?? win.MouseEvent,
    requestAnimationFrame,
    cancelAnimationFrame,
  });

  (win as unknown as { requestAnimationFrame: typeof requestAnimationFrame }).requestAnimationFrame =
    requestAnimationFrame;
  (win as unknown as { cancelAnimationFrame: typeof cancelAnimationFrame }).cancelAnimationFrame =
    cancelAnimationFrame;

  const container = win.document.createElement('div') as unknown as HTMLDivElement;
  win.document.body.appendChild(container as unknown as Parameters<typeof win.document.body.appendChild>[0]);

  const flushRaf = (timestampMs: number = performance.now()): void => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) {
      cb(timestampMs);
    }
  };

  const cleanup = (): void => {
    rafQueue.clear();
    win.close();
  };

  return { window: win, container, flushRaf, cleanup };
}
