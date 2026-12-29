// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

export type KeyAlgorithm = "ed25519" | "x25519" | "p256" | "pqc-dilithium" | "pqc-ml-dsa";

export interface PublicKeyDescriptor {
  readonly keyId: string;
  readonly algorithm: KeyAlgorithm;
  readonly publicKeyBytes: Uint8Array;
  readonly expiresAtMs?: number;
}

export interface NodeIdentity {
  readonly did: string;
  readonly tenantId: string;
  readonly nodeId: string;
  readonly activeKeys: readonly PublicKeyDescriptor[];
  readonly trustLevel: "unverified" | "attested" | "hardware-backed";
}

export interface DidDocument {
  readonly id: string;
  readonly controller: string;
  readonly tenantId: string;
  readonly trustLevel: NodeIdentity["trustLevel"];
  readonly verificationMethod: ReadonlyArray<{
    readonly id: string;
    readonly algorithm: KeyAlgorithm;
    readonly publicKeyHex: string;
    readonly expiresAtMs?: number;
  }>;
  readonly updatedAtIso: string;
}

export interface IdentitySession {
  readonly sessionId: string;
  readonly subjectDid: string;
  readonly tenantId: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly keyId: string;
  readonly revoked: boolean;
}

export interface VerifiableCredential {
  readonly id: string;
  readonly issuerDid: string;
  readonly subjectDid: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly claims: Readonly<Record<string, unknown>>;
  readonly keyId: string;
  readonly signatureBytes: Uint8Array;
}
