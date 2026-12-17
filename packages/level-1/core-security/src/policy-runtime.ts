// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import type { Result } from "@lexsank/core-kernel";
import type { SecurityError } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export type PolicyExecutionMode = "COMPILED_WASM" | "INTERPRETED_IR";

export interface CompiledWasmArtifact {
  readonly mode: "COMPILED_WASM";
  readonly wasmBytes: Uint8Array;
  readonly entrypoint: string;
  readonly abiVersion: string;
}

export interface PolicyConditionNode {
  readonly field: string;
  readonly operator: "EQ" | "NEQ" | "IN" | "NOT_IN" | "GTE" | "LTE" | "CONTAINS";
  readonly value: unknown;
}

export interface InterpretedIrRule {
  readonly ruleId: string;
  readonly effect: "ALLOW" | "DENY";
  readonly priority: number;
  readonly conditions: readonly PolicyConditionNode[];
  readonly obligations?: readonly PolicyObligation[];
}

export interface InterpretedIrArtifact {
  readonly mode: "INTERPRETED_IR";
  readonly rules: readonly InterpretedIrRule[];
}

export interface SignedPolicyBundle {
  readonly bundleId: string;
  readonly tenantId: TenantId;
  readonly revision: number;
  readonly epoch: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
  readonly artifact: CompiledWasmArtifact | InterpretedIrArtifact;
  readonly sha256Hex: string;
  readonly signatureHex: string;
}

export interface PolicyObligation {
  readonly kind: "REDACT_FIELD" | "REQUIRE_MFA" | "AUDIT_IMMUTABLE" | "RATE_LIMIT";
  readonly parameters: Readonly<Record<string, string | number | boolean>>;
}

export interface RawPolicyEngineOutput {
  readonly allow: boolean;
  readonly matchedRuleIds: readonly string[];
  readonly reason: string;
  readonly obligations: readonly PolicyObligation[];
  readonly executionMode: PolicyExecutionMode;
  readonly evaluationDurationUs: number;
}

export interface PolicyRuntimePort {
  loadBundle(bundle: SignedPolicyBundle): Promise<Result<void, SecurityError>>;
  evaluate(
    tenantId: TenantId,
    input: Readonly<Record<string, unknown>>
  ): Promise<Result<RawPolicyEngineOutput, SecurityError>>;
  getActiveRevision(tenantId: TenantId): number | undefined;
}
