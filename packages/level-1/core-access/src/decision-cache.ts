// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { LruTtlCache } from "@lexsank/core-crypto";
import type { ClockProvider } from "@lexsank/core-time";
import type { AccessDecision, AccessRequest } from "./contracts.js";

export class AccessDecisionCache {
  private readonly cache: LruTtlCache<AccessDecision>;
  private readonly tenantVersions = new Map<string, number>();

  public constructor(options: {
    readonly maxEntries: number;
    readonly ttlMs: number;
    readonly clock: ClockProvider;
  }) {
    this.cache = new LruTtlCache<AccessDecision>({
      maxEntries: options.maxEntries,
      defaultTtlMs: options.ttlMs,
      clock: options.clock
    });
  }

  public getTenantEpoch(tenantId: string): number {
    return this.tenantVersions.get(tenantId) ?? 0;
  }

  private buildKey(tenantId: string, policyVersion: number, request: AccessRequest): string {
    const epoch = this.getTenantEpoch(tenantId);
    const body = canonicalJson({
      action: request.action,
      environment: request.environment ?? {},
      resourceId: request.resource.resourceId,
      resourceType: request.resource.resourceType,
      roles: [...request.subject.roles].sort(),
      subjectId: request.subject.subjectId
    });
    return `tenant:${tenantId}:v:${policyVersion}:e:${epoch}:${body}`;
  }

  public get(tenantId: string, policyVersion: number, request: AccessRequest): AccessDecision | undefined {
    return this.cache.get(this.buildKey(tenantId, policyVersion, request));
  }

  public set(tenantId: string, policyVersion: number, request: AccessRequest, decision: AccessDecision): void {
    this.cache.set(this.buildKey(tenantId, policyVersion, request), decision);
  }

  public invalidateTenant(tenantId: string): number {
    const next = this.getTenantEpoch(tenantId) + 1;
    this.tenantVersions.set(tenantId, next);
    return next;
  }
}
