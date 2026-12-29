// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { err, KernelError, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface FeatureFlagRule {
  readonly key: string;
  readonly enabled: boolean;
  readonly rolloutPct?: number; // 0..100 deterministic hash bucket
  readonly allowTenants?: readonly string[];
  readonly denyTenants?: readonly string[];
  readonly expiresAtMs?: number;
}

export interface FeatureFlagEvaluation {
  readonly key: string;
  readonly enabled: boolean;
  readonly reason:
    | "DISABLED"
    | "EXPIRED"
    | "DENY_LIST"
    | "ALLOW_LIST"
    | "ROLLOUT_IN"
    | "ROLLOUT_OUT"
    | "NOT_FOUND";
  readonly bucket?: number;
  readonly evaluatedAtIso: string;
}

export class FeatureFlagError extends KernelError {
  public constructor(code: "FLAG_INVALID_KEY" | "FLAG_INVALID_ROLLOUT", message: string) {
    super({ code, message, statusCode: 400 });
  }
}

export function deterministicBucket(flagKey: string, subjectId: string): number {
  const str = canonicalJson({ flagKey, subjectId });
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 100;
}

export class FeatureFlagEngine {
  private readonly flags = new Map<string, FeatureFlagRule>();
  private readonly clock: ClockProvider;

  public constructor(clock: ClockProvider = new SystemClock()) {
    this.clock = clock;
  }

  public setFlag(rule: FeatureFlagRule): Result<void, FeatureFlagError> {
    const key = rule.key.trim();
    if (!key) {
      return err(new FeatureFlagError("FLAG_INVALID_KEY", "Flag key must not be empty"));
    }
    if (rule.rolloutPct !== undefined && (rule.rolloutPct < 0 || rule.rolloutPct > 100 || !Number.isFinite(rule.rolloutPct))) {
      return err(new FeatureFlagError("FLAG_INVALID_ROLLOUT", "rolloutPct must be in [0, 100]"));
    }
    this.flags.set(key, { ...rule, key });
    return ok(undefined);
  }

  public evaluate(key: string, ctx: ExecutionContext, subjectId?: string): FeatureFlagEvaluation {
    const nowMs = this.clock.nowMs();
    const evaluatedAtIso = this.clock.nowIso();
    const rule = this.flags.get(key);
    if (!rule) {
      return { key, enabled: false, reason: "NOT_FOUND", evaluatedAtIso };
    }
    if (!rule.enabled) {
      return { key, enabled: false, reason: "DISABLED", evaluatedAtIso };
    }
    if (rule.expiresAtMs !== undefined && nowMs >= rule.expiresAtMs) {
      return { key, enabled: false, reason: "EXPIRED", evaluatedAtIso };
    }
    if (rule.denyTenants?.includes(ctx.tenantId)) {
      return { key, enabled: false, reason: "DENY_LIST", evaluatedAtIso };
    }
    if (rule.allowTenants?.includes(ctx.tenantId)) {
      return { key, enabled: true, reason: "ALLOW_LIST", evaluatedAtIso };
    }
    const pct = rule.rolloutPct ?? 100;
    const bucket = deterministicBucket(key, subjectId ?? ctx.actorId ?? ctx.tenantId);
    const inside = bucket < pct;
    return {
      key,
      enabled: inside,
      reason: inside ? "ROLLOUT_IN" : "ROLLOUT_OUT",
      bucket,
      evaluatedAtIso
    };
  }
}
