// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AccessibilityGovernor,
  buildOverlayTriggerSemantics,
  buildTabTriggerSemantics,
} from '../index.js';

describe('@lexsank/core-a11y — SemanticsBridge & AccessibilityGovernor', () => {
  it('projects deterministic WAI-ARIA attributes for TabTrigger and OverlayTrigger', () => {
    const activeTab = buildTabTriggerSemantics({
      id: 'tab-1',
      panelId: 'panel-1',
      isSelected: true,
      isFocused: true,
      isDisabled: false,
      showFocusRing: true,
    });
    assert.equal(activeTab.role, 'tab');
    assert.equal(activeTab.tabIndex, 0);
    assert.equal(activeTab['aria-selected'], true);
    assert.equal(activeTab['aria-controls'], 'panel-1');
    assert.equal(activeTab['data-focus-visible'], true);
    assert.equal('aria-disabled' in activeTab, false);

    const disabledTab = buildTabTriggerSemantics({
      id: 'tab-2',
      panelId: 'panel-2',
      isSelected: false,
      isFocused: true,
      isDisabled: true,
      showFocusRing: false,
    });
    assert.equal(disabledTab.tabIndex, -1);
    assert.equal(disabledTab['aria-disabled'], true);

    const closedTrigger = buildOverlayTriggerSemantics({
      triggerId: 'btn-menu',
      overlayId: 'menu-1',
      isOpen: false,
      isDisabled: false,
      popupType: 'menu',
      showFocusRing: false,
    });
    assert.equal(closedTrigger['aria-expanded'], false);
    assert.equal('aria-controls' in closedTrigger, false);

    const openTrigger = buildOverlayTriggerSemantics({
      triggerId: 'btn-menu',
      overlayId: 'menu-1',
      isOpen: true,
      isDisabled: false,
      popupType: 'dialog',
      showFocusRing: true,
    });
    assert.equal(openTrigger['aria-expanded'], true);
    assert.equal(openTrigger['aria-controls'], 'menu-1');
    assert.equal(openTrigger['aria-haspopup'], 'dialog');
  });

  it('degrades any kinematic profile to instant when prefersReducedMotion is enabled', () => {
    const governor = new AccessibilityGovernor();
    let updates = 0;
    const unsub = governor.subscribe(() => {
      updates += 1;
    });

    assert.equal(governor.resolveKinematicProfile('elastic'), 'elastic');

    governor.updateEnvironment({ prefersReducedMotion: true });
    assert.equal(governor.resolveKinematicProfile('elastic'), 'instant');
    assert.equal(governor.resolveKinematicProfile('spatial'), 'instant');
    assert.equal(updates, 1);

    // No-op update should not notify subscribers
    governor.updateEnvironment({ prefersReducedMotion: true });
    assert.equal(updates, 1);

    unsub();

    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, '..', '..', '..', '..');
    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run_phase4.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(
        {
          suite: '@lexsank/core-a11y',
          timestamp: new Date().toISOString(),
          reducedMotionDowngrade: 'instant',
          status: 'PASS',
        },
        null,
        2
      )}\n`,
      'utf8'
    );
    renameSync(tmp, reportPath);
  });
});
