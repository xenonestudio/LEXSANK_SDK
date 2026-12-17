// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { Result } from "@lexsank/core-kernel";
import type { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export type KekWrappingAlgorithm = "RSA-OAEP-4096" | "CHACHA20-POLY1305";
export type DataEncryptionAlgorithm = "AES-256-GCM";

export type KeyLifecycleState =
  | "PENDING_ACTIVATION"
  | "ACTIVE"
  | "ROTATING_GRACE"
  | "RETIRED_DECRYPT_ONLY"
  | "QUARANTINE"
  | "DESTROYED";

export interface TenantKekDescriptor {
  readonly tenantId: TenantId;
  readonly kekId: string;
  readonly version: number;
  readonly algorithm: KekWrappingAlgorithm;
  readonly state: KeyLifecycleState;
  readonly createdAtMs: number;
  readonly activatedAtMs?: number;
  readonly rotatedAtMs?: number;
  readonly destroyedAtMs?: number;
}

export interface WrappedDekPayload {
  readonly tenantId: TenantId;
  readonly kekId: string;
  readonly kekVersion: number;
  readonly algorithm: KekWrappingAlgorithm;
  readonly wrappedKeyBytes: Uint8Array;
  readonly nonceBytes?: Uint8Array;
  readonly aadHashHex: string;
}

export interface KmsProviderPort {
  createKek(
    tenantId: TenantId,
    algorithm: KekWrappingAlgorithm
  ): Promise<Result<TenantKekDescriptor, SecurityError>>;
  wrapDek(
    tenantId: TenantId,
    kekId: string,
    dekBytes: Uint8Array,
    aadBytes: Uint8Array
  ): Promise<Result<WrappedDekPayload, SecurityError>>;
  unwrapDek(
    tenantId: TenantId,
    wrapped: WrappedDekPayload,
    aadBytes: Uint8Array
  ): Promise<Result<Uint8Array, SecurityError>>;
  getKekDescriptor(
    tenantId: TenantId,
    kekId: string
  ): Promise<Result<TenantKekDescriptor, SecurityError>>;
  updateKekState(
    tenantId: TenantId,
    kekId: string,
    nextState: KeyLifecycleState
  ): Promise<Result<TenantKekDescriptor, SecurityError>>;
  destroyKek(
    tenantId: TenantId,
    kekId: string,
    reason: string
  ): Promise<Result<{ destroyedAtMs: number; attestationHex: string }, SecurityError>>;
}
