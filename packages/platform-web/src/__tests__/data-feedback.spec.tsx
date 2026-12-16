// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SpatialDataTable,
  SpatialEmptyState,
  SpatialSkeleton,
  SpatialToastStack,
} from '../index.js';
import { createDomHarness } from './dom-setup.js';

interface MetricRow {
  readonly id: string;
  readonly name: string;
  readonly latencyMs: number;
}

describe('@lexsank/platform-web — Data Visualization & Spatial Feedback', () => {
  it('sorts SpatialDataTable rows, toggles multi-select bulk bar, and renders ToastStack + Skeleton + EmptyState', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);
    let dismissedId = '';

    const rows: ReadonlyArray<MetricRow> = [
      { id: 'r1', name: 'Core Bus', latencyMs: 1.8 },
      { id: 'r2', name: 'Kinematics', latencyMs: 0.4 },
    ];

    try {
      await act(async () => {
        root.render(
          <div>
            <SpatialDataTable
              rows={rows}
              getRowId={(r) => r.id}
              selectable
              columns={[
                { key: 'name', header: 'Module', render: (r) => r.name },
                {
                  key: 'latency',
                  header: 'P95 ms',
                  numeric: true,
                  sortable: true,
                  sortValue: (r) => r.latencyMs,
                  render: (r) => `${r.latencyMs} ms`,
                },
              ]}
            />
            <SpatialToastStack
              toasts={[
                { id: 't1', title: 'Deployed', tone: 'success', actionLabel: 'Undo' },
                { id: 't2', title: 'Error', tone: 'danger' },
              ]}
              onDismiss={(id) => {
                dismissedId = id;
              }}
            />
            <SpatialSkeleton className="h-6 w-32" />
            <SpatialEmptyState title="No data" description="Connect a source to begin." />
          </div>
        );
      });

      // Click sortable header -> ascending order puts 0.4ms (Kinematics) first
      const sortBtn = harness.container.querySelector('th[aria-sort] button') as HTMLButtonElement;
      await act(async () => {
        sortBtn.click();
      });
      const firstCellText = harness.container.querySelector('tbody tr td:nth-child(2)')?.textContent;
      assert.equal(firstCellText, 'Kinematics');

      // Select first row -> floating Z5 bulk action bar appears
      const rowCheckbox = harness.container.querySelector('tbody [role="checkbox"]') as HTMLButtonElement;
      await act(async () => {
        rowCheckbox.click();
      });
      const bulkRegion = harness.container.querySelector('[aria-label="Acciones masivas"]');
      assert.ok(bulkRegion?.textContent?.includes('1 seleccionados'));

      // Dismiss first toast
      const closeToastBtn = harness.container.querySelector('[aria-label="Cerrar notificación"]') as HTMLButtonElement;
      await act(async () => {
        closeToastBtn.click();
      });
      assert.equal(dismissedId, 't1');

      // Skeleton carries aria-busy="true"
      assert.ok(harness.container.querySelector('[aria-busy="true"]'));
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
