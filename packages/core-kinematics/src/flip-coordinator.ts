// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { SPRING_PRESETS, createSpringParticle, stepSpringParticle } from './spring-solver.js';
import type { FlipTransform, KinematicParticle, Rect2D, SpringConfig } from './types.js';

export class FlipTransition {
  private readonly progressParticle: KinematicParticle;
  private readonly deltaX: number;
  private readonly deltaY: number;
  private readonly startScaleX: number;
  private readonly startScaleY: number;
  private readonly startRadius: number;
  private readonly endRadius: number;

  constructor(
    firstRect: Rect2D,
    lastRect: Rect2D,
    config: SpringConfig = SPRING_PRESETS.spatial
  ) {
    this.progressParticle = createSpringParticle(0, 1, config, 0);

    // Phase 3 (INVERT): relative geometric inversion (First - Last)
    this.deltaX = firstRect.x - lastRect.x;
    this.deltaY = firstRect.y - lastRect.y;
    this.startScaleX = lastRect.width > 0 ? firstRect.width / lastRect.width : 1;
    this.startScaleY = lastRect.height > 0 ? firstRect.height / lastRect.height : 1;
    this.startRadius = firstRect.borderRadius ?? 0;
    this.endRadius = lastRect.borderRadius ?? 0;
  }

  public get progress(): number {
    return this.progressParticle.position;
  }

  public get isAtRest(): boolean {
    return this.progressParticle.isAtRest;
  }

  public getCurrentTransform(): FlipTransform {
    const p = this.progressParticle.position;
    const invP = 1 - p;

    const translateX = this.deltaX * invP + 0;
    const translateY = this.deltaY * invP + 0;
    const scaleX = this.startScaleX + (1 - this.startScaleX) * p;
    const scaleY = this.startScaleY + (1 - this.startScaleY) * p;

    const inverseScaleX = scaleX !== 0 ? 1 / scaleX : 1;
    const inverseScaleY = scaleY !== 0 ? 1 / scaleY : 1;

    const rawRadius = this.startRadius + (this.endRadius - this.startRadius) * p;
    const borderRadius = rawRadius * Math.min(inverseScaleX, inverseScaleY);

    return {
      translateX,
      translateY,
      scaleX,
      scaleY,
      inverseScaleX,
      inverseScaleY,
      borderRadius,
    };
  }

  public step(dtSeconds: number): { readonly transform: FlipTransform; readonly done: boolean } {
    stepSpringParticle(this.progressParticle, dtSeconds);
    return {
      transform: this.getCurrentTransform(),
      done: this.progressParticle.isAtRest,
    };
  }
}
