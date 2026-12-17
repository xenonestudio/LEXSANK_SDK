// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "./policy-types.js";

export type AllowedTls13CipherSuite =
  | "TLS_AES_256_GCM_SHA384"
  | "TLS_CHACHA20_POLY1305_SHA256";

export type AllowedKeyExchangeGroup = "X25519" | "secp384r1";

export interface TlsHandshakeDescriptor {
  readonly protocolVersion: string;
  readonly cipherSuite: string;
  readonly keyExchangeGroup: string;
  readonly usedEarlyData: boolean;
  readonly alpnProtocol?: string;
}

export interface Tls13PolicyConfig {
  readonly allowedCipherSuites: readonly AllowedTls13CipherSuite[];
  readonly allowedGroups: readonly AllowedKeyExchangeGroup[];
  readonly forbidEarlyData: boolean;
}

export const STRICT_TLS13_POLICY: Tls13PolicyConfig = Object.freeze({
  allowedCipherSuites: Object.freeze([
    "TLS_AES_256_GCM_SHA384",
    "TLS_CHACHA20_POLY1305_SHA256",
  ] as const),
  allowedGroups: Object.freeze(["X25519", "secp384r1"] as const),
  forbidEarlyData: true,
});

export class Tls13PolicyEnforcer {
  readonly #config: Tls13PolicyConfig;

  constructor(config: Tls13PolicyConfig = STRICT_TLS13_POLICY) {
    this.#config = config;
  }

  public validate(handshake: TlsHandshakeDescriptor): Result<void, SecurityError> {
    if (handshake.protocolVersion !== "TLSv1.3") {
      return err(
        new SecurityError(
          "TLS_POLICY_VIOLATION",
          `Protocolo rechazado: ${handshake.protocolVersion}. Solo se admite TLSv1.3.`,
          403
        )
      );
    }
    if (
      !this.#config.allowedCipherSuites.includes(
        handshake.cipherSuite as AllowedTls13CipherSuite
      )
    ) {
      return err(
        new SecurityError(
          "TLS_POLICY_VIOLATION",
          `Cipher suite no permitida: ${handshake.cipherSuite}.`,
          403
        )
      );
    }
    if (
      !this.#config.allowedGroups.includes(
        handshake.keyExchangeGroup as AllowedKeyExchangeGroup
      )
    ) {
      return err(
        new SecurityError(
          "TLS_POLICY_VIOLATION",
          `Grupo ECDHE no permitido: ${handshake.keyExchangeGroup}.`,
          403
        )
      );
    }
    if (this.#config.forbidEarlyData && handshake.usedEarlyData) {
      return err(
        new SecurityError(
          "TLS_POLICY_VIOLATION",
          "TLS 1.3 0-RTT early data prohibido por riesgo de replay.",
          403
        )
      );
    }
    return ok(undefined);
  }
}
