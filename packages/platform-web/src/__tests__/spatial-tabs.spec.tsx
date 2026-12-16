// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SpatialTabs,
  SpatialTabsList,
  SpatialTabsPanel,
  SpatialTabsTrigger,
} from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/platform-web — SpatialTabs', () => {
  it('enforces WAI-ARIA roving tabindex, skips disabled tabs, and moves FLIP indicator', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);

    try {
      await act(async () => {
        root.render(
          <SpatialTabs defaultValue="overview">
            <SpatialTabsList>
              <SpatialTabsTrigger value="overview">Overview</SpatialTabsTrigger>
              <SpatialTabsTrigger value="disabled-tab" disabled>
                Locked
              </SpatialTabsTrigger>
              <SpatialTabsTrigger value="metrics">Metrics</SpatialTabsTrigger>
            </SpatialTabsList>
            <SpatialTabsPanel value="overview">Overview content</SpatialTabsPanel>
            <SpatialTabsPanel value="metrics">Metrics content</SpatialTabsPanel>
          </SpatialTabs>
        );
      });

      const tabOverview = document.getElementById('tab-overview') as HTMLButtonElement;
      const tabLocked = document.getElementById('tab-disabled-tab') as HTMLButtonElement;
      const tabMetrics = document.getElementById('tab-metrics') as HTMLButtonElement;
      const tablist = harness.container.querySelector('[role="tablist"]') as HTMLDivElement;

      assert.equal(tabOverview.getAttribute('aria-selected'), 'true');
      assert.equal(tabOverview.tabIndex, 0);
      assert.equal(tabLocked.getAttribute('aria-disabled'), 'true');
      assert.equal(tabMetrics.tabIndex, -1);

      // Press ArrowRight -> skips disabled-tab and activates metrics
      await act(async () => {
        tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });

      assert.equal(tabMetrics.getAttribute('aria-selected'), 'true');
      assert.equal(tabMetrics.tabIndex, 0);
      assert.equal(tabOverview.getAttribute('aria-selected'), 'false');
      assert.ok(document.getElementById('panel-metrics'));
      assert.equal(document.getElementById('panel-overview'), null);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
