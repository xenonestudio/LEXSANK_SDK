// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { WebCryptoHmacService, type HmacKeyDescriptor } from "@lexsank/core-crypto";
import { err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { SystemClock, type ClockProvider } from "@lexsank/core-time";
import { compareHlc, P2pError, type HlcTimestamp } from "./index.js";

/* ============================================================================
 * 1. DDIL Store-and-Forward Queue & Delta Anti-Entropy (Opt-In)
 * ============================================================================ */
export interface DdilEnvelope<TPayload = Uint8Array> {
  readonly id: string;
  readonly priority: number; // Higher = drained first on intermittent links
  readonly byteSize: number;
  readonly enqueuedAtMs: number;
  readonly ttlMs: number;
  readonly hlc: HlcTimestamp;
  readonly payload: TPayload;
}

export class DdilOutboxQueue<TPayload = Uint8Array> {
  private readonly items = new Map<string, DdilEnvelope<TPayload>>();
  private readonly maxEntries: number;
  private readonly clock: ClockProvider;
  private sortedCache: DdilEnvelope<TPayload>[] = [];
  private sortDirty = false;

  public constructor(options?: { readonly maxEntries?: number; readonly clock?: ClockProvider }) {
    this.maxEntries = options?.maxEntries ?? 4096;
    this.clock = options?.clock ?? new SystemClock();
  }

  public size(): number {
    return this.items.size;
  }

  public enqueue(item: Omit<DdilEnvelope<TPayload>, "enqueuedAtMs">): Result<void, P2pError> {
    this.pruneExpired();
    if (this.items.size >= this.maxEntries && !this.items.has(item.id)) {
      // Evict lowest-priority oldest item if queue is full
      let victim: DdilEnvelope<TPayload> | undefined;
      for (const candidate of this.items.values()) {
        if (
          !victim ||
          candidate.priority < victim.priority ||
          (candidate.priority === victim.priority && compareHlc(candidate.hlc, victim.hlc) < 0)
        ) {
          victim = candidate;
        }
      }
      if (victim) {
        if (victim.priority > item.priority) {
          return err(new P2pError("P2P_ABORTED", "DDIL outbox full with higher-priority items", 503));
        }
        this.items.delete(victim.id);
      }
    }

    this.items.set(item.id, {
      ...item,
      enqueuedAtMs: this.clock.nowMs()
    });
    this.sortDirty = true;
    return ok(undefined);
  }

  public pruneExpired(): number {
    const now = this.clock.nowMs();
    let removed = 0;
    for (const [id, entry] of this.items) {
      if (now - entry.enqueuedAtMs > entry.ttlMs) {
        this.items.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) this.sortDirty = true;
    return removed;
  }

  /** Drains highest-priority items fitting within bandwidth budget `maxBytes`. */
  public drainBatch(maxBytes: number): readonly DdilEnvelope<TPayload>[] {
    this.pruneExpired();
    if (maxBytes <= 0 || this.items.size === 0) return [];

    if (this.sortDirty) {
      this.sortedCache = Array.from(this.items.values()).sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return compareHlc(a.hlc, b.hlc);
      });
      this.sortDirty = false;
    }

    const batch: DdilEnvelope<TPayload>[] = [];
    let usedBytes = 0;
    for (const item of this.sortedCache) {
      if (item.byteSize > maxBytes) continue; // Prevent Head-of-Line blocking on bandwidth-capped links
      if (usedBytes + item.byteSize > maxBytes) continue;
      batch.push(item);
      usedBytes += item.byteSize;
    }
    return batch;
  }

  public ack(ids: readonly string[]): number {
    let acked = 0;
    for (const id of ids) {
      if (this.items.delete(id)) acked += 1;
    }
    if (acked > 0) this.sortDirty = true;
    return acked;
  }
}

export function computeMissingDeltas(
  localDigest: ReadonlyMap<string, number>,
  remoteDigest: ReadonlyMap<string, number>
): readonly string[] {
  const missingOrStale: string[] = [];
  for (const [id, remoteVersion] of remoteDigest) {
    const localVersion = localDigest.get(id);
    if (localVersion === undefined || remoteVersion > localVersion) {
      missingOrStale.push(id);
    }
  }
  return missingOrStale;
}

/* ============================================================================
 * 2. Selective BFT Quorum Engine (Control-Plane Only, Byzantine Safe)
 * ============================================================================ */
export interface BftProposal {
  readonly tenantId: string;
  readonly view: number;
  readonly sequence: number;
  readonly proposalHash: string;
  readonly actionType: string;
}

export interface BftVote {
  readonly voterId: string;
  readonly tenantId: string;
  readonly view: number;
  readonly sequence: number;
  readonly proposalHash: string;
  readonly signatureHex: string;
}

export interface BftQuorumStatus {
  readonly committed: boolean;
  readonly quorumRequired: number;
  readonly validVotes: number;
  readonly equivocators: readonly string[];
}

export interface BftVoteCryptoAdapter {
  sign(voterId: string, canonicalPayload: string, context: ExecutionContext): Promise<Result<string, P2pError>>;
  verify(
    voterId: string,
    canonicalPayload: string,
    signatureHex: string,
    context: ExecutionContext
  ): Promise<Result<boolean, P2pError>>;
}

export class BftQuorumEngine {
  private readonly validators: ReadonlySet<string>;
  private readonly quorumRequired: number;
  private readonly maxRounds: number;
  private readonly hmac = new WebCryptoHmacService();
  private readonly cryptoAdapter: BftVoteCryptoAdapter | undefined;
  private readonly votesByRound = new Map<string, Map<string, BftVote>>();
  private readonly committedRounds = new Set<string>();
  private readonly equivocators = new Set<string>();

  public constructor(
    validators: readonly string[],
    private readonly resolveValidatorKey: (validatorId: string) => HmacKeyDescriptor | undefined,
    options?: { readonly maxRounds?: number; readonly cryptoAdapter?: BftVoteCryptoAdapter }
  ) {
    this.validators = new Set(validators);
    this.quorumRequired = Math.floor((2 * this.validators.size) / 3) + 1;
    this.maxRounds = Math.max(16, options?.maxRounds ?? 1024);
    this.cryptoAdapter = options?.cryptoAdapter;
  }

  public getQuorumRequired(): number {
    return this.quorumRequired;
  }

  public getEquivocators(): readonly string[] {
    return Array.from(this.equivocators);
  }

  public async signVote(
    voterId: string,
    proposal: BftProposal,
    context: ExecutionContext
  ): Promise<Result<BftVote, P2pError>> {
    if (!this.validators.has(voterId)) {
      return err(new P2pError("OWNERSHIP_INVALID", `Unknown validator ${voterId}`, 403));
    }
    const payload = canonicalJson({
      tenantId: proposal.tenantId,
      view: proposal.view,
      sequence: proposal.sequence,
      proposalHash: proposal.proposalHash
    });

    let signatureHex: string;
    if (this.cryptoAdapter) {
      const sigRes = await this.cryptoAdapter.sign(voterId, payload, context);
      if (!sigRes.ok) return sigRes;
      signatureHex = sigRes.value;
    } else {
      const key = this.resolveValidatorKey(voterId);
      if (!key) {
        return err(new P2pError("INCOMPLETE_SIGNATURES", `Missing key for validator ${voterId}`, 401));
      }
      const sigRes = await this.hmac.signHex(key, payload, context);
      if (!sigRes.ok) {
        return err(new P2pError("INVALID_SIGNATURE", sigRes.error.message, 500));
      }
      signatureHex = sigRes.value;
    }

    return ok({
      voterId,
      tenantId: proposal.tenantId,
      view: proposal.view,
      sequence: proposal.sequence,
      proposalHash: proposal.proposalHash,
      signatureHex
    });
  }

  public async submitVote(
    vote: BftVote,
    context: ExecutionContext
  ): Promise<Result<BftQuorumStatus, P2pError>> {
    if (context.signal?.aborted) {
      return err(new P2pError("P2P_ABORTED", "BFT vote submission aborted", 499));
    }
    if (vote.tenantId !== context.tenantId) {
      return err(new P2pError("TENANT_MISMATCH", "BFT vote tenantId does not match execution context", 403));
    }
    if (!this.validators.has(vote.voterId)) {
      return err(new P2pError("OWNERSHIP_INVALID", `Voter ${vote.voterId} is not in validator set`, 403));
    }
    if (this.equivocators.has(vote.voterId)) {
      return err(new P2pError("DOUBLE_SPEND_DETECTED", `Validator ${vote.voterId} is banned for equivocation`, 403));
    }

    const canonicalVote = canonicalJson({
      tenantId: vote.tenantId,
      view: vote.view,
      sequence: vote.sequence,
      proposalHash: vote.proposalHash
    });

    if (this.cryptoAdapter) {
      const verRes = await this.cryptoAdapter.verify(vote.voterId, canonicalVote, vote.signatureHex, context);
      if (!verRes.ok || !verRes.value) {
        return err(new P2pError("INVALID_SIGNATURE", `Invalid BFT vote signature from ${vote.voterId}`, 401));
      }
    } else {
      const key = this.resolveValidatorKey(vote.voterId);
      if (!key) {
        return err(new P2pError("INCOMPLETE_SIGNATURES", `Missing key for validator ${vote.voterId}`, 401));
      }
      const verRes = await this.hmac.verifyHex(key, canonicalVote, vote.signatureHex, context);
      if (!verRes.ok || !verRes.value) {
        return err(new P2pError("INVALID_SIGNATURE", `Invalid BFT vote signature from ${vote.voterId}`, 401));
      }
    }

    const roundKey = `${vote.tenantId}:${vote.view}:${vote.sequence}`;
    let roundVotes = this.votesByRound.get(roundKey);
    if (!roundVotes) {
      if (this.votesByRound.size >= this.maxRounds) {
        // Evict ONLY already-committed rounds; never evict open uncommitted rounds (prevents flooding attacks)
        let evicted = false;
        for (const rk of this.committedRounds) {
          if (this.votesByRound.delete(rk)) {
            this.committedRounds.delete(rk);
            evicted = true;
            break;
          }
        }
        if (!evicted) {
          return err(
            new P2pError(
              "P2P_ABORTED",
              `BFT open round capacity (${this.maxRounds}) exceeded; refusing to evict uncommitted rounds`,
              503
            )
          );
        }
      }
      roundVotes = new Map<string, BftVote>();
      this.votesByRound.set(roundKey, roundVotes);
    }

    const existing = roundVotes.get(vote.voterId);
    if (existing && existing.proposalHash !== vote.proposalHash) {
      // Byzantine equivocation detected: remove conflicting vote and ban validator
      roundVotes.delete(vote.voterId);
      this.equivocators.add(vote.voterId);
      return err(
        new P2pError("DOUBLE_SPEND_DETECTED", `Byzantine equivocation detected from ${vote.voterId}`, 409, {
          view: vote.view,
          sequence: vote.sequence
        })
      );
    }

    roundVotes.set(vote.voterId, vote);

    let matchingVotes = 0;
    for (const v of roundVotes.values()) {
      if (v.proposalHash === vote.proposalHash && !this.equivocators.has(v.voterId)) {
        matchingVotes += 1;
      }
    }

    const committed = matchingVotes >= this.quorumRequired;
    if (committed) {
      this.committedRounds.add(roundKey);
    }

    return ok({
      committed,
      quorumRequired: this.quorumRequired,
      validVotes: matchingVotes,
      equivocators: this.getEquivocators()
    });
  }
}
