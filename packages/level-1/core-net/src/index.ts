// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { redactObject } from "@lexsank/core-canonical";
import { err, KernelError, ok, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export type NetProtocol = "http1" | "http2" | "ws" | "tcp" | "quic";

/**
 * Shared transport-safety URL validator: requires https://, or http:// loopback when explicitly allowed.
 */
export function isAllowedHttpsOrLocalUrl(urlStr: string, allowInsecureLocalhost = false): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === "https:") return true;
    return (
      allowInsecureLocalhost &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

export class NetError extends KernelError {
  public constructor(
    code: "NET_ABORTED" | "NET_RATE_LIMITED" | "NET_HOST_COOLDOWN" | "NET_MUX_FULL" | "NET_NO_PROTOCOL",
    message: string,
    statusCode = 503,
    details?: Record<string, unknown>
  ) {
    super({
      code,
      message,
      statusCode,
      ...(details ? { details: redactObject(details) } : {})
    });
  }
}

export interface BackoffPolicy {
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly jitterRatio: number; // 0..1
  readonly seed?: number;
}

export function computeDeterministicJitterBackoff(
  attempt: number,
  policy: BackoffPolicy
): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const exp = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (safeAttempt - 1));
  const maxJitter = Math.floor(exp * Math.max(0, Math.min(1, policy.jitterRatio)));
  if (maxJitter <= 0) return Math.floor(exp);
  let s = ((policy.seed ?? 0x20261229) ^ Math.imul(safeAttempt, 0x9e3779b1)) >>> 0;
  s = Math.imul(s ^ (s >>> 16), 0x85ebca6b) >>> 0;
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0;
  s = (s ^ (s >>> 16)) >>> 0;
  return Math.floor(exp) + (s % (maxJitter + 1));
}

export interface HostPacingPolicy {
  readonly minIntervalMs: number;
  readonly maxConcurrentPerHost: number;
  readonly banCooldownMs: number;
}

interface HostState {
  inFlight: number;
  lastRequestMs: number;
  cooldownUntilMs: number;
}

/**
 * Prevents IP blocking/throttling via deterministic per-host pacing, concurrency caps & cooldowns.
 */
export class HostPacingGuard {
  private readonly hosts = new Map<string, HostState>();
  private readonly clock: ClockProvider;
  private readonly policy: HostPacingPolicy;

  public constructor(policy: HostPacingPolicy, clock: ClockProvider = new SystemClock()) {
    this.policy = policy;
    this.clock = clock;
  }

  public acquire(host: string): Result<() => void, NetError> {
    const key = host.trim().toLowerCase();
    const now = this.clock.nowMs();
    const state = this.hosts.get(key) ?? { inFlight: 0, lastRequestMs: -Infinity, cooldownUntilMs: 0 };

    if (now < state.cooldownUntilMs) {
      return err(
        new NetError("NET_HOST_COOLDOWN", `Host in cooldown until ${state.cooldownUntilMs}`, 429, { host: key })
      );
    }
    if (state.inFlight >= this.policy.maxConcurrentPerHost) {
      return err(
        new NetError("NET_RATE_LIMITED", `Max concurrent requests reached for host`, 429, { host: key })
      );
    }
    if (now - state.lastRequestMs < this.policy.minIntervalMs) {
      return err(
        new NetError("NET_RATE_LIMITED", `Minimum pacing interval not elapsed`, 429, { host: key })
      );
    }

    state.inFlight++;
    state.lastRequestMs = now;
    this.hosts.set(key, state);

    let released = false;
    return ok(() => {
      if (released) return;
      released = true;
      state.inFlight = Math.max(0, state.inFlight - 1);
    });
  }

  public reportBlockSignal(host: string, retryAfterMs?: number): void {
    const key = host.trim().toLowerCase();
    const now = this.clock.nowMs();
    const state = this.hosts.get(key) ?? { inFlight: 0, lastRequestMs: -Infinity, cooldownUntilMs: 0 };
    const waitMs = Math.max(this.policy.banCooldownMs, retryAfterMs ?? 0);
    state.cooldownUntilMs = Math.max(state.cooldownUntilMs, now + waitMs);
    this.hosts.set(key, state);
  }
}

export interface MultiplexedChannelHandle {
  readonly id: number;
  readonly protocol: NetProtocol;
  readonly topic: string;
}

export class NetProtocolMultiplexer {
  private readonly supported: readonly NetProtocol[];
  private readonly channels = new Map<number, MultiplexedChannelHandle>();
  private readonly maxChannels: number;
  private nextId = 1;

  public constructor(supported: readonly NetProtocol[], maxChannels = 1024) {
    this.supported = supported;
    this.maxChannels = Math.max(1, maxChannels);
  }

  public negotiate(preferred: readonly NetProtocol[]): Result<NetProtocol, NetError> {
    for (const p of preferred) {
      if (this.supported.includes(p)) return ok(p);
    }
    return err(new NetError("NET_NO_PROTOCOL", "No mutually supported protocol found", 502));
  }

  public openChannel(topic: string, preferred: readonly NetProtocol[]): Result<MultiplexedChannelHandle, NetError> {
    if (this.channels.size >= this.maxChannels) {
      return err(new NetError("NET_MUX_FULL", `Multiplexer channel limit (${this.maxChannels}) reached`, 429));
    }
    const proto = this.negotiate(preferred);
    if (!proto.ok) return proto;
    const handle: MultiplexedChannelHandle = {
      id: this.nextId++,
      protocol: proto.value,
      topic
    };
    this.channels.set(handle.id, handle);
    return ok(handle);
  }

  public closeChannel(channelId: number): boolean {
    return this.channels.delete(channelId);
  }

  public get activeChannels(): number {
    return this.channels.size;
  }
}
