// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { IdentityError } from "./errors.js";
import type { NodeIdentity, PublicKeyDescriptor } from "./types.js";

export interface IdentityStoragePort {
  getIdentity(did: string, ctx: ExecutionContext): Promise<Result<NodeIdentity | null, IdentityError>>;
  saveIdentity(identity: NodeIdentity, ctx: ExecutionContext): Promise<Result<void, IdentityError>>;
  isRevoked(id: string, ctx: ExecutionContext): Promise<Result<boolean, IdentityError>>;
}

export interface HardwareAttestorPort {
  verifyReport(
    report: Uint8Array,
    expectedNonce: Uint8Array,
    ctx: ExecutionContext
  ): Promise<Result<boolean, IdentityError>>;
}

export interface CryptoKeyStorePort {
  verifySignature(
    key: PublicKeyDescriptor,
    payload: Uint8Array,
    signature: Uint8Array,
    ctx: ExecutionContext
  ): Promise<Result<boolean, IdentityError>>;
}
