// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

export type SignatureAlgorithmId =
  | "HMAC-SHA256"
  | "ED25519"
  | "ECDSA-P256-SHA256"
  | "ML-DSA-65"
  | "HYBRID-ED25519-ML-DSA-65";

export type KeyPurpose =
  | "EVENT_ENVELOPE"
  | "ARTIFACT_RELEASE"
  | "NODE_HANDSHAKE"
  | "CONTROL_PLANE_MUTATION"
  | "AUDIT_CHECKPOINT";

export interface SigningKeyRef {
  readonly keyId: string;
  readonly keyVersion: number;
  readonly algorithm: SignatureAlgorithmId;
  readonly purpose: KeyPurpose;
  readonly tenantId?: string;
}

export interface SignatureEntry {
  readonly algorithm: SignatureAlgorithmId;
  readonly keyId: string;
  readonly keyVersion: number;
  readonly signatureBytes: Uint8Array;
}

export interface SignatureHeader {
  readonly schemaVersion: 1;
  readonly domainSeparator: string;
  readonly purpose: KeyPurpose;
  readonly issuedAtMs: number;
  readonly expiresAtMs?: number;
  readonly hlcTimestamp?: string;
  readonly nonceHex: string;
  readonly payloadDigestHex: string;
  readonly tenantId?: string;
}

export interface SignatureEnvelope<TPayload = unknown> {
  readonly header: SignatureHeader;
  readonly payload: TPayload;
  readonly signatures: readonly SignatureEntry[];
}

export interface SignatureBounds {
  readonly maxPayloadBytes: number;
  readonly maxClockSkewMs: number;
  readonly defaultTtlMs: number;
  readonly maxSignaturesPerEnvelope: number;
  readonly cacheMaxEntries: number;
}

export const DEFAULT_SIGNATURE_BOUNDS: SignatureBounds = Object.freeze({
  maxPayloadBytes: 1_048_576,
  maxClockSkewMs: 30_000,
  defaultTtlMs: 300_000,
  maxSignaturesPerEnvelope: 4,
  cacheMaxEntries: 256
});

export const SIGNATURE_PROFILES: Readonly<Record<"constrained" | "standard" | "post-quantum", readonly SignatureAlgorithmId[]>> =
  Object.freeze({
    constrained: ["HMAC-SHA256", "ED25519"],
    standard: ["ED25519", "ECDSA-P256-SHA256"],
    "post-quantum": ["HYBRID-ED25519-ML-DSA-65", "ML-DSA-65"]
  });
