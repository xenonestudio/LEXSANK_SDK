// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import type { KinematicProfile } from '@lexsank/core-bus';

export interface AccessibilityEnvironment {
  readonly prefersReducedMotion: boolean;
  readonly prefersHighContrast: boolean;
  readonly isKeyboardNavigationActive: boolean;
}

export class AccessibilityGovernor {
  private env: AccessibilityEnvironment = {
    prefersReducedMotion: false,
    prefersHighContrast: false,
    isKeyboardNavigationActive: false,
  };

  private readonly listeners = new Set<(env: AccessibilityEnvironment) => void>();

  public getEnvironment(): Readonly<AccessibilityEnvironment> {
    return this.env;
  }

  public updateEnvironment(partial: Partial<AccessibilityEnvironment>): void {
    const next: AccessibilityEnvironment = { ...this.env, ...partial };
    if (
      next.prefersReducedMotion === this.env.prefersReducedMotion &&
      next.prefersHighContrast === this.env.prefersHighContrast &&
      next.isKeyboardNavigationActive === this.env.isKeyboardNavigationActive
    ) {
      return;
    }
    this.env = next;
    for (const listener of this.listeners) {
      listener(this.env);
    }
  }

  /**
   * Resolves the effective kinematic profile honoring user preferences.
   * When prefersReducedMotion is enabled, degrades any spring profile to 'instant'.
   */
  public resolveKinematicProfile(requested: KinematicProfile): KinematicProfile {
    if (this.env.prefersReducedMotion) {
      return 'instant';
    }
    return requested;
  }

  public subscribe(listener: (env: AccessibilityEnvironment) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
