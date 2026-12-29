// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import {
  assertActiveContext,
  err,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { SafetyError } from "./types.js";

export interface KillSwitchRecord {
  readonly scope: string;
  readonly active: boolean;
  readonly reason: string;
  readonly actorId?: string;
  readonly changedAtIso: string;
}

export class SafetyKillSwitch {
  private readonly activeScopes = new Map<string, KillSwitchRecord>();
  private readonly history: KillSwitchRecord[] = [];
  private readonly clock: ClockProvider;
  private readonly maxHistory: number;

  public constructor(clock: ClockProvider = new SystemClock(), maxHistory = 256) {
    this.clock = clock;
    this.maxHistory = Math.max(1, maxHistory);
  }

  public trip(scope: string, reason: string, ctx: ExecutionContext): Result<KillSwitchRecord, SafetyError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new SafetyError(ctx.signal?.aborted ? "SAFETY_ABORTED" : "SAFETY_INVALID_ARGUMENT", active.error.message, active.error.statusCode));
    }
    const cleanScope = scope.trim();
    if (!cleanScope) {
      return err(new SafetyError("SAFETY_INVALID_ARGUMENT", "Kill-switch scope must not be empty", 400));
    }
    const safeReason = String(redactObject(reason.trim() || "MANUAL_HALT"));
    const record: KillSwitchRecord = {
      scope: cleanScope,
      active: true,
      reason: safeReason,
      ...(ctx.actorId ? { actorId: ctx.actorId } : {}),
      changedAtIso: this.clock.nowIso()
    };
    this.activeScopes.set(cleanScope, record);
    this.appendHistory(record);
    return ok(record);
  }

  public reset(scope: string, reason: string, ctx: ExecutionContext): Result<KillSwitchRecord, SafetyError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new SafetyError(ctx.signal?.aborted ? "SAFETY_ABORTED" : "SAFETY_INVALID_ARGUMENT", active.error.message, active.error.statusCode));
    }
    const cleanScope = scope.trim();
    if (!cleanScope) {
      return err(new SafetyError("SAFETY_INVALID_ARGUMENT", "Kill-switch scope must not be empty", 400));
    }
    const record: KillSwitchRecord = {
      scope: cleanScope,
      active: false,
      reason: String(redactObject(reason.trim() || "MANUAL_RESET")),
      ...(ctx.actorId ? { actorId: ctx.actorId } : {}),
      changedAtIso: this.clock.nowIso()
    };
    this.activeScopes.delete(cleanScope);
    this.appendHistory(record);
    return ok(record);
  }

  public isTripped(tenantId: string): boolean {
    return this.activeScopes.has("*") || this.activeScopes.has(tenantId);
  }

  public assertOperational(ctx: ExecutionContext): Result<void, SafetyError> {
    const active = assertActiveContext(ctx);
    if (!active.ok) {
      return err(new SafetyError(ctx.signal?.aborted ? "SAFETY_ABORTED" : "SAFETY_INVALID_ARGUMENT", active.error.message, active.error.statusCode));
    }
    const globalRec = this.activeScopes.get("*");
    if (globalRec) {
      return err(new SafetyError("SAFETY_KILL_SWITCH_ACTIVE", `Global kill-switch active: ${globalRec.reason}`, 503));
    }
    const tenantRec = this.activeScopes.get(ctx.tenantId);
    if (tenantRec) {
      return err(
        new SafetyError("SAFETY_KILL_SWITCH_ACTIVE", `Tenant kill-switch active: ${tenantRec.reason}`, 503, {
          tenantId: ctx.tenantId
        })
      );
    }
    return ok(undefined);
  }

  public getHistory(): readonly KillSwitchRecord[] {
    return this.history.slice();
  }

  private appendHistory(record: KillSwitchRecord): void {
    if (this.history.length >= this.maxHistory) {
      this.history.splice(0, 1);
    }
    this.history.push(record);
  }
}
