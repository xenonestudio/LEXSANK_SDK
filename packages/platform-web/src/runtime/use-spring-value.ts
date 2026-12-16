// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { useCallback, useEffect, useRef } from 'react';
import {
  KinematicScheduler,
  SPRING_PRESETS,
  stepSpringParticle,
} from '@lexsank/core-kinematics';
import type { KinematicParticle, SpringConfig } from '@lexsank/core-kinematics';
import { useAccessibilityGovernor } from './a11y-provider.js';

let sharedScheduler: KinematicScheduler | null = null;

/**
 * Lazily-created singleton: every animation in the Web SDK shares ONE rAF loop.
 * Tasks are removed automatically when they return false, so producers must
 * (re)register through `register()` whenever they have new work.
 */
export function getWebScheduler(): KinematicScheduler {
  if (sharedScheduler === null) {
    sharedScheduler = new KinematicScheduler(
      (cb) => {
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          return window.requestAnimationFrame(cb);
        }
        return Number(setTimeout(() => cb(performance.now()), 8));
      },
      (id) => {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(id);
        } else {
          clearTimeout(id);
        }
      }
    );
  }
  return sharedScheduler;
}

export function setWebTimeScale(scale: number): void {
  getWebScheduler().setTimeScale(scale);
}

export interface SpringDriverHandle {
  readonly setTarget: (nextTarget: number, nextConfig?: SpringConfig) => void;
  readonly getCurrentValue: () => number;
}

/**
 * Imperative spring driver (0 React re-renders). The frame task is registered on demand in
 * `setTarget` and released automatically at mechanical rest, so the shared scheduler sleeps.
 *
 * @param onFrame called every frame with (value, velocity, isAtRest)
 * @param onRest  called ONCE when the particle settles (discrete lifecycle event, e.g. unmount)
 */
export function useSpringDriver(
  initialValue: number,
  config: SpringConfig = SPRING_PRESETS.snappy,
  onFrame: (value: number, velocity: number, isAtRest: boolean) => void,
  onRest?: (value: number) => void
): SpringDriverHandle {
  const governor = useAccessibilityGovernor();
  const governorRef = useRef(governor);
  governorRef.current = governor;

  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const onRestRef = useRef(onRest);
  onRestRef.current = onRest;

  const configRef = useRef<SpringConfig>(config);
  const particleRef = useRef<KinematicParticle>({
    position: initialValue,
    velocity: 0,
    target: initialValue,
    config,
    isAtRest: true,
  });
  const unregisterRef = useRef<(() => void) | null>(null);

  const frameTask = useCallback((_ts: number, dtSeconds: number): boolean => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return true;
    }
    const p = particleRef.current;
    const effectiveConfig = governorRef.current.getEnvironment().prefersReducedMotion
      ? SPRING_PRESETS.instant
      : configRef.current;

    const working: KinematicParticle = {
      position: p.position,
      velocity: p.velocity,
      target: p.target,
      config: effectiveConfig,
      isAtRest: p.isAtRest,
    };
    stepSpringParticle(working, dtSeconds);
    p.position = working.position;
    p.velocity = working.velocity;
    p.isAtRest = working.isAtRest;

    onFrameRef.current(p.position, p.velocity, p.isAtRest);

    if (p.isAtRest) {
      // The scheduler drops this task when we return false: forget the handle so the
      // next setTarget() registers a fresh one (otherwise animations would never restart).
      unregisterRef.current = null;
      onRestRef.current?.(p.position);
      return false;
    }
    return true;
  }, []);

  useEffect(
    () => () => {
      unregisterRef.current?.();
      unregisterRef.current = null;
    },
    []
  );

  const setTarget = useCallback(
    (nextTarget: number, nextConfig?: SpringConfig) => {
      const p = particleRef.current;
      if (nextConfig) {
        configRef.current = nextConfig;
      }
      p.target = nextTarget;
      p.isAtRest = false;
      if (unregisterRef.current === null) {
        unregisterRef.current = getWebScheduler().register(frameTask);
      }
    },
    [frameTask]
  );

  const getCurrentValue = useCallback(() => particleRef.current.position, []);

  return { setTarget, getCurrentValue };
}
