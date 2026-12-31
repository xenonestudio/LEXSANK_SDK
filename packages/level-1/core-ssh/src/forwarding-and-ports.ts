// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { createSshError, type SshError } from "./errors.js";
import type { SshCertificateDescriptor, SshPublicKeyDescriptor } from "./types.js";

export interface SshForwardRule {
  readonly targetPattern: string;
  readonly allowedPorts?: readonly number[];
  readonly effect: "allow" | "deny";
}

export class ForwardPolicyEngine {
  private readonly rules: readonly SshForwardRule[];

  public constructor(rules: readonly SshForwardRule[]) {
    this.rules = [...rules];
  }

  /**
   * Fail-closed deny-overrides policy check using safe anti-ReDoS glob matching.
   */
  public evaluate(host: string, port: number): Result<void, SshError> {
    let allowed = false;
    for (const rule of this.rules) {
      if (!matchesPattern(rule.targetPattern, host, ".")) continue;
      if (rule.allowedPorts && !rule.allowedPorts.includes(port)) continue;
      if (rule.effect === "deny") {
        return err(createSshError("SSH_FORWARD_POLICY_DENIED", `Port forward denied to ${host}:${port}.`));
      }
      allowed = true;
    }
    if (!allowed) {
      return err(createSshError("SSH_FORWARD_POLICY_DENIED", `No allow rule matches ${host}:${port}.`));
    }
    return ok(undefined);
  }
}

export interface SshTransportPort {
  readonly id: string;
  send(frame: Uint8Array, ctx: ExecutionContext): Promise<Result<void, SshError>>;
  receive(ctx: ExecutionContext): Promise<Result<Uint8Array | null, SshError>>;
  close(reason: string, ctx: ExecutionContext): Promise<Result<void, SshError>>;
}

export interface SshKeyProviderPort {
  listKeys(ctx: ExecutionContext): Promise<Result<readonly SshPublicKeyDescriptor[], SshError>>;
  sign(fingerprintSha256: string, payload: Uint8Array, ctx: ExecutionContext): Promise<Result<Uint8Array, SshError>>;
  verify(publicKey: SshPublicKeyDescriptor, payload: Uint8Array, signature: Uint8Array, ctx: ExecutionContext): Promise<Result<boolean, SshError>>;
}

export interface SshHostKeyVerifierPort {
  verifyHostKey(
    host: string,
    port: number,
    key: SshPublicKeyDescriptor,
    cert: SshCertificateDescriptor | undefined,
    ctx: ExecutionContext
  ): Promise<Result<boolean, SshError>>;
  isCaTrusted(caFingerprintSha256: string, certType: "user" | "host", ctx: ExecutionContext): Promise<Result<boolean, SshError>>;
  isRevoked(caFingerprintSha256: string, serial: string, ctx: ExecutionContext): Promise<Result<boolean, SshError>>;
}
