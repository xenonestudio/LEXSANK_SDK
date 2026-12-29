// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import type { ExecutionContext, Result } from "@lexsank/core-kernel";
import type { SignatureError } from "./errors.js";
import type { KeyPurpose, SignatureAlgorithmId, SigningKeyRef } from "./types.js";

export interface SignerPort {
  readonly supportedAlgorithms: readonly SignatureAlgorithmId[];
  sign(
    keyRef: SigningKeyRef,
    canonicalBytes: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<Uint8Array, SignatureError>>;
}

export interface VerifierPort {
  readonly supportedAlgorithms: readonly SignatureAlgorithmId[];
  verify(
    keyRef: SigningKeyRef,
    canonicalBytes: Uint8Array,
    signatureBytes: Uint8Array,
    context: ExecutionContext
  ): Promise<Result<boolean, SignatureError>>;
}

export interface KeyMetadataRecord {
  readonly keyRef: SigningKeyRef;
  readonly status: "ACTIVE" | "ROTATING" | "REVOKED" | "EXPIRED";
  readonly notBeforeMs: number;
  readonly notAfterMs?: number;
  readonly allowedPurposes: readonly KeyPurpose[];
}

export interface KeyMetadataPort {
  getKeyMetadata(
    keyId: string,
    keyVersion: number,
    context: ExecutionContext
  ): Promise<Result<KeyMetadataRecord, SignatureError>>;
}

export interface NonceStorePort {
  consumeIfUnused(
    domainSeparator: string,
    nonceHex: string,
    expiresAtMs: number,
    context: ExecutionContext
  ): Promise<Result<boolean, SignatureError>>;
}
