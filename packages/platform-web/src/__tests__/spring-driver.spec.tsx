// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';
import { useSpringDriver } from '../index.js';
import type { SpringDriverHandle } from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/platform-web — useSpringDriver lifecycle', () => {
  it('animates, settles (onRest once), releases the scheduler, and RESTARTS on the next setTarget', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);

    let handle: SpringDriverHandle | null = null;
    let lastValue = 0;
    let restCalls = 0;
    let renders = 0;

    function Probe(): React.ReactElement {
      renders += 1;
      handle = useSpringDriver(
        0,
        SPRING_PRESETS.snappy,
        (value) => {
          lastValue = value;
        },
        () => {
          restCalls += 1;
        }
      );
      return <div />;
    }

    const runFrames = (startMs: number, frames: number): number => {
      let t = startMs;
      for (let i = 0; i < frames; i += 1) {
        t += 1000 / 120;
        harness.flushRaf(t);
      }
      return t;
    };

    try {
      await act(async () => {
        root.render(<Probe />);
      });
      const rendersAfterMount = renders;
      assert.ok(handle);

      // 1st animation 0 -> 1
      (handle as SpringDriverHandle).setTarget(1);
      const t1 = runFrames(1000, 200);
      assert.equal(lastValue, 1);
      assert.equal(restCalls, 1);

      // 2nd animation 1 -> 0 must restart after the scheduler went to sleep
      (handle as SpringDriverHandle).setTarget(0);
      runFrames(t1, 200);
      assert.equal(lastValue, 0);
      assert.equal(restCalls, 2);

      // Continuous animation produced 0 React re-renders
      assert.equal(renders, rendersAfterMount);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
