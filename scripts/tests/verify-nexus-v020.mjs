// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  SecurityContextEngine,
  W3CSecurityContextNormalizer,
  LockFreeSecurityRingBuffer,
  MutualTlsTenantVerifier,
  CoffSecurityEnvelopePackager,
  CryptographicTenantAuditEmitter,
  PolicyDecisionAuditEmitter,
  WebCryptoEd25519TraceSigner,
  verifyTenantAuditChain
} from "../../packages/level-1/core-security/dist/index.js";
import {
  LwwElementSet,
  CausalVectorClock,
  MultimodalConflictResolver
} from "../../packages/level-1/core-sync/dist/index.js";
import { TenantHnswIndex } from "../../packages/level-1/core-memory/dist/index.js";
import {
  DWRRMultiplexer,
  InMemoryLogicalChannel,
  HybridCircuitBreaker,
  HedgedInferenceCoordinator,
  CausalPromptDag
} from "../../packages/level-1/core-ai/dist/index.js";
import {
  validateWorkflowTopology
} from "../../packages/level-1/core-intelligence/dist/index.js";
import { NotificationDispatcher } from "../../packages/level-1/core-notifications/dist/index.js";
import { MultiplexedSessionDriver } from "../../packages/level-1/core-transport/dist/index.js";

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (err) {
    failed += 1;
    console.error(`FAIL [${name}]:`, err);
  }
}

await test("core-security: HMAC verified before revocationOracle & traversal blocked", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  let oracleCalls = 0;
  const engine = new SecurityContextEngine({
    masterKeyBytes: new Uint8Array(32).fill(7),
    nodeId: "n1",
    clock,
    revocationOracle: {
      async isRevoked() {
        oracleCalls++;
        return false;
      }
    }
  });

  const badTtl = await engine.issueContext({
    contextId: "ctx-bad",
    tenantId: "t1",
    actorId: "u1",
    isolationTier: "SHARED",
    grants: [],
    ttlMs: Number.NaN
  });
  assert.equal(badTtl.ok, false);

  const issued = await engine.issueContext({
    contextId: "ctx-1",
    tenantId: "t1",
    actorId: "u1",
    isolationTier: "SHARED",
    grants: [
      {
        tenantId: "t1",
        actions: ["read"],
        resourcePattern: "docs/*",
        expiresAtMs: clock.nowMs() + 60_000
      }
    ]
  });
  assert.equal(issued.ok, true);

  // Forged MAC must fail BEFORE calling revocationOracle
  const forged = { ...issued.value, mac: new Uint8Array(32) };
  const forgedRes = await engine.authorize(forged, { tenantId: "t1", action: "read", resource: "docs/a" });
  assert.equal(forgedRes.ok, false);
  assert.equal(oracleCalls, 0);

  // Path traversal must be rejected
  const travRes = await engine.authorize(issued.value, { tenantId: "t1", action: "read", resource: "docs/../admin/secret" });
  assert.equal(travRes.ok, false);
  assert.equal(oracleCalls, 1);

  engine.dispose();
});

await test("core-security: W3C normalizer rejects malformed baggage & duplicate lexsank-sec", () => {
  const norm = new W3CSecurityContextNormalizer();
  const tp = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

  const badBaggage = norm.normalize({ traceparent: tp, baggage: "region=%ZZ" }, "t1");
  assert.equal(badBaggage.ok, false);

  const dupState = norm.normalize({ traceparent: tp, tracestate: "lexsank-sec=t:victim, lexsank-sec=t:t1" }, "t1");
  assert.equal(dupState.ok, false);
});

await test("core-security: LockFreeSecurityRingBuffer clamps huge capacity & mTLS rejects NaN/conflict SAN", () => {
  const ring = new LockFreeSecurityRingBuffer(0x80000000);
  assert.equal(ring.capacity, 0x40000000);

  const clock = new ManualClock(1_700_000_000_000);
  const verifier = new MutualTlsTenantVerifier(clock);
  const nanCert = verifier.verifyPeer(
    {
      issuerId: "ca-1",
      notBeforeMs: Number.NaN,
      notAfterMs: clock.nowMs() + 10_000,
      fingerprintSha256Hex: "aa",
      sanUris: ["spiffe://lexsank.internal/tenant/t1/workload/w1"]
    },
    { tenantId: "t1", spiffeTrustDomain: "lexsank.internal", trustedIssuerIds: ["ca-1"] }
  );
  assert.equal(nanCert.ok, false);

  const multiSan = verifier.verifyPeer(
    {
      issuerId: "ca-1",
      notBeforeMs: clock.nowMs() - 1_000,
      notAfterMs: clock.nowMs() + 10_000,
      fingerprintSha256Hex: "aa",
      sanUris: [
        "spiffe://lexsank.internal/tenant/t1/workload/w1",
        "spiffe://lexsank.internal/tenant/t2/workload/w2"
      ]
    },
    { tenantId: "t1", spiffeTrustDomain: "lexsank.internal", trustedIssuerIds: ["ca-1"] }
  );
  assert.equal(multiSan.ok, false);
});

await test("core-security: AuditEmitter concurrent emit serializes chain & COFF enforces tenantId", async () => {
  const signerRes = await WebCryptoEd25519TraceSigner.generate("ed-key-1");
  assert.equal(signerRes.ok, true);
  const clock = new ManualClock(1_700_000_000_000);
  const emitter = new CryptographicTenantAuditEmitter("n1", signerRes.value, clock);

  const [r1, r2, r3] = await Promise.all([
    emitter.emit({ tenantId: "t1", action: "A1", severity: "INFO", outcome: "ALLOW", payload: { secret: "x" } }),
    emitter.emit({ tenantId: "t1", action: "A2", severity: "INFO", outcome: "ALLOW", payload: { ok: 1 } }),
    emitter.emit({ tenantId: "t2", action: "A3", severity: "WARN", outcome: "DENY", payload: { ok: 2 } })
  ]);
  assert.equal(r1.ok && r2.ok && r3.ok, true);
  const verifyRes = await verifyTenantAuditChain("t1", [r1.value, r2.value], signerRes.value);
  assert.equal(verifyRes.ok && verifyRes.value === true, true);

  const packager = new CoffSecurityEnvelopePackager(clock);
  const crossPack = await packager.packageBatch("b1", "t1", [r1.value, r3.value]);
  assert.equal(crossPack.ok, false);
});

await test("core-sync: LwwElementSet tenant check, NaN HLC rejection, and prototype-safe conflict resolution", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const lww = new LwwElementSet("t1", "ns1", "rep-1", clock);
  const wrongCtx = await lww.add("k1", { v: 1 }, { tenantId: "t-other", correlationId: "c1" });
  assert.equal(wrongCtx.ok, false);

  const nanOp = lww.applyOperation({
    opId: "fake-op",
    tenantId: "t1",
    namespace: "ns1",
    replicaId: "rep-1",
    kind: "ADD",
    elementKey: "k1",
    payload: { v: 99 },
    hlc: { physicalMs: Number.NaN, logical: 0, nodeId: "rep-1" },
    causalParents: []
  });
  assert.equal(nanOp.ok, false);

  const vc = new CausalVectorClock();
  vc.tick("rep-1", { physicalMs: 100, logical: 0, nodeId: "rep-1" });
  const snap = vc.snapshot();
  assert.equal(Object.getPrototypeOf(snap), null);

  const resolver = new MultimodalConflictResolver();
  const merged = await resolver.resolveConcurrentStates(
    { artifactId: "a1", modality: "STRUCTURED_JSON", fields: { f1: { value: 1, hlc: { physicalMs: 10, logical: 0, nodeId: "a" }, opId: "o1" } } },
    { artifactId: "a1", modality: "STRUCTURED_JSON", fields: { toString: { value: 2, hlc: { physicalMs: 11, logical: 0, nodeId: "b" }, opId: "o2" } } }
  );
  assert.equal(merged.ok, true);
});

await test("core-memory: TenantHnswIndex binary-heap search, NaN k guard & metadata sanitization", () => {
  const clock = new ManualClock(1_700_000_000_000);
  const hnsw = new TenantHnswIndex("t1", { dimensions: 4, metric: "cosine", maxM: 8, maxM0: 16, efConstruction: 32, efSearch: 16, ml: 1 / Math.log(8) }, "n1", clock);
  for (let i = 0; i < 20; i++) {
    const ins = hnsw.insert({
      tenantId: "t1",
      vectorId: `v${i}`,
      vector: new Float32Array([i + 1, 1, 0.5, 0.2]),
      metadata: { token: "secret-should-redact", idx: i }
    });
    assert.equal(ins.ok, true);
  }
  const nanSearch = hnsw.search(new Float32Array([10, 1, 0.5, 0.2]), Number.NaN);
  assert.equal(nanSearch.ok && nanSearch.value.length === 0, true);

  const top3 = hnsw.search(new Float32Array([20, 1, 0.5, 0.2]), 3);
  assert.equal(top3.ok && top3.value.length === 3, true);
  assert.equal(top3.value[0].metadata?.token, "[REDACTED]");
});

await test("core-ai: DWRR zero-weight DoS guard, CircuitBreaker HALF_OPEN recovery & HedgedRouter sync throw", async () => {
  const mux = new DWRRMultiplexer(10);
  const badChan = new InMemoryLogicalChannel("bad", "prompt", 0);
  badChan.push({ id: "f0", channelType: "prompt", payload: "x", timestamp: 1 });
  const goodChan = new InMemoryLogicalChannel("good", "prompt", 1);
  goodChan.push({ id: "f1", channelType: "prompt", payload: "ok", timestamp: 2 });
  mux.registerChannel(badChan);
  mux.registerChannel(goodChan);
  const drained = [...mux.multiplex()];
  assert.equal(drained.length, 1);
  assert.equal(drained[0].id, "f1");

  const clock = new ManualClock(1_700_000_000_000);
  const cb = new HybridCircuitBreaker(
    {
      endpointId: "ep1",
      windowMs: 60_000,
      minSampleCount: 1,
      failureRateThreshold: 0.5,
      slowCallRateThreshold: 0.9,
      slowTtftThresholdMs: 5000,
      maxConsecutiveTimeouts: 1,
      baseOpenDurationMs: 1000,
      maxOpenDurationMs: 10000,
      halfOpenMaxProbes: 1,
      halfOpenSuccessThreshold: 3
    },
    clock
  );
  cb.recordFailure("TTFT_TIMEOUT", 6000);
  assert.equal(cb.state, "OPEN");
  clock.advanceBy(1500);
  for (let i = 0; i < 3; i++) {
    const a = cb.allowRequest();
    assert.equal(a.ok, true);
    cb.recordSuccess(50);
  }
  assert.equal(cb.state, "CLOSED");

  const hedged = new HedgedInferenceCoordinator();
  const res = await hedged.executeHedged(
    () => {
      throw new Error("sync-boom");
    },
    async () => "backup-ok",
    50
  );
  assert.equal(res.winner, "backup");
  assert.equal(res.value, "backup-ok");

  const dag = new CausalPromptDag("n1", clock);
  const nodeRes = await dag.append({
    sessionId: "s1",
    agentId: "ag1",
    kind: "PROMPT_INPUT",
    parentCids: [],
    payload: { apiKey: "sk-secret", text: "hello" },
    correlationId: "c1"
  });
  assert.equal(nodeRes.ok, true);
  assert.equal(nodeRes.value.canonicalPayload.includes("sk-secret"), false);
});

await test("core-intelligence: iterative DFS handles deep graph without stack overflow", () => {
  const nodes = {};
  const edges = [];
  const depth = 1500;
  for (let i = 0; i < depth; i++) {
    nodes[`n${i}`] = {
      nodeId: `n${i}`,
      kind: i === 0 ? "ENTRY" : i === depth - 1 ? "TERMINAL" : "REASONING_STEP",
      label: `N${i}`,
      timeoutMs: 1000,
      retryPolicy: { maxAttempts: 1, baseDelayMs: 10, maxDelayMs: 100 },
      requiresSecurityApproval: false,
      idempotent: true
    };
    if (i < depth - 1) {
      edges.push({
        edgeId: `e${i}`,
        fromNodeId: `n${i}`,
        toNodeId: `n${i + 1}`,
        conditions: [],
        priority: 1,
        isBackEdge: false
      });
    }
  }
  const res = validateWorkflowTopology(
    {
      graphId: "g-deep",
      version: "1.0",
      tenantId: "t1",
      entryNodeId: "n0",
      nodes,
      edges,
      budget: {
        maxTotalSteps: 2000,
        maxWallTimeMs: 30_000,
        maxPromptTokens: 100_000,
        maxCompletionTokens: 100_000,
        maxMultimodalBytes: 1_000_000,
        maxConcurrentBranches: 4,
        maxNodeRevisits: 2
      }
    },
    { tenantId: "t1", correlationId: "c1" }
  );
  assert.equal(res.ok, true);
});

await test("Issue #5 & #6: NotificationDispatcher in-flight lock & SessionDriver pendingFrame retention", async () => {
  let deliveries = 0;
  const dispatcher = new NotificationDispatcher(async () => {
    deliveries += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, value: undefined };
  });
  const ctx = { tenantId: "t1", correlationId: "c1" };
  const [d1, d2] = await Promise.all([
    dispatcher.dispatch("idem-1", { msg: "hi" }, ctx),
    dispatcher.dispatch("idem-1", { msg: "hi" }, ctx)
  ]);
  assert.equal(d1.ok && d2.ok, true);
  assert.equal(deliveries, 1);

  let canSendNow = false;
  const sentFrames = [];
  const driver = new MultiplexedSessionDriver(
    {
      canSend: () => canSendNow,
      sendFrame: (frame) => {
        sentFrames.push(frame);
        return true;
      },
      close: () => {}
    },
    { sessionId: "s1", tenantId: "t1" }
  );
  driver.openChannel({ channelId: 1, priority: 1, initialWindowBytes: 4096 });
  await driver.send(1, new Uint8Array([1, 2, 3, 4]));
  assert.equal(sentFrames.length, 0);
  canSendNow = true;
  const pumped = driver.pump();
  assert.equal(pumped, 1);
  assert.equal(sentFrames.length, 1);
});

await test("core-security: PolicyDecisionAuditEmitter enriches record, digests context, seals payload & avoids PII leak", async () => {
  const clock = new ManualClock(1_700_000_000_000);
  const events = [];
  const emitter = new PolicyDecisionAuditEmitter(
    "policy-node-1",
    { emit: (ev) => { events.push(ev); } },
    clock
  );

  const baseCtx = {
    tenantId: "t1",
    correlationId: "corr-policy-1",
    subject: {
      subjectId: "subj-1",
      tenantId: "t1",
      kind: "USER",
      roles: ["editor", "analyst"],
      mfaVerified: true,
      clearance: "CONFIDENTIAL"
    },
    resource: {
      resourceId: "res-99",
      tenantId: "t1",
      resourceType: "DOCUMENT",
      classification: "INTERNAL"
    },
    action: { name: "READ", mutationMode: "READ_ONLY" },
    environment: {
      networkZone: "PRIVATE_MESH",
      timestampMs: clock.nowMs(),
      mtlsVerified: true,
      geoCountryCode: "US-SECRET-LOC"
    }
  };

  const r1 = await emitter.emitDecision(
    baseCtx,
    {
      allow: true,
      matchedRuleIds: ["rule-allow-read"],
      reason: "Role permitted",
      obligations: [{ kind: "REDACT_FIELD", parameters: { field: "ssn" } }],
      executionMode: "COMPILED_WASM",
      evaluationDurationUs: 42
    },
    7,
    {
      cacheHit: true,
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7"
    }
  );

  const r2 = await emitter.emitDecision(
    {
      ...baseCtx,
      subject: { ...baseCtx.subject, roles: ["analyst", "editor"] }
    },
    {
      allow: false,
      matchedRuleIds: ["rule-deny"],
      reason: "Denied",
      obligations: [],
      executionMode: "INTERPRETED_IR",
      evaluationDurationUs: 120
    }
  );

  assert.equal(r1.eventType, "POLICY_DECISION");
  assert.equal(r1.policyMode, "COMPILED_WASM");
  assert.equal(r1.cacheHit, true);
  assert.equal(r1.evaluationDurationUs, 42);
  assert.equal(r1.bundleRevision, 7);
  assert.equal(r1.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");
  assert.equal(r1.spanId, "00f067aa0ba902b7");
  assert.equal(r1.obligations.length, 1);
  assert.equal(Object.isFrozen(r1), true);
  assert.equal(Object.isFrozen(r1.obligations), true);
  assert.equal(Object.isFrozen(r1.obligations[0]), true);
  assert.equal(Object.isFrozen(r1.obligations[0].parameters), true);
  assert.match(r1.contextDigestHex, /^[0-9a-f]{64}$/);
  assert.match(r1.recordDigestHex, /^[0-9a-f]{64}$/);

  // Same normalized context (different role ordering) must produce identical contextDigestHex
  assert.equal(r1.contextDigestHex, r2.contextDigestHex);
  assert.notEqual(r1.recordDigestHex, r2.recordDigestHex);

  // Causal HLC ordering strictly advances
  assert.equal(
    r2.hlc.physicalMs > r1.hlc.physicalMs ||
      (r2.hlc.physicalMs === r1.hlc.physicalMs && r2.hlc.logical > r1.hlc.logical),
    true
  );

  // Sink propagation & zero sensitive context leak
  assert.equal(events.length, 2);
  assert.equal(events[0].metadata.policyMode, "COMPILED_WASM");
  assert.equal(events[0].metadata.executionMode, "COMPILED_WASM");
  assert.equal(events[0].metadata.cacheHit, true);
  assert.equal(events[0].metadata.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");
  assert.equal(events[0].metadata.spanId, "00f067aa0ba902b7");
  assert.equal(events[0].metadata.contextDigestHex, r1.contextDigestHex);
  assert.equal(events[0].metadata.recordDigestHex, r1.recordDigestHex);
  assert.equal(JSON.stringify(r1).includes("US-SECRET-LOC"), false);
  assert.equal(JSON.stringify(events[0]).includes("US-SECRET-LOC"), false);
});

console.log(`Nexus v0.2.0 Tests: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
