// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { err, KernelError, ok, type Result } from "@lexsank/core-kernel";
import type { TransportTier } from "./cooperative-topology.js";

export type LinkLifecycleState =
  | "DISCONNECTED"
  | "BACKOFF_WAITING"
  | "HANDSHAKE_SYNC"
  | "ANTI_ENTROPY_CATCHUP"
  | "CONVERGED"
  | "CIRCUIT_OPEN";

export interface ReconnectPolicy {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly maxConsecutiveFailures: number;
  readonly circuitResetTimeoutMs: number;
  readonly handshakeTimeoutMs: number;
}

export interface LinkSessionSnapshot {
  readonly targetReplicaId: string;
  readonly tier: TransportTier;
  readonly state: LinkLifecycleState;
  readonly attemptCount: number;
  readonly consecutiveFailures: number;
  readonly nextRetryAtMs: number;
  readonly circuitOpenedAtMs?: number;
  readonly resumeToken?: string;
  readonly lastConvergedAtMs?: number;
}

export class ReconnectOrchestratorError extends KernelError {
  public constructor(code: string, message: string, details?: Record<string, unknown>) {
    super({ code, message, statusCode: 503, ...(details ? { details } : {}) });
    this.name = "ReconnectOrchestratorError";
  }
}

export class AdaptiveReconnectOrchestrator {
  private readonly sessions = new Map<string, LinkSessionSnapshot>();
  private readonly policy: ReconnectPolicy;

  public constructor(
    public readonly localReplicaId: string,
    policy?: Partial<ReconnectPolicy>
  ) {
    this.policy = {
      baseDelayMs: policy?.baseDelayMs ?? 250,
      maxDelayMs: policy?.maxDelayMs ?? 30_000,
      maxConsecutiveFailures: policy?.maxConsecutiveFailures ?? 6,
      circuitResetTimeoutMs: policy?.circuitResetTimeoutMs ?? 60_000,
      handshakeTimeoutMs: policy?.handshakeTimeoutMs ?? 5_000
    };
  }

  public registerTarget(targetReplicaId: string, tier: TransportTier): LinkSessionSnapshot {
    const existing = this.sessions.get(targetReplicaId);
    if (existing) return existing;
    const initial: LinkSessionSnapshot = {
      targetReplicaId,
      tier,
      state: "DISCONNECTED",
      attemptCount: 0,
      consecutiveFailures: 0,
      nextRetryAtMs: 0
    };
    this.sessions.set(targetReplicaId, initial);
    return initial;
  }

  public scheduleNextAttempt(
    targetReplicaId: string,
    nowMs: number,
    entropySeed: number
  ): Result<LinkSessionSnapshot, ReconnectOrchestratorError> {
    const session = this.sessions.get(targetReplicaId);
    if (!session) {
      return err(
        new ReconnectOrchestratorError("UNKNOWN_TARGET_REPLICA", `Target replica not registered: ${targetReplicaId}`)
      );
    }

    if (session.state === "CIRCUIT_OPEN") {
      const openedAt = session.circuitOpenedAtMs ?? nowMs;
      if (nowMs - openedAt < this.policy.circuitResetTimeoutMs) return ok(session);
    }

    const attempt = session.attemptCount + 1;
    const expCap = Math.min(
      this.policy.maxDelayMs,
      this.policy.baseDelayMs * Math.pow(2, Math.min(attempt - 1, 10))
    );
    const normalizedEntropy = Math.abs(Math.sin(entropySeed + attempt * 31));
    const jitteredDelay = Math.max(
      Math.round(this.policy.baseDelayMs * 0.5),
      Math.round(normalizedEntropy * expCap)
    );

    const updated: LinkSessionSnapshot = {
      ...session,
      state: "BACKOFF_WAITING",
      attemptCount: attempt,
      nextRetryAtMs: nowMs + jitteredDelay
    };
    this.sessions.set(targetReplicaId, updated);
    return ok(updated);
  }

  public markHandshakeStarted(
    targetReplicaId: string
  ): Result<LinkSessionSnapshot, ReconnectOrchestratorError> {
    const session = this.sessions.get(targetReplicaId);
    if (!session) {
      return err(new ReconnectOrchestratorError("UNKNOWN_TARGET_REPLICA", "Target replica not found."));
    }
    const updated: LinkSessionSnapshot = { ...session, state: "HANDSHAKE_SYNC" };
    this.sessions.set(targetReplicaId, updated);
    return ok(updated);
  }

  public markHandshakeSucceeded(
    targetReplicaId: string,
    resumeToken?: string
  ): Result<LinkSessionSnapshot, ReconnectOrchestratorError> {
    const session = this.sessions.get(targetReplicaId);
    if (!session) {
      return err(new ReconnectOrchestratorError("UNKNOWN_TARGET_REPLICA", "Target replica not found."));
    }
    const { circuitOpenedAtMs: _ignored, ...base } = session;
    const resolvedToken = resumeToken ?? session.resumeToken;
    const updated: LinkSessionSnapshot = {
      ...base,
      state: "ANTI_ENTROPY_CATCHUP",
      consecutiveFailures: 0,
      ...(resolvedToken !== undefined ? { resumeToken: resolvedToken } : {})
    };
    this.sessions.set(targetReplicaId, updated);
    return ok(updated);
  }

  public markConverged(
    targetReplicaId: string,
    nowMs: number,
    resumeToken?: string
  ): Result<LinkSessionSnapshot, ReconnectOrchestratorError> {
    const session = this.sessions.get(targetReplicaId);
    if (!session) {
      return err(new ReconnectOrchestratorError("UNKNOWN_TARGET_REPLICA", "Target replica not found."));
    }
    const { circuitOpenedAtMs: _ignored, ...base } = session;
    const resolvedToken = resumeToken ?? session.resumeToken;
    const updated: LinkSessionSnapshot = {
      ...base,
      state: "CONVERGED",
      attemptCount: 0,
      consecutiveFailures: 0,
      nextRetryAtMs: 0,
      lastConvergedAtMs: nowMs,
      ...(resolvedToken !== undefined ? { resumeToken: resolvedToken } : {})
    };
    this.sessions.set(targetReplicaId, updated);
    return ok(updated);
  }

  public recordFailure(
    targetReplicaId: string,
    nowMs: number,
    entropySeed: number
  ): Result<LinkSessionSnapshot, ReconnectOrchestratorError> {
    const session = this.sessions.get(targetReplicaId);
    if (!session) {
      return err(new ReconnectOrchestratorError("UNKNOWN_TARGET_REPLICA", "Target replica not found."));
    }

    const failures = session.consecutiveFailures + 1;
    if (failures >= this.policy.maxConsecutiveFailures) {
      const opened: LinkSessionSnapshot = {
        ...session,
        state: "CIRCUIT_OPEN",
        consecutiveFailures: failures,
        circuitOpenedAtMs: nowMs,
        nextRetryAtMs: nowMs + this.policy.circuitResetTimeoutMs
      };
      this.sessions.set(targetReplicaId, opened);
      return ok(opened);
    }

    this.sessions.set(targetReplicaId, {
      ...session,
      state: "DISCONNECTED",
      consecutiveFailures: failures
    });
    return this.scheduleNextAttempt(targetReplicaId, nowMs, entropySeed);
  }

  public getDueReconnectTargets(nowMs: number): readonly LinkSessionSnapshot[] {
    const due: LinkSessionSnapshot[] = [];
    for (const session of this.sessions.values()) {
      if (
        (session.state === "DISCONNECTED" ||
          session.state === "BACKOFF_WAITING" ||
          session.state === "CIRCUIT_OPEN") &&
        session.nextRetryAtMs <= nowMs
      ) {
        due.push(session);
      }
    }
    return due;
  }
}
