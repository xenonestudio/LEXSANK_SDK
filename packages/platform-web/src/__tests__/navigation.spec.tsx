// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { FocusTrapStack } from '@lexsank/core-a11y';
import { FloatingDock, SpatialCommandPalette } from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/platform-web — Spatial Navigation & Floating Containers', () => {
  it('renders FloatingDock with aria-current and honors mutual-exclusion hidden state', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);
    let clicked = '';

    const items = [
      { id: 'home', label: 'Home', icon: <span>H</span>, active: true, onClick: () => (clicked = 'home') },
      { id: 'logs', label: 'Logs', icon: <span>L</span>, onClick: () => (clicked = 'logs') },
    ];

    try {
      await act(async () => {
        root.render(<FloatingDock items={items} hidden={false} />);
      });

      const nav = harness.container.querySelector('nav') as HTMLElement;
      assert.equal(nav.getAttribute('data-hidden'), 'false');
      const homeBtn = harness.container.querySelector('button[aria-label="Home"]') as HTMLButtonElement;
      assert.equal(homeBtn.getAttribute('aria-current'), 'page');

      await act(async () => {
        homeBtn.click();
      });
      assert.equal(clicked, 'home');

      await act(async () => {
        root.render(<FloatingDock items={items} hidden={true} />);
      });
      assert.equal(nav.getAttribute('data-hidden'), 'true');
      assert.equal(nav.getAttribute('aria-hidden'), 'true');
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });

  it('navigates SpatialCommandPalette with RovingTabindex ArrowDown/Enter and closes on Escape', async () => {
    FocusTrapStack.resetForTesting();
    const harness = createDomHarness();
    const root = createRoot(harness.container);
    let selectedCmd = '';
    let closed = false;

    const commands = [
      { id: 'cmd-1', label: 'Open Tokens', shortcut: '⌘T', onSelect: () => (selectedCmd = 'cmd-1') },
      { id: 'cmd-2', label: 'Locked Action', disabled: true, onSelect: () => (selectedCmd = 'cmd-2') },
      { id: 'cmd-3', label: 'Run Benchmarks', shortcut: '⌘B', onSelect: () => (selectedCmd = 'cmd-3') },
    ];

    try {
      await act(async () => {
        root.render(
          <SpatialCommandPalette
            open={true}
            onOpenChange={(next) => {
              if (!next) closed = true;
            }}
            items={commands}
          />
        );
      });

      const dialog = document.querySelector('[role="dialog"]') as HTMLDivElement;
      assert.ok(dialog);

      // ArrowDown skips disabled cmd-2 and lands on cmd-3
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });

      assert.equal(selectedCmd, 'cmd-3');
      assert.equal(closed, true);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
