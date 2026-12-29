// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { assertActiveContext, err, ok, type ExecutionContext, type Result } from "@lexsank/core-kernel";
import { createIdGenerator, SystemClock, type ClockProvider, type IdGenerator } from "@lexsank/core-time";
import { CoordinationError } from "./errors.js";
import type {
  ConsensusOutcome,
  ConsensusProposal,
  ConsensusTransport,
  NodeId
} from "./types.js";

export interface LightweightConsensusOptions {
  readonly nodeId: NodeId;
  readonly clusterSize: number;
  readonly transport: ConsensusTransport;
  readonly clock?: ClockProvider;
  readonly idGenerator?: IdGenerator;
}

export class LightweightConsensus {
  private readonly nodeId: NodeId;
  private readonly clusterSize: number;
  private readonly transport: ConsensusTransport;
  private readonly idGenerator: IdGenerator;
  private highestTermSeen: bigint = 0n;

  public constructor(options: LightweightConsensusOptions) {
    this.nodeId = options.nodeId;
    this.clusterSize = Math.max(1, options.clusterSize);
    this.transport = options.transport;
    const clock = options.clock ?? new SystemClock();
    this.idGenerator = options.idGenerator ?? createIdGenerator(clock);
  }

  public get quorumRequired(): number {
    return Math.floor(this.clusterSize / 2) + 1;
  }

  public async propose<T>(
    term: bigint,
    payload: T,
    ctx: ExecutionContext
  ): Promise<Result<ConsensusOutcome<T>, CoordinationError>> {
    const active = assertActiveContext(ctx);
    if (!active.ok) return err(new CoordinationError("OPERATION_ABORTED", active.error.message));

    if (term < this.highestTermSeen) {
      return err(
        new CoordinationError(
          "TERM_OUTDATED",
          `Proposal term ${term.toString()} < highest seen ${this.highestTermSeen.toString()}`
        )
      );
    }
    this.highestTermSeen = term;

    const payloadDigestHex = await digestHex("SHA-256", canonicalJson(payload));
    const proposal: ConsensusProposal<T> = {
      proposalId: this.idGenerator.nextId("prop"),
      term,
      proposerId: this.nodeId,
      payload,
      payloadDigestHex
    };

    const votesRes = await this.transport.requestVotes(proposal, ctx);
    if (!votesRes.ok) return votesRes;

    const seenVoters = new Set<string>();
    let votesFor = 0;

    for (const vote of votesRes.value) {
      if (vote.proposalId !== proposal.proposalId) continue;
      if (vote.term > this.highestTermSeen) {
        this.highestTermSeen = vote.term;
        return err(
          new CoordinationError("TERM_OUTDATED", `Higher term ${vote.term.toString()} observed during vote`)
        );
      }
      if (vote.term !== term) continue;
      if (seenVoters.has(vote.voterId)) continue;
      seenVoters.add(vote.voterId);
      if (vote.approved) votesFor += 1;
    }

    const quorum = this.quorumRequired;
    if (votesFor < quorum) {
      return ok({
        proposalId: proposal.proposalId,
        term,
        decided: false,
        votesFor,
        quorumRequired: quorum
      });
    }

    return ok({
      proposalId: proposal.proposalId,
      term,
      decided: true,
      votesFor,
      quorumRequired: quorum,
      value: payload
    });
  }
}
