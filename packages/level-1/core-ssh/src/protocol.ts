// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import { createSshError, type SshError } from "./errors.js";
import { DEFAULT_SSH_ALGORITHMS, type SshAlgorithmPreferences } from "./types.js";

const BANNER_RE = /^SSH-2\.0-[A-Za-z0-9._-]+(?: [^\r\n]{0,128})?$/;

export function validateSshBanner(raw: string): Result<string, SshError> {
  const trimmed = raw.replace(/\r?\n$/, "");
  if (trimmed.length > 255 || !BANNER_RE.test(trimmed)) {
    return err(createSshError("SSH_BANNER_INVALID", "Invalid SSH-2.0 identification banner."));
  }
  return ok(trimmed);
}

export interface NegotiatedAlgorithms {
  readonly kex: string;
  readonly hostKey: string;
  readonly cipher: string;
  readonly mac: string;
  readonly compression: string;
}

function firstMatch(clientList: readonly string[], serverList: readonly string[]): string | undefined {
  for (const algo of clientList) {
    if (serverList.includes(algo)) return algo;
  }
  return undefined;
}

export function negotiateAlgorithms(
  peer: SshAlgorithmPreferences,
  local: SshAlgorithmPreferences = DEFAULT_SSH_ALGORITHMS
): Result<NegotiatedAlgorithms, SshError> {
  const kex = firstMatch(peer.kex, local.kex);
  const hostKey = firstMatch(peer.hostKey, local.hostKey);
  const cipher = firstMatch(peer.cipher, local.cipher);
  const mac = firstMatch(peer.mac, local.mac);
  const compression = firstMatch(peer.compression, local.compression);

  if (!kex || !hostKey || !cipher || !mac || !compression) {
    return err(
      createSshError("SSH_ALGO_NEGOTIATION_FAILED", "No mutually acceptable secure SSH algorithms found.")
    );
  }
  return ok({ kex, hostKey, cipher, mac, compression });
}
