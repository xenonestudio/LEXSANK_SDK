// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-31 | Editado: 2026-12-31

import { err, ok, type Result } from "@lexsank/core-kernel";
import type { ClockProvider } from "@lexsank/core-time";
import { createSshError, type SshError } from "./errors.js";
import type { SshCertificateDescriptor } from "./types.js";

const SUPPORTED_CRITICAL_OPTIONS = new Set(["force-command", "source-address"]);

export interface CertificateValidationOptions {
  readonly expectedPrincipal: string;
  readonly expectedType: "user" | "host";
  readonly caTrusted: boolean;
  readonly revoked: boolean;
  readonly clock: ClockProvider;
}

export function validateOpenSshCertificate(
  cert: SshCertificateDescriptor,
  options: CertificateValidationOptions
): Result<void, SshError> {
  if (!options.caTrusted) {
    return err(createSshError("SSH_CERT_CA_UNTRUSTED", "Certificate CA fingerprint is not trusted."));
  }
  if (options.revoked) {
    return err(createSshError("SSH_CERT_REVOKED", "Certificate has been revoked."));
  }
  if (cert.certType !== options.expectedType) {
    return err(createSshError("SSH_AUTH_FAILED", `Certificate type mismatch: expected ${options.expectedType}.`));
  }
  const nowMs = options.clock.nowMs();
  if (nowMs < cert.validAfterMs) {
    return err(createSshError("SSH_CERT_NOT_YET_VALID", "Certificate is not yet valid."));
  }
  if (nowMs >= cert.validBeforeMs) {
    return err(createSshError("SSH_CERT_EXPIRED", "Certificate has expired."));
  }
  if (!cert.validPrincipals.includes(options.expectedPrincipal)) {
    return err(createSshError("SSH_CERT_PRINCIPAL_MISMATCH", "Certificate does not authorize requested principal."));
  }
  for (const key of Object.keys(cert.criticalOptions)) {
    if (!SUPPORTED_CRITICAL_OPTIONS.has(key)) {
      return err(createSshError("SSH_CERT_CRITICAL_OPTION_UNSUPPORTED", `Unsupported critical option '${key}'.`));
    }
  }
  return ok(undefined);
}

export type SshChannelKind = "exec" | "shell" | "subsystem" | "direct-tcpip" | "forwarded-tcpip";

export interface SshChannelState {
  readonly channelId: number;
  readonly kind: SshChannelKind;
  readonly localWindowBytes: number;
  readonly remoteWindowBytes: number;
  readonly closed: boolean;
}

export class SshChannelManager {
  private readonly maxChannels: number;
  private readonly initialWindowBytes: number;
  private readonly maxWindowBytes: number;
  private nextId = 1;
  private readonly channels = new Map<number, SshChannelState>();

  public constructor(maxChannels = 64, initialWindowBytes = 2 * 1024 * 1024, maxWindowBytes = 8 * 1024 * 1024) {
    this.maxChannels = maxChannels;
    this.initialWindowBytes = initialWindowBytes;
    this.maxWindowBytes = maxWindowBytes;
  }

  public open(kind: SshChannelKind): Result<SshChannelState, SshError> {
    if (this.channels.size >= this.maxChannels) {
      return err(createSshError("SSH_CHANNEL_LIMIT_EXCEEDED", `Max SSH channels (${this.maxChannels}) reached.`));
    }
    const ch: SshChannelState = {
      channelId: this.nextId++,
      kind,
      localWindowBytes: this.initialWindowBytes,
      remoteWindowBytes: this.initialWindowBytes,
      closed: false
    };
    this.channels.set(ch.channelId, ch);
    return ok(ch);
  }

  public consumeRemoteWindow(channelId: number, bytes: number): Result<SshChannelState, SshError> {
    const ch = this.channels.get(channelId);
    if (!ch || ch.closed) return err(createSshError("SSH_CHANNEL_CLOSED", `Channel ${channelId} is closed.`));
    if (bytes > ch.remoteWindowBytes) {
      return err(createSshError("SSH_CHANNEL_WINDOW_EXHAUSTED", "Channel remote flow-control window exhausted."));
    }
    const updated: SshChannelState = { ...ch, remoteWindowBytes: ch.remoteWindowBytes - bytes };
    this.channels.set(channelId, updated);
    return ok(updated);
  }

  public adjustRemoteWindow(channelId: number, delta: number): Result<SshChannelState, SshError> {
    const ch = this.channels.get(channelId);
    if (!ch || ch.closed) return err(createSshError("SSH_CHANNEL_CLOSED", `Channel ${channelId} is closed.`));
    const next = Math.min(this.maxWindowBytes, ch.remoteWindowBytes + Math.max(0, delta));
    const updated: SshChannelState = { ...ch, remoteWindowBytes: next };
    this.channels.set(channelId, updated);
    return ok(updated);
  }

  public close(channelId: number): void {
    this.channels.delete(channelId);
  }

  public activeCount(): number {
    return this.channels.size;
  }
}
