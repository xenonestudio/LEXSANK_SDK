// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  SdkDensityProvider,
  SpatialBadge,
  SpatialButton,
  SpatialCheckbox,
  SpatialInput,
  SpatialSlider,
  SpatialSwitch,
  resolveConcentricOuterRadius,
} from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/platform-web — UI Kit Controls & Density', () => {
  it('enforces concentric radius law and accessible contracts across Button, Input, Switch, Checkbox, Slider, Badge', async () => {
    assert.equal(resolveConcentricOuterRadius(8, 12), 20);
    assert.equal(resolveConcentricOuterRadius(8, 16), 24);
    assert.equal(resolveConcentricOuterRadius(8, 24), 32);

    const harness = createDomHarness();
    const root = createRoot(harness.container);

    function ControlsHarness(): React.ReactElement {
      const [on, setOn] = useState(false);
      const [sliderVal, setSliderVal] = useState(40);
      return (
        <SdkDensityProvider mode="compact">
          <SpatialButton variant="danger" loading>
            Delete
          </SpatialButton>
          <SpatialInput label="Latency" error="Invalid threshold" suffix="ms" />
          <SpatialSwitch checked={on} onCheckedChange={setOn} aria-label="Telemetry" />
          <SpatialCheckbox checked="indeterminate" onCheckedChange={() => {}} aria-label="Select all" />
          <SpatialSlider value={sliderVal} onValueChange={setSliderVal} aria-label="Gain" />
          <SpatialBadge tone="success" liveDot>
            120 FPS
          </SpatialBadge>
        </SdkDensityProvider>
      );
    }

    try {
      await act(async () => {
        root.render(<ControlsHarness />);
      });

      const btn = harness.container.querySelector('button[aria-busy="true"]') as HTMLButtonElement;
      assert.ok(btn);
      assert.equal(btn.disabled, true);

      const input = harness.container.querySelector('input[aria-invalid="true"]') as HTMLInputElement;
      assert.ok(input);
      const errorId = input.getAttribute('aria-describedby');
      assert.ok(errorId && document.getElementById(errorId)?.textContent === 'Invalid threshold');

      const sw = harness.container.querySelector('[role="switch"]') as HTMLButtonElement;
      assert.equal(sw.getAttribute('aria-checked'), 'false');
      await act(async () => {
        sw.click();
      });
      assert.equal(sw.getAttribute('aria-checked'), 'true');

      const cb = harness.container.querySelector('[role="checkbox"]') as HTMLButtonElement;
      assert.equal(cb.getAttribute('aria-checked'), 'mixed');

      const slider = harness.container.querySelector('[role="slider"]') as HTMLDivElement;
      assert.equal(slider.getAttribute('aria-valuenow'), '40');
      await act(async () => {
        slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });
      assert.equal(slider.getAttribute('aria-valuenow'), '41');

      const badge = harness.container.querySelector('[data-tone="success"]');
      assert.ok(badge);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
