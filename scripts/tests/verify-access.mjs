// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ok } from "../../packages/level-0/core-kernel/dist/index.js";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { RealTimePolicyEngine } from "../../packages/level-1/core-access/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL: ${name} -> ${e instanceof Error ? e.message : String(e)}`);
  }
}

const ctx = (tenantId = "t1", correlationId = "c1") => ({ tenantId, correlationId });

const baseReq = (overrides = {}) => ({
  subject: { subjectId: "u1", tenantId: "t1", roles: ["editor"], attributes: { region: "us" }, ...(overrides.subject ?? {}) },
  action: overrides.action ?? "docs:invoice:read",
  resource: { resourceType: "docs", resourceId: "inv-1", tenantId: "t1", attributes: { tier: "gold" }, ...(overrides.resource ?? {}) }
});

await test("RBAC + ABAC ALLOW, deny-overrides, expiration & audit hash", async () => {
  const clock = new ManualClock(1_000);
  const audits = [];
  let rules = [
    {
      id: "allow-editor",
      tenantId: "t1",
      version: 1,
      effect: "ALLOW",
      roles: ["editor"],
      actionPattern: "docs:*:read",
      resourcePattern: "docs:**",
      conditions: [{ field: "subject.attributes.region", operator: "EQ", value: "us" }],
      enabled: true,
      expiresAtMs: 5_000
    }
  ];

  const engine = new RealTimePolicyEngine({
    clock,
    policyStore: { async getPoliciesForTenant() { return ok(rules); } },
    auditSink: { async record(entry) { audits.push(entry); return ok(undefined); } }
  });

  const d1 = await engine.evaluate(baseReq(), ctx());
  assert.equal(d1.ok && d1.value.effect, "ALLOW");
  assert.equal(d1.value.cacheHit, false);
  assert.equal(audits.length, 1);
  assert.ok(audits[0].payloadHashHex && audits[0].payloadHashHex.length === 64);

  // Cache hit
  const d2 = await engine.evaluate(baseReq(), ctx());
  assert.equal(d2.ok && d2.value.cacheHit, true);

  // Deny-overrides takes precedence
  rules = [
    ...rules,
    { id: "deny-inv1", tenantId: "t1", version: 2, effect: "DENY", actionPattern: "docs:**:read", resourcePattern: "docs:inv-1", enabled: true }
  ];
  const d3 = await engine.evaluate(baseReq(), ctx());
  assert.equal(d3.ok && d3.value.effect, "DENY");
  assert.equal(d3.value.reason, "EXPLICIT_DENY_RULE");

  // Invalidate + advance past expiry -> fail-closed
  rules = [rules[0]];
  engine.invalidateTenant("t1");
  clock.advanceBy(5_000);
  const d4 = await engine.evaluate(baseReq(), ctx());
  assert.equal(d4.ok && d4.value.effect, "DENY");
  assert.equal(d4.value.reason, "NO_MATCHING_ALLOW_RULE");
});

await test("Cross-tenant isolation blocks spoofing & emits audit", async () => {
  const clock = new ManualClock(1_000);
  const audits = [];
  const engine = new RealTimePolicyEngine({
    clock,
    policyStore: { async getPoliciesForTenant() { return ok([]); } },
    auditSink: { async record(entry) { audits.push(entry); return ok(undefined); } }
  });

  const spo = await engine.evaluate(baseReq({ resource: { tenantId: "t2" } }), ctx("t1"));
  assert.equal(spo.ok, false);
  assert.equal(spo.error.code, "TENANT_MISMATCH");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].reason, "TENANT_MISMATCH");
});

console.log(`\nAccess Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
