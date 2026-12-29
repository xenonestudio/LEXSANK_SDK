// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson, compareLex, redactObject } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { BoundedHlcClock, type ClockProvider, type HlcStamp } from "@lexsank/core-time";

export type CausalNodeKind =
  | "SYSTEM_DIRECTIVE"
  | "USER_PROMPT"
  | "ASSISTANT_THOUGHT"
  | "ASSISTANT_OUTPUT"
  | "TOOL_INVOCATION"
  | "TOOL_OBSERVATION"
  | "AGENT_DELEGATION"
  | "CONTEXT_MERGE";

export interface CausalPromptNode {
  readonly nodeCid: string;
  readonly sessionId: string;
  readonly agentId: string;
  readonly nodeId: string;
  readonly kind: CausalNodeKind;
  readonly hlc: HlcStamp;
  readonly parentCids: readonly string[];
  readonly payloadDigest: string;
  readonly canonicalPayload: string;
  readonly correlationId: string;
  readonly tokenUsage?: {
    readonly promptTokens: number;
    readonly completionTokens: number;
  };
}

export interface CausalTraceError {
  readonly code:
    | "HLC_DRIFT_EXCEEDED"
    | "MISSING_CAUSAL_PARENT"
    | "CAUSAL_CYCLE_DETECTED"
    | "NON_CANONICAL_PAYLOAD";
  readonly message: string;
  readonly offendingCid?: string;
}

export function compareHlcStamps(a: HlcStamp, b: HlcStamp): number {
  if (a.physicalMs !== b.physicalMs) return a.physicalMs - b.physicalMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

export class CausalPromptDag {
  readonly #nodes = new Map<string, CausalPromptNode>();
  readonly #hlc: BoundedHlcClock;
  readonly #nodeId: string;

  constructor(nodeId: string, clock?: ClockProvider, maxDriftMs = 30_000) {
    this.#nodeId = nodeId;
    this.#hlc = new BoundedHlcClock(nodeId, clock, { maxDriftMs });
  }

  public async append(params: {
    sessionId: string;
    agentId: string;
    kind: CausalNodeKind;
    parentCids: readonly string[];
    payload: unknown;
    correlationId: string;
    remoteHlc?: HlcStamp;
    tokenUsage?: { promptTokens: number; completionTokens: number };
  }): Promise<Result<CausalPromptNode, CausalTraceError>> {
    for (const parentCid of params.parentCids) {
      if (!this.#nodes.has(parentCid)) {
        return err({
          code: "MISSING_CAUSAL_PARENT",
          message: `Padre causal no encontrado: ${parentCid}.`,
          offendingCid: parentCid,
        });
      }
    }

    let hlc: HlcStamp;
    if (params.remoteHlc) {
      const merged = this.#hlc.receive(params.remoteHlc);
      if (!merged.ok) {
        return err({
          code: "HLC_DRIFT_EXCEEDED",
          message: "Deriva de reloj HLC excede maxDriftMs.",
        });
      }
      hlc = merged.value;
    } else {
      hlc = this.#hlc.now();
    }

    const sortedParents = [...new Set(params.parentCids)].sort();
    let canonicalPayload: string;
    try {
      canonicalPayload = canonicalJson(redactObject(params.payload));
    } catch (e) {
      return err({
        code: "NON_CANONICAL_PAYLOAD",
        message: `Payload no canonizable: ${String(e)}`,
      });
    }
    const payloadDigest = await digestHex("SHA-256", canonicalPayload);
    const nodeCid = await digestHex(
      "SHA-256",
      canonicalJson({
        sessionId: params.sessionId,
        agentId: params.agentId,
        nodeId: this.#nodeId,
        kind: params.kind,
        hlc,
        parentCids: sortedParents,
        payloadDigest,
      })
    );

    const node: CausalPromptNode = Object.freeze({
      nodeCid,
      sessionId: params.sessionId,
      agentId: params.agentId,
      nodeId: this.#nodeId,
      kind: params.kind,
      hlc,
      parentCids: Object.freeze(sortedParents),
      payloadDigest,
      canonicalPayload,
      correlationId: params.correlationId,
      ...(params.tokenUsage !== undefined ? { tokenUsage: params.tokenUsage } : {}),
    });
    this.#nodes.set(nodeCid, node);
    return ok(node);
  }

  public projectLinearHistory(sessionId?: string): readonly CausalPromptNode[] {
    const items = Array.from(this.#nodes.values()).filter(
      (n) => sessionId === undefined || n.sessionId === sessionId
    );
    items.sort((a, b) => {
      const cmp = compareHlcStamps(a.hlc, b.hlc);
      return cmp !== 0 ? cmp : compareLex(a.nodeCid, b.nodeCid);
    });
    return items;
  }

  public get(nodeCid: string): CausalPromptNode | undefined {
    return this.#nodes.get(nodeCid);
  }
}
