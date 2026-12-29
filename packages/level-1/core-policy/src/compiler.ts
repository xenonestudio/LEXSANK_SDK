// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { canonicalJson } from "@lexsank/core-canonical";
import { digestHex } from "@lexsank/core-crypto";
import { err, ok, type Result } from "@lexsank/core-kernel";
import { PolicyError } from "./errors.js";
import { resolveSandboxLimits, validateExprSafety } from "./sandbox.js";
import type { CompiledPolicyIR, PolicyCompileOptions, PolicyRule } from "./types.js";

export async function compilePolicy(
  policyId: string,
  version: string,
  rules: readonly PolicyRule[],
  options: PolicyCompileOptions
): Promise<Result<CompiledPolicyIR, PolicyError>> {
  if (options.context?.signal?.aborted) {
    return err(new PolicyError("ABORTED", "Policy compilation aborted", { statusCode: 499 }));
  }
  if (!policyId.trim() || !version.trim()) {
    return err(new PolicyError("INVALID_POLICY", "policyId and version are required"));
  }

  const limits = resolveSandboxLimits(options.sandbox);
  const seenIds = new Set<string>();
  const nodeState = { nodes: 0 };

  for (const rule of rules) {
    if (!rule.id.trim()) {
      return err(new PolicyError("INVALID_POLICY", "Rule id must not be empty"));
    }
    if (seenIds.has(rule.id)) {
      return err(new PolicyError("CONFLICTING_RULE", `Duplicate rule id: ${rule.id}`, { ruleId: rule.id }));
    }
    seenIds.add(rule.id);

    const safe = validateExprSafety(rule.condition, limits, rule.id, nodeState, 0);
    if (!safe.ok) return safe;
  }

  // Canonical deterministic rule ordering: priority DESC, id ASC
  const sortedRules = [...rules].sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });

  const algorithm = options.algorithm ?? "deny-overrides";
  const digest = await digestHex(
    "SHA-256",
    canonicalJson({ algorithm, policyId, rules: sortedRules, version })
  );

  return ok({
    policyId,
    version,
    algorithm,
    rules: sortedRules,
    digestHex: digest,
    compiledAt: options.clock.nowIso()
  });
}
