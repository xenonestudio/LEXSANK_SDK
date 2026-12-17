// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { digestHex, timingSafeEqualBytes } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { SecurityError } from "./policy-types.js";

export const RFC9266_EXPORTER_LABEL = "EXPORTER-Channel-Binding";
export const RFC9266_EXPORTER_LENGTH = 32;

export interface TlsExporterPort {
  exportKeyingMaterial(label: string, length: number): Promise<Uint8Array>;
}

export class TlsChannelBindingEngine {
  public async deriveBindingToken(exporter: TlsExporterPort): Promise<Result<Uint8Array, SecurityError>> {
    try {
      const bytes = await exporter.exportKeyingMaterial(
        RFC9266_EXPORTER_LABEL,
        RFC9266_EXPORTER_LENGTH
      );
      if (bytes.byteLength !== RFC9266_EXPORTER_LENGTH) {
        return err(
          new SecurityError(
            "CHANNEL_BINDING_MISMATCH",
            `Longitud invalida de tls-exporter: ${bytes.byteLength}.`,
            403
          )
        );
      }
      return ok(Uint8Array.from(bytes));
    } catch (e) {
      return err(
        new SecurityError("CHANNEL_BINDING_MISMATCH", `Error exportando tls-exporter: ${String(e)}`, 403)
      );
    }
  }

  public verifyBinding(expected: Uint8Array, presented: Uint8Array): Result<void, SecurityError> {
    if (
      expected.byteLength !== RFC9266_EXPORTER_LENGTH ||
      presented.byteLength !== RFC9266_EXPORTER_LENGTH ||
      !timingSafeEqualBytes(expected, presented)
    ) {
      return err(
        new SecurityError("CHANNEL_BINDING_MISMATCH", "Channel binding RFC 9266 no coincide.", 403)
      );
    }
    return ok(undefined);
  }

  public async fingerprintBindingHex(bindingBytes: Uint8Array): Promise<string> {
    return digestHex("SHA-256", bindingBytes);
  }
}
