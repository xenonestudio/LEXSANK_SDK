// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex, timingSafeEqualHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";
import { matchesPattern } from "@lexsank/core-patterns";
import { InMemoryIdempotencyStore, SlidingWindowRateLimiter } from "@lexsank/core-resilience";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";

export interface BoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FaceDetectionFrame {
  readonly frameId: string;
  readonly bbox: BoundingBox;
  readonly confidence: number;
  readonly timestampMs: number;
}

export class FaceMappingError extends KernelError {
  public constructor(
    code:
      | "INFERENCE_ABORTED"
      | "ROUTE_DENIED"
      | "INVALID_EMBEDDING"
      | "INFERENCE_QUOTA_EXCEEDED"
      | "LIVENESS_FAILED"
      | "LIVENESS_REPLAY_DETECTED"
      | "MODEL_INTEGRITY_FAILED",
    message: string,
    statusCode = 400
  ) {
    super({ code, message, statusCode });
    this.name = "FaceMappingError";
  }
}

export function verifyModelArtifactIntegrity(
  expectedSha256: string,
  actualSha256: string
): Result<true, FaceMappingError> {
  if (expectedSha256.trim().length !== 64 || !timingSafeEqualHex(expectedSha256.trim(), actualSha256.trim())) {
    return err(new FaceMappingError("MODEL_INTEGRITY_FAILED", "Model artifact SHA-256 mismatch", 403));
  }
  return ok(true);
}

export interface LivenessAttestation {
  readonly challengeNonce: string;
  readonly livenessScore: number;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

export class LivenessVerifier {
  private readonly clock: ClockProvider;
  private readonly minScore: number;
  private readonly usedNonces: InMemoryIdempotencyStore<boolean>;

  public constructor(options?: { clock?: ClockProvider; minScore?: number; maxEntries?: number; nonceTtlMs?: number }) {
    this.clock = options?.clock ?? new SystemClock();
    this.minScore = options?.minScore ?? 0.85;
    this.usedNonces = new InMemoryIdempotencyStore<boolean>({
      maxEntries: options?.maxEntries ?? 1024,
      defaultTtlMs: options?.nonceTtlMs ?? 120_000,
      clock: this.clock
    });
  }

  public verify(attestation: LivenessAttestation, context: ExecutionContext): Result<true, FaceMappingError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) return err(new FaceMappingError("INFERENCE_ABORTED", ctx.error.message, 499));

    const now = this.clock.nowMs();
    if (!attestation.challengeNonce.trim() || now > attestation.expiresAtMs || attestation.issuedAtMs > now + 5_000) {
      return err(new FaceMappingError("LIVENESS_FAILED", "Liveness challenge expired or invalid", 401));
    }
    if (this.usedNonces.get(attestation.challengeNonce)) {
      return err(new FaceMappingError("LIVENESS_REPLAY_DETECTED", "Liveness challenge nonce already consumed", 409));
    }
    if (!Number.isFinite(attestation.livenessScore) || attestation.livenessScore < this.minScore) {
      return err(new FaceMappingError("LIVENESS_FAILED", "Liveness score below threshold (possible deepfake/spoof)", 403));
    }

    this.usedNonces.set(attestation.challengeNonce, true);
    return ok(true);
  }
}

export async function computeTemplateFingerprintSha256(
  normalizedEmbedding: readonly number[],
  modelVersion: string
): Promise<Result<string, FaceMappingError>> {
  if (normalizedEmbedding.length === 0) {
    return err(new FaceMappingError("INVALID_EMBEDDING", "Embedding must not be empty", 400));
  }
  for (const v of normalizedEmbedding) {
    if (!Number.isFinite(v)) {
      return err(new FaceMappingError("INVALID_EMBEDDING", "Embedding contains non-finite numbers", 400));
    }
  }
  const payload = canonicalJson({
    modelVersion,
    embedding: normalizedEmbedding.map((v) => Number(v.toFixed(6)))
  });
  const hash = await digestHex("SHA-256", payload);
  return ok(hash);
}

export function computeIoU(a: BoundingBox, b: BoundingBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter === 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union <= 0 ? 0 : inter / union;
}

interface TrackState {
  readonly trackId: string;
  readonly bbox: BoundingBox;
  readonly lastSeenMs: number;
}

export class TemporalFaceTracker {
  private readonly tracks = new Map<string, TrackState>();
  private readonly clock: ClockProvider;
  private readonly maxIdleMs: number;
  private readonly iouThreshold: number;
  private readonly maxTracks: number;
  private seq = 0;

  public constructor(options?: {
    clock?: ClockProvider;
    maxIdleMs?: number;
    iouThreshold?: number;
    maxTracks?: number;
  }) {
    this.clock = options?.clock ?? new SystemClock();
    this.maxIdleMs = options?.maxIdleMs ?? 1500;
    this.iouThreshold = options?.iouThreshold ?? 0.35;
    this.maxTracks = Math.max(1, options?.maxTracks ?? 128);
  }

  public update(bbox: BoundingBox): string {
    const now = this.clock.nowMs();
    for (const [id, st] of this.tracks.entries()) {
      if (now - st.lastSeenMs > this.maxIdleMs) {
        this.tracks.delete(id);
      }
    }

    let bestId: string | undefined;
    let bestIoU = this.iouThreshold;
    for (const [id, st] of this.tracks.entries()) {
      const score = computeIoU(st.bbox, bbox);
      if (score >= bestIoU) {
        bestIoU = score;
        bestId = id;
      }
    }

    if (!bestId && this.tracks.size >= this.maxTracks) {
      const oldest = this.tracks.keys().next().value;
      if (oldest !== undefined) this.tracks.delete(oldest);
    }

    const trackId = bestId ?? `trk_${++this.seq}`;
    this.tracks.delete(trackId);
    this.tracks.set(trackId, { trackId, bbox, lastSeenMs: now });
    return trackId;
  }
}

export type InferenceTarget = "local_webgpu" | "local_wasm" | "server_cloud";

export interface InferencePolicyRule {
  readonly pattern: string;
  readonly target: InferenceTarget;
}

export class InferenceGovernanceRouter {
  private readonly rules: readonly InferencePolicyRule[];
  private readonly quotaLimiter: SlidingWindowRateLimiter | undefined;

  public constructor(rules: readonly InferencePolicyRule[], quotaLimiter?: SlidingWindowRateLimiter) {
    this.rules = rules;
    this.quotaLimiter = quotaLimiter;
  }

  public route(
    operationPath: string,
    context: ExecutionContext
  ): Result<InferenceTarget, FaceMappingError> {
    const ctx = assertActiveContext(context);
    if (!ctx.ok) {
      return err(new FaceMappingError("INFERENCE_ABORTED", ctx.error.message, 499));
    }

    if (this.quotaLimiter) {
      const quota = this.quotaLimiter.consume(`${context.tenantId}:${operationPath}`);
      if (!quota.ok) {
        return err(new FaceMappingError("INFERENCE_QUOTA_EXCEEDED", quota.error.message, 429));
      }
    }

    for (const rule of this.rules) {
      if (matchesPattern(rule.pattern, operationPath, ":")) {
        return ok(rule.target);
      }
    }
    return err(new FaceMappingError("ROUTE_DENIED", `No inference route matched ${operationPath}`, 403));
  }
}
