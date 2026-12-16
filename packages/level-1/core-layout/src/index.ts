// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import {
  assertActiveContext,
  err,
  KernelError,
  ok,
  type ExecutionContext,
  type Result
} from "@lexsank/core-kernel";

export interface LayoutNode {
  readonly id: string;
  readonly type: string;
  readonly props?: Readonly<Record<string, unknown>>;
  readonly children?: readonly LayoutNode[];
  readonly requiredPattern?: string;
}

export class LayoutError extends KernelError {
  public constructor(
    code: "MAX_DEPTH_EXCEEDED" | "LAYOUT_CYCLE_DETECTED" | "LAYOUT_ABORTED",
    message: string,
    statusCode = 400
  ) {
    super({ code, message, statusCode });
    this.name = "LayoutError";
  }
}

export function normalizeLayoutTree(
  root: LayoutNode,
  context: ExecutionContext,
  maxDepth = 64
): Result<LayoutNode, LayoutError> {
  const ctx = assertActiveContext(context);
  if (!ctx.ok) {
    return err(new LayoutError("LAYOUT_ABORTED", ctx.error.message, 499));
  }

  const limit = Math.max(1, maxDepth);
  const activeAncestors = new Set<string>();

  const walk = (node: LayoutNode, depth: number): Result<LayoutNode, LayoutError> => {
    if (context.signal?.aborted) {
      return err(new LayoutError("LAYOUT_ABORTED", "Layout normalization aborted", 499));
    }
    if (depth > limit) {
      return err(new LayoutError("MAX_DEPTH_EXCEEDED", `Layout depth ${depth} exceeds ${limit}`, 400));
    }
    if (activeAncestors.has(node.id)) {
      return err(new LayoutError("LAYOUT_CYCLE_DETECTED", `Cycle detected at node ${node.id}`, 400));
    }

    activeAncestors.add(node.id);
    const normalizedChildren: LayoutNode[] = [];
    if (node.children) {
      for (const child of node.children) {
        const res = walk(child, depth + 1);
        if (!res.ok) return res;
        normalizedChildren.push(res.value);
      }
    }
    activeAncestors.delete(node.id);

    return ok({
      id: node.id,
      type: node.type,
      ...(node.props !== undefined ? { props: node.props } : {}),
      ...(node.requiredPattern !== undefined ? { requiredPattern: node.requiredPattern } : {}),
      ...(normalizedChildren.length > 0 ? { children: normalizedChildren } : {})
    });
  };

  return walk(root, 0);
}

export async function computeLayoutTreeHash(
  root: LayoutNode,
  context: ExecutionContext,
  maxDepth = 64
): Promise<Result<string, LayoutError>> {
  const normalized = normalizeLayoutTree(root, context, maxDepth);
  if (!normalized.ok) return normalized;
  const hash = await digestHex("SHA-256", canonicalJson(normalized.value));
  return ok(hash);
}
