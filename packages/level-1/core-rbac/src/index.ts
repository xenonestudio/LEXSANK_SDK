// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, redactObject } from "@lexsank/core-canonical";
import { LruTtlCache } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export class RolePermissionRegistry {
  private readonly index = new PatternIndex<string>(":");

  public register(role: string, permissionPattern: string): void {
    this.index.add(permissionPattern, role);
  }

  public getRolesForPermission(permission: string): readonly string[] {
    return this.index.match(permission);
  }

  public hasPermission(roles: readonly string[], permission: string): boolean {
    const allowed = new Set(this.index.match(permission));
    return roles.some((r) => allowed.has(r));
  }
}

export interface AbacRequest {
  readonly subjectRoles: readonly string[];
  readonly action: string;
  readonly resource: string;
  readonly attributes?: Record<string, unknown>;
}

export function buildAbacCacheKey(tenantId: string, request: AbacRequest, policyVersion: number): string {
  const normalized = {
    tenantId,
    policyVersion,
    action: request.action,
    resource: request.resource,
    subjectRoles: [...request.subjectRoles].sort(),
    attributes: request.attributes ? redactObject(request.attributes) : {}
  };
  return canonicalJson(normalized);
}

export type AbacPolicyFn = (request: AbacRequest, context: ExecutionContext) => boolean;

export class CachedAbacEvaluator {
  private readonly cache: LruTtlCache<boolean>;
  private readonly policyFn: AbacPolicyFn;
  private policyVersion = 1;

  public constructor(
    policyFn: AbacPolicyFn,
    options?: { maxEntries?: number; ttlMs?: number; clock?: ClockProvider }
  ) {
    this.policyFn = policyFn;
    this.cache = new LruTtlCache<boolean>({
      maxEntries: options?.maxEntries ?? 1024,
      defaultTtlMs: options?.ttlMs ?? 30_000,
      ...(options?.clock ? { clock: options.clock } : {})
    });
  }

  public invalidateAll(nextVersion?: number): void {
    this.policyVersion = nextVersion ?? this.policyVersion + 1;
    this.cache.clear();
  }

  public evaluate(request: AbacRequest, context: ExecutionContext): Result<boolean, KernelError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);

    const key = buildAbacCacheKey(context.tenantId, request, this.policyVersion);
    const cached = this.cache.get(key);
    if (cached !== undefined) return ok(cached);

    const decision = this.policyFn(request, context);
    this.cache.set(key, decision);
    return ok(decision);
  }
}

export { SystemClock };
