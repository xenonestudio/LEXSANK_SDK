// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { KernelError } from "@lexsank/core-kernel";

export type InvariantPolicyErrorCode =
  | "TRUST_ANCHOR_MISSING"
  | "INVALID_SIGNATURE"
  | "DIGEST_MISMATCH"
  | "BUNDLE_EXPIRED"
  | "BUNDLE_NOT_YET_VALID"
  | "REPLAY_DETECTED"
  | "INVALID_POLICY_SCHEMA"
  | "SANDBOX_LIMIT_EXCEEDED"
  | "INVARIANT_VIOLATION"
  | "EVALUATION_ABORTED";

export class InvariantPolicyError extends KernelError {
  public constructor(
    code: InvariantPolicyErrorCode,
    message: string,
    statusCode = 403,
    details?: Readonly<Record<string, unknown>>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
    this.name = "InvariantPolicyError";
  }
}

export interface TrustAnchor {
  readonly keyId: string;
  readonly keyVersion: number;
  readonly algorithm: "HMAC-SHA256" | "ECDSA-P256" | "Ed25519";
  readonly notBeforeMs: number;
  readonly expiresAtMs: number;
  readonly revoked: boolean;
}

export type PolicyEffect = "allow" | "deny";

export interface InvariantRule {
  readonly id: string;
  readonly effect: PolicyEffect;
  readonly priority: number;
  readonly rolePattern?: string;
  readonly resourcePattern: string;
  readonly actionPattern: string;
  readonly conditionDigestHex?: string;
  readonly invariant: boolean;
  readonly obligations?: readonly string[];
}

export interface SignedPolicyBundle {
  readonly bundleId: string;
  readonly version: string;
  readonly issuerId: string;
  readonly keyId: string;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly nonce: string;
  readonly payloadDigestHex: string;
  readonly signatureHex: string;
  readonly policies: readonly InvariantRule[];
}

export interface AccessRequest {
  readonly subjectId: string;
  readonly roles: readonly string[];
  readonly action: string;
  readonly resource: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly proofNonce?: string;
}

export interface PolicyDecision {
  readonly effect: PolicyEffect;
  readonly reasonCode: string;
  readonly matchedRuleIds: readonly string[];
  readonly violatedInvariantIds: readonly string[];
  readonly obligations: readonly string[];
  readonly bundleDigestHex: string;
  readonly evaluatedAtMs: number;
}

export interface SandboxLimits {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxSteps: number;
  readonly maxRulesEvaluated: number;
}

export const DEFAULT_SANDBOX_LIMITS: SandboxLimits = Object.freeze({
  maxDepth: 16,
  maxNodes: 256,
  maxSteps: 1024,
  maxRulesEvaluated: 512
});
