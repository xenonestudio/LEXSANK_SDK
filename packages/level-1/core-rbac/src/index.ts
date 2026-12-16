// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { LruTtlCache } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result,
  type SecurityLabel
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
    attributes: request.attributes ?? {}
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

export class MlsCompartmentRegistry {
  private readonly bits = new Map<string, bigint>();
  private readonly maxCompartments: number;
  private nextBit = 0n;

  public constructor(maxCompartments = 256) {
    this.maxCompartments = Math.max(1, maxCompartments);
  }

  public register(name: string): bigint {
    const existing = this.bits.get(name);
    if (existing !== undefined) return existing;
    if (this.bits.size >= this.maxCompartments) {
      throw new KernelError({
        code: "MLS_COMPARTMENT_LIMIT_EXCEEDED",
        message: `Maximum MLS compartment count (${this.maxCompartments}) exceeded`,
        statusCode: 400
      });
    }
    const mask = 1n << this.nextBit;
    this.nextBit += 1n;
    this.bits.set(name, mask);
    return mask;
  }

  public compileLabel(label: SecurityLabel): SecurityLabel {
    if (label.bitmask !== undefined) return label;
    let mask = 0n;
    if (label.compartments) {
      for (const comp of label.compartments) {
        mask |= this.register(comp);
      }
    }
    return { ...label, bitmask: mask };
  }
}

function hasAllCompartments(superset: SecurityLabel, subset: SecurityLabel): boolean {
  if (superset.bitmask !== undefined && subset.bitmask !== undefined) {
    return (superset.bitmask & subset.bitmask) === subset.bitmask;
  }
  const subComps = subset.compartments;
  // Fail-closed: if subset declares a non-zero bitmask without string compartments and superset lacks bitmask
  if ((!subComps || subComps.length === 0) && subset.bitmask !== undefined && subset.bitmask !== 0n) {
    return false;
  }
  if (!subComps || subComps.length === 0) return true;
  const superComps = superset.compartments;
  if (!superComps || superComps.length === 0) return false;
  if (subComps.length > superComps.length) return false;
  for (let i = 0; i < subComps.length; i++) {
    if (!superComps.includes(subComps[i]!)) return false;
  }
  return true;
}

function isClassified(label: SecurityLabel | undefined): boolean {
  if (!label) return false;
  if (label.level > 0) return true;
  if (label.bitmask !== undefined && label.bitmask !== 0n) return true;
  return Boolean(label.compartments && label.compartments.length > 0);
}

export class MlsPolicyEngine {
  /** Bell-LaPadula Simple Security Property (No Read Up). Fail-closed when object is classified and subject is missing. */
  public canRead(subject: SecurityLabel | undefined, object: SecurityLabel | undefined): boolean {
    if (!isClassified(object)) return true;
    if (!subject || !object) return false;
    if (subject.level < object.level) return false;
    return hasAllCompartments(subject, object);
  }

  /** Bell-LaPadula Star Property (No Write Down). Fail-closed when either side is classified and the other is missing. */
  public canWrite(subject: SecurityLabel | undefined, target: SecurityLabel | undefined): boolean {
    if (!isClassified(subject) && !isClassified(target)) return true;
    if (!subject || !target) return false;
    if (subject.level > target.level) return false;
    return hasAllCompartments(target, subject);
  }

  /** Explicit Trusted Declassifier for controlled downward flow after sanitization. */
  public declassify<T>(
    payload: T,
    from: SecurityLabel,
    to: SecurityLabel,
    sanitizer: (input: T) => T,
    context: ExecutionContext
  ): Result<{ readonly payload: T; readonly label: SecurityLabel; readonly auditTag: string }, KernelError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(ctx.error);
    if (context.clearance && context.clearance.level < from.level) {
      return err(
        new KernelError({
          code: "MLS_DECLASSIFY_FORBIDDEN",
          message: "Subject clearance is below source security level",
          statusCode: 403
        })
      );
    }
    const sanitized = sanitizer(payload);
    return ok({
      payload: sanitized,
      label: to,
      auditTag: `mls:declassify:${from.level}->${to.level}:${context.correlationId}`
    });
  }
}

export { SystemClock };
