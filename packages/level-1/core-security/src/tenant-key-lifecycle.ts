// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import type { KekWrappingAlgorithm, KmsProviderPort, TenantKekDescriptor } from "./kms-port.js";
import { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface RotationPolicy {
  readonly cryptoperiodMs: number;
  readonly gracePeriodMs: number;
  readonly quarantineMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_ROTATION_POLICY: RotationPolicy = Object.freeze({
  cryptoperiodMs: 90 * DAY_MS,
  gracePeriodMs: 14 * DAY_MS,
  quarantineMs: 7 * DAY_MS,
});

export class TenantKeyLifecycleManager {
  readonly #kms: KmsProviderPort;
  readonly #clock: ClockProvider;
  readonly #policy: RotationPolicy;
  readonly #activeByTenant = new Map<TenantId, TenantKekDescriptor>();

  constructor(
    kms: KmsProviderPort,
    clock?: ClockProvider,
    policy: RotationPolicy = DEFAULT_ROTATION_POLICY
  ) {
    this.#kms = kms;
    this.#clock = clock ?? {
      nowMs: () => Date.now(),
      nowIso: () => new Date().toISOString(),
    };
    this.#policy = policy;
  }

  public get policy(): RotationPolicy {
    return this.#policy;
  }

  public async provisionActiveKek(
    tenantId: TenantId,
    algorithm: KekWrappingAlgorithm = "RSA-OAEP-4096"
  ): Promise<Result<TenantKekDescriptor, SecurityError>> {
    const created = await this.#kms.createKek(tenantId, algorithm);
    if (!created.ok) return created;
    const activated = await this.#kms.updateKekState(tenantId, created.value.kekId, "ACTIVE");
    if (!activated.ok) return activated;
    this.#activeByTenant.set(tenantId, activated.value);
    return activated;
  }

  public async getActiveKekId(tenantId: TenantId): Promise<Result<string, SecurityError>> {
    const cached = this.#activeByTenant.get(tenantId);
    if (cached && cached.state === "ACTIVE") return ok(cached.kekId);
    return err(
      new SecurityError("KEY_NOT_FOUND", `No hay KEK activa registrada para ${tenantId}.`, 404)
    );
  }

  public shouldRotate(descriptor: TenantKekDescriptor): boolean {
    if (descriptor.state !== "ACTIVE") return false;
    const start = descriptor.activatedAtMs ?? descriptor.createdAtMs;
    return this.#clock.nowMs() - start >= this.#policy.cryptoperiodMs;
  }

  public async rotateTenantKek(
    tenantId: TenantId,
    algorithm: KekWrappingAlgorithm = "RSA-OAEP-4096"
  ): Promise<Result<{ previous: TenantKekDescriptor; current: TenantKekDescriptor }, SecurityError>> {
    const current = this.#activeByTenant.get(tenantId);
    if (!current) {
      return err(
        new SecurityError("KEY_NOT_FOUND", `No hay KEK previa para rotar en ${tenantId}.`, 404)
      );
    }

    const nextRes = await this.provisionActiveKek(tenantId, algorithm);
    if (!nextRes.ok) return nextRes;

    const graceRes = await this.#kms.updateKekState(tenantId, current.kekId, "ROTATING_GRACE");
    if (!graceRes.ok) return graceRes;

    return ok({ previous: graceRes.value, current: nextRes.value });
  }
}
