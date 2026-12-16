// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FocusTrapStack } from '@lexsank/core-a11y';
import { SpatialDialog } from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/platform-web — SpatialDialog', () => {
  it('opens in portal, traps focus, dismisses on Escape, and restores trigger focus', async () => {
    FocusTrapStack.resetForTesting();
    const harness = createDomHarness();
    const root = createRoot(harness.container);

    function Harness(): React.ReactElement {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button id="open-trigger" type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <SpatialDialog open={open} onOpenChange={setOpen} title="Settings">
            <button id="inside-confirm" type="button">
              Confirm
            </button>
          </SpatialDialog>
        </div>
      );
    }

    try {
      await act(async () => {
        root.render(<Harness />);
      });

      const trigger = document.getElementById('open-trigger') as HTMLButtonElement;
      trigger.focus();
      assert.equal(document.activeElement, trigger);

      await act(async () => {
        trigger.click();
      });

      const dialog = document.querySelector('[role="dialog"]');
      assert.ok(dialog);
      assert.equal(dialog.getAttribute('aria-modal'), 'true');
      assert.equal(FocusTrapStack.isTopMost('dialog-Settings'), true);

      // Press Escape -> requests close & restores focus to trigger
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      assert.equal(FocusTrapStack.depth, 0);
      assert.equal(document.activeElement, trigger);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
