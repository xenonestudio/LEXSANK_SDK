// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  KinematicScheduler,
  SPRING_PRESETS,
  createSpringParticle,
  retargetParticle,
  stepSpringParticle,
} from '../index.js';
import type { SpringConfig } from '../index.js';

describe('@lexsank/core-kinematics — Spring Solver & Scheduler', () => {
  it('maintains refresh-rate invariance (60Hz vs 120Hz) with Delta-x < 1e-12 across damping regimes', () => {
    const regimes: ReadonlyArray<{ name: string; config: SpringConfig }> = [
      { name: 'underdamped (snappy)', config: SPRING_PRESETS.snappy },
      { name: 'critically damped', config: { stiffness: 256, damping: 32, mass: 1, restDelta: 0.0001, restSpeed: 0.0001 } },
      { name: 'overdamped', config: { stiffness: 200, damping: 45, mass: 1, restDelta: 0.0001, restSpeed: 0.0001 } },
    ];

    let maxDiff = 0;

    for (const { name, config } of regimes) {
      // Mid-flight (0.25s) AND full 1.0s
      for (const totalSeconds of [0.25, 1.0]) {
        const p60 = createSpringParticle(0, 100, config);
        const p120 = createSpringParticle(0, 100, config);

        const steps60 = Math.round(totalSeconds * 60);
        const steps120 = Math.round(totalSeconds * 120);

        for (let i = 0; i < steps60; i += 1) stepSpringParticle(p60, 1 / 60);
        for (let i = 0; i < steps120; i += 1) stepSpringParticle(p120, 1 / 120);

        const diff = Math.abs(p60.position - p120.position);
        if (diff > maxDiff) maxDiff = diff;
        assert.ok(diff < 1e-12, `${name} @ ${totalSeconds}s drifted by ${diff}`);
      }
    }

    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = resolve(here, '..', '..', '..', '..');
    const reportPath = resolve(repoRoot, '.antigravity', 'test_reports', 'last_run_phase3.json');
    mkdirSync(dirname(reportPath), { recursive: true });
    const tmp = `${reportPath}.tmp`;
    writeFileSync(
      tmp,
      `${JSON.stringify(
        {
          suite: '@lexsank/core-kinematics',
          timestamp: new Date().toISOString(),
          maxRefreshInvarianceDiff: maxDiff,
          status: 'PASS',
        },
        null,
        2
      )}\n`,
      'utf8'
    );
    renameSync(tmp, reportPath);
  });

  it('preserves C1 velocity continuity when target is reversed mid-flight at t = 90ms', () => {
    const p = createSpringParticle(0, 200, SPRING_PRESETS.fluid);

    // Advance 90ms (11 steps at ~120Hz)
    const dt = 0.09 / 11;
    for (let i = 0; i < 11; i += 1) {
      stepSpringParticle(p, dt);
    }

    const velocityBefore = p.velocity;
    assert.ok(velocityBefore > 0, 'Particle should be moving positively toward target=200');

    // Interrupt and reverse target back to 0
    retargetParticle(p, 0);
    stepSpringParticle(p, 0.001); // 1ms immediately after interruption

    assert.equal(Math.sign(p.velocity), Math.sign(velocityBefore), 'Velocity must not instantaneously flip sign');
    assert.ok(p.velocity < velocityBefore, 'Particle must begin decelerating smoothly');

    // Continue until mechanical rest at 0
    for (let i = 0; i < 240 && !p.isAtRest; i += 1) {
      stepSpringParticle(p, 1 / 120);
    }
    assert.equal(p.isAtRest, true);
    assert.equal(p.position, 0);
    assert.equal(p.velocity, 0);
  });

  it('settles immediately for instant preset (prefers-reduced-motion)', () => {
    const p = createSpringParticle(0, 42, SPRING_PRESETS.instant);
    stepSpringParticle(p, 1 / 120);
    assert.equal(p.position, 42);
    assert.equal(p.velocity, 0);
    assert.equal(p.isAtRest, true);
  });

  it('auto-suspends KinematicScheduler (cancelFrame called, frameId === null) once all particles rest', () => {
    let nextId = 1;
    let pendingCb: ((ts: number) => void) | null = null;
    const canceledIds: number[] = [];

    const scheduler = new KinematicScheduler(
      (cb) => {
        pendingCb = cb;
        return nextId++;
      },
      (id) => {
        canceledIds.push(id);
        pendingCb = null;
      }
    );

    const p = createSpringParticle(0, 10, SPRING_PRESETS.snappy);
    scheduler.register((_ts, dt) => {
      stepSpringParticle(p, dt);
      return !p.isAtRest;
    });

    assert.equal(scheduler.isRunning, true);

    let nowMs = 0;
    let guard = 0;
    while (pendingCb !== null && guard < 300) {
      const cb: (ts: number) => void = pendingCb;
      pendingCb = null;
      nowMs += 1000 / 120;
      cb(nowMs);
      guard += 1;
    }

    assert.equal(p.isAtRest, true);
    assert.equal(scheduler.activeTaskCount, 0);
    assert.equal(scheduler.currentFrameId, null);
    assert.equal(scheduler.isRunning, false);
    assert.ok(canceledIds.length >= 1);
  });

  it('scales simulation delta-time cleanly via KinematicScheduler.setTimeScale(0.2)', () => {
    const holder: { cb: ((ts: number) => void) | null } = { cb: null };
    const scheduler = new KinematicScheduler(
      (cb) => {
        holder.cb = cb;
        return 1;
      },
      () => {
        holder.cb = null;
      }
    );

    scheduler.setTimeScale(0.2);
    assert.equal(scheduler.getTimeScale(), 0.2);

    const observedDt: number[] = [];
    const unregister = scheduler.register((_ts, dt) => {
      observedDt.push(dt);
      return true;
    });

    holder.cb?.(100);
    holder.cb?.(200); // rawDt = 0.1s -> scaled = 0.02s
    assert.ok(Math.abs((observedDt[1] ?? 0) - 0.02) < 1e-9);
    unregister();
  });
});
