// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { zeroize } from "@lexsank/core-crypto";
import { BoundedHlcClock, SystemClock, type ClockProvider } from "@lexsank/core-time";
import type { SecurityAuditSink } from "./policy-types.js";
import type { TenantId } from "./tenant-partition.js";

export interface ActiveSessionHandle {
  readonly sessionId: string;
  readonly tenantId: TenantId;
  readonly abortController: AbortController;
  readonly ephemeralBuffers: readonly Uint8Array[];
  sendTcpRst(): Promise<void> | void;
}

export interface KillSwitchHooks {
  revokeSession(sessionId: string, tenantId: TenantId, reason: string): Promise<void> | void;
  auditSink?: SecurityAuditSink;
}

export class FulminantSessionKillSwitch {
  readonly #hooks: KillSwitchHooks;
  readonly #clock: ClockProvider;
  readonly #hlc: BoundedHlcClock;
  #seq = 0;

  constructor(nodeId: string, hooks: KillSwitchHooks, clock?: ClockProvider) {
    this.#hooks = hooks;
    this.#clock = clock ?? new SystemClock();
    this.#hlc = new BoundedHlcClock(nodeId, this.#clock);
  }

  /**
   * Secuencia atomica de 5 pasos: abortar flujo, TCP RST, zeroizar buffers, revocar y auditar.
   */
  public async terminate(handle: ActiveSessionHandle, reason: string): Promise<void> {
    handle.abortController.abort(reason);
    try {
      await handle.sendTcpRst();
    } catch {
      // Continuar con zeroizacion y revocacion incluso si el socket ya cayo.
    }
    for (const buf of handle.ephemeralBuffers) {
      zeroize(buf);
    }
    await this.#hooks.revokeSession(handle.sessionId, handle.tenantId, reason);
    if (this.#hooks.auditSink) {
      await this.#hooks.auditSink.emit({
        eventId: `kill-${++this.#seq}-${this.#clock.nowMs()}`,
        tenantId: handle.tenantId,
        action: "SESSION_KILL_SWITCH",
        outcome: "KILL",
        reason,
        hlc: this.#hlc.now(),
        metadata: { sessionId: handle.sessionId },
      });
    }
  }
}

export class GuardedTls13EnclaveChannel {
  readonly #handle: ActiveSessionHandle;
  readonly #killSwitch: FulminantSessionKillSwitch;
  #terminated = false;

  constructor(handle: ActiveSessionHandle, killSwitch: FulminantSessionKillSwitch) {
    this.#handle = handle;
    this.#killSwitch = killSwitch;
  }

  public get isTerminated(): boolean {
    return this.#terminated;
  }

  public async kill(reason: string): Promise<void> {
    if (this.#terminated) return;
    this.#terminated = true;
    await this.#killSwitch.terminate(this.#handle, reason);
  }
}
