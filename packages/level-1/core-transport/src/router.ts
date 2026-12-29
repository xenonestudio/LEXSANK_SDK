// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { err, ok, type Result } from "@lexsank/core-kernel";
import { PatternIndex } from "@lexsank/core-patterns";
import type { ChannelError, ProtocolId } from "./ports.js";

export interface TransportRouteEntry {
  readonly tenantId: string;
  readonly topicPattern: string;
  readonly preferredProtocols: readonly ProtocolId[];
  readonly target: string;
}

export class TransportRouter {
  private readonly tenantIndexes = new Map<string, PatternIndex<TransportRouteEntry>>();

  public register(entry: TransportRouteEntry): void {
    let idx = this.tenantIndexes.get(entry.tenantId);
    if (!idx) {
      idx = new PatternIndex<TransportRouteEntry>(":");
      this.tenantIndexes.set(entry.tenantId, idx);
    }
    idx.add(entry.topicPattern, {
      ...entry,
      preferredProtocols: [...entry.preferredProtocols]
    });
  }

  public resolve(
    tenantId: string,
    topic: string
  ): Result<TransportRouteEntry, ChannelError> {
    const idx = this.tenantIndexes.get(tenantId);
    if (!idx) {
      return err({
        code: "ROUTE_NOT_FOUND",
        message: `No routes registered for tenant ${tenantId}`,
        route: topic,
        retryable: false
      });
    }
    const matches = idx.match(topic);
    const first = matches[0];
    if (!first) {
      return err({
        code: "ROUTE_NOT_FOUND",
        message: `No route matched topic ${topic}`,
        route: topic,
        retryable: false
      });
    }
    return ok(first);
  }
}
