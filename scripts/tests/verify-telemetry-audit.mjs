// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { redactObject } from "@lexsank/core-canonical";
import { generateEd25519KeyPair } from "@lexsank/core-crypto";
import { err } from "@lexsank/core-kernel";
import { BoundedHlcClock, formatHlcStamp, ManualClock, parseHlcStamp } from "@lexsank/core-time";
import { AuditDualSigner, ImmutableAuditLedger } from "@lexsank/core-audit";
import { TelemetryAuditBridge } from "@lexsank/app-shell";
import {
  HdrHistogram,
  LockFreeRingBuffer,
  MetricsCollector,
  OtlpBatchExporter,
  sanitizeTraceState,
  serializeToOtlp,
  W3C_BINARY_BYTES,
  W3CTraceContextPropagator,
  withSpan,
  ZERO_TRACE_ID
} from "@lexsank/core-telemetry";

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

await test("W3CTraceContextPropagator: texto (traceparent/tracestate), binario 26B y validaciones", () => {
  const prop = new W3CTraceContextPropagator();
  const spanCtx = {
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    spanId: "00f067aa0ba902b7",
    traceFlags: 1,
    traceState: "lexsank=nodeA,vendor=1"
  };

  const carrier = {};
  prop.injectText(spanCtx, carrier);
  assert.equal(carrier["traceparent"], "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");

  // Case-insensitive extraction
  const ext = prop.extractText({
    TraceParent: carrier["traceparent"],
    TraceState: carrier["tracestate"]
  });
  assert.equal(ext.ok && ext.value.traceId === spanCtx.traceId && ext.value.isRemote === true, true);

  // Forward-compatible version 01 with extra fields
  const v01 = prop.extractText({ traceparent: "01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01-extra" });
  assert.equal(v01.ok, true);

  // Reject version ff and zero identifiers
  assert.equal(prop.extractText({ traceparent: `ff-${spanCtx.traceId}-${spanCtx.spanId}-01` }).error?.code, "W3C_INVALID_VERSION");
  assert.equal(prop.extractText({ traceparent: `00-${ZERO_TRACE_ID}-${spanCtx.spanId}-01` }).error?.code, "W3C_ZERO_IDENTIFIER");

  // Binary 26-byte roundtrip
  const binRes = prop.encodeBinary(spanCtx);
  assert.equal(binRes.ok && binRes.value.byteLength === W3C_BINARY_BYTES, true);
  if (binRes.ok) {
    const dec = prop.decodeBinary(binRes.value);
    assert.equal(dec.ok && dec.value.traceId === spanCtx.traceId && dec.value.spanId === spanCtx.spanId, true);

    const badVer = new Uint8Array(binRes.value);
    badVer[0] = 0xff;
    assert.equal(prop.decodeBinary(badVer).error?.code, "W3C_INVALID_VERSION");
  }

  // sanitizeTraceState caps at 32 entries & 512 bytes
  const hugeState = Array.from({ length: 40 }, (_, i) => `k${i}=v${i}`).join(",");
  const sanitized = sanitizeTraceState(hugeState);
  assert.equal(sanitized?.split(",").length, 32);
});

await test("BoundedHlcClock (maxDriftMs) y withSpan (causalidad + ERROR automático + redacción)", async () => {
  const clock = new ManualClock(100_000);
  const hlc = new BoundedHlcClock("srv-1", clock, { maxDriftMs: 5_000 });
  const local = hlc.now();
  assert.deepEqual(parseHlcStamp(formatHlcStamp(local)), local);

  // Reject malicious future drift (+1 hour > 5s)
  const driftRes = hlc.receive({ physicalMs: 100_000 + 3_600_000, logical: 0, nodeId: "evil" });
  assert.equal(driftRes.ok === false && driftRes.code === "HLC_DRIFT_EXCEEDED", true);

  const finished = [];
  const baseCtx = { tenantId: "t1", correlationId: "c1" };
  const res = await withSpan(
    "trade:settle",
    { kind: "SERVER", clock, hlc, onSpanFinished: (s) => finished.push(s) },
    baseCtx,
    async (childCtx, span) => {
      span.setAttribute("password", "secret-123");
      span.addEvent("step.validated", { apiKey: "leak" });
      clock.advanceBy(12);
      assert.ok(childCtx.traceContext?.traceId.length === 32);
      return err({ code: "DOUBLE_SPEND", message: "Asset already spent" });
    }
  );

  assert.equal(res.ok, false);
  assert.equal(finished.length, 1);
  assert.equal(finished[0].status.code, "ERROR");
  assert.equal(finished[0].attributes.password, "[REDACTED]");
  assert.equal(finished[0].events[0].attributes.apiKey, "[REDACTED]");
  assert.equal(finished[0].endTimeMs - finished[0].startTimeMs, 12);
});

await test("Archivo 3: LockFreeRingBuffer (drop-oldest), HdrHistogram (error < 1%) y MetricsCollector (Cardinality Guard)", () => {
  // 1. LockFreeRingBuffer drop-oldest
  const rb = new LockFreeRingBuffer(4);
  assert.equal(rb.capacity, 4);
  for (let i = 1; i <= 6; i++) rb.push(i * 10, 1000 + i, i);
  assert.equal(rb.droppedSamplesCount, 2);
  const drained = [];
  rb.drain((v) => drained.push(v));
  assert.deepEqual(drained, [30, 40, 50, 60]);

  // 2. HdrHistogram precision (< 1% relative error across wide range)
  const hdr = new HdrHistogram(65_536);
  for (let i = 1; i <= 1000; i++) hdr.record(i * 10); // 10 .. 10,000
  const snap = hdr.snapshot();
  assert.equal(snap.count, 1000);
  assert.ok(Math.abs(snap.p50 - 5000) / 5000 < 0.01, `p50=${snap.p50}`);
  assert.ok(Math.abs(snap.p95 - 9500) / 9500 < 0.01, `p95=${snap.p95}`);
  assert.ok(Math.abs(snap.p99 - 9900) / 9900 < 0.01, `p99=${snap.p99}`);

  // 3. MetricsCollector cardinality explosion guard + allowedLabelKeys filtering
  const clock = new ManualClock(50_000);
  const mc = new MetricsCollector();
  mc.defineMetric({
    name: "lexsank.transport.rtt_ms",
    type: "HISTOGRAM",
    unit: "ms",
    allowedLabelKeys: ["transport", "tenantId"],
    maxSeriesPerMetric: 2
  });

  // Unallowed label 'userId' is stripped; 3rd unique combo goes to overflow="true"
  mc.recordHistogram("lexsank.transport.rtt_ms", 15, { transport: "ws", tenantId: "t1", userId: "u-999" });
  mc.recordHistogram("lexsank.transport.rtt_ms", 25, { transport: "tcp", tenantId: "t1" });
  mc.recordHistogram("lexsank.transport.rtt_ms", 35, { transport: "webrtc", tenantId: "t2" });
  mc.recordHistogram("lexsank.transport.rtt_ms", 45, { transport: "quic", tenantId: "t3" });

  const points = mc.collectSnapshot(clock, true);
  assert.equal(points.length, 3); // 2 allowed series + 1 overflow series
  assert.equal(points.every((p) => !("userId" in p.labels)), true);
  const overflowPoint = points.find((p) => p.labels.overflow === "true");
  assert.equal(overflowPoint?.histogram?.count, 2);
});

await test("Archivo 4: redactObject Pattern Scanner (JWT/Bearer/PEM/maxDepth) y OtlpBatchExporter (retry + 401 drop)", async () => {
  // 1. Pattern scanner on free-text strings + maxDepth + Uint8Array
  const sampleJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const samplePem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0\n-----END PRIVATE KEY-----";
  let deep = { leaf: "ok" };
  for (let i = 0; i < 15; i++) deep = { nested: deep };

  const safe = redactObject({
    errorMessage: `Auth failed with Bearer supersecret123 and jwt=${sampleJwt}`,
    rawKey: samplePem,
    bin: new Uint8Array(12),
    deep
  });
  assert.equal(safe.errorMessage.includes("supersecret123"), false);
  assert.equal(safe.errorMessage.includes("[REDACTED:JWT]"), true);
  assert.equal(safe.errorMessage.includes("Bearer [REDACTED]"), true);
  assert.equal(safe.rawKey, "[REDACTED:PEM_KEY]");
  assert.equal(safe.bin, "[Uint8Array(12 bytes)]");

  // 2. OtlpBatchExporter: transient 503 retry -> recovers, permanent 401 -> drops immediately
  const clock = new ManualClock(1_700_000_000_000);
  let calls = 0;
  const exported = [];
  const exporter = new OtlpBatchExporter(
    {
      async send(payload) {
        calls++;
        if (calls === 1) return { ok: false, statusCode: 503, retryAfterMs: 1 };
        if (calls === 2) {
          exported.push(payload);
          return { ok: true, statusCode: 200 };
        }
        return { ok: false, statusCode: 401 };
      }
    },
    { tenantId: "t1", resourceAttributes: { "service.name": "lexsank-node" }, clock, maxRetries: 2 }
  );

  const ctx = { tenantId: "t1", correlationId: "c-otlp" };
  exporter.enqueueLog({
    timestampMs: clock.nowMs(),
    tenantId: "t1",
    correlationId: "c-otlp",
    traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
    spanId: "00f067aa0ba902b7",
    severity: "ERROR",
    body: `Leak check Bearer abc12345`,
    attributes: {}
  });

  const flush1 = await exporter.forceFlush(ctx);
  assert.equal(flush1.ok && flush1.value === 1 && calls === 2, true);
  assert.equal(JSON.stringify(exported[0]).includes("abc12345"), false);

  // Permanent 401 drops without retry
  exporter.enqueueLog({
    timestampMs: clock.nowMs(),
    tenantId: "t1",
    correlationId: "c-otlp",
    severity: "INFO",
    body: "will drop on 401",
    attributes: {}
  });
  const flush2 = await exporter.forceFlush(ctx);
  assert.equal(flush2.ok && flush2.value === 0 && exporter.droppedBatchesCount === 1 && calls === 3, true);
  assert.ok(serializeToOtlp({ batchId: "b1", tenantId: "t1", generatedAtMs: 1000, resourceAttributes: {}, spans: [], metrics: [], logs: [] }));
});

await test("Archivo 5: ImmutableAuditLedger (Hash Chain SHA-256 + Firma Dual HMAC & Ed25519) y TelemetryAuditBridge", async () => {
  const edRes = await generateEd25519KeyPair();
  assert.equal(edRes.ok, true);
  if (!edRes.ok) return;

  const hmacKey = { keyId: "audit-hmac", version: 1, secret: new TextEncoder().encode("audit-hmac-secret-32bytes!!!!!!!") };
  const signer = new AuditDualSigner({
    hmacKey,
    ed25519: { keyId: "node-ed25519", version: 1, keyPair: edRes.value }
  });

  const clock = new ManualClock(1_700_000_000_000);
  const ledger = new ImmutableAuditLedger(signer, { nodeId: "audit-1", clock });
  const ctx = { tenantId: "tenant-alpha", correlationId: "corr-aud-1", actorId: "admin-1" };

  // Append 3 chained entries via TelemetryAuditBridge + direct append
  const bridge = new TelemetryAuditBridge(ledger);
  const commitRes = await bridge.commitTelemetryBatch(
    {
      batchId: "b-1",
      tenantId: "tenant-alpha",
      generatedAtMs: clock.nowMs(),
      resourceAttributes: {},
      spans: [
        {
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          spanId: "00f067aa0ba902b7",
          traceFlags: 1,
          tenantId: "tenant-alpha",
          correlationId: "corr-aud-1",
          name: "trade:commit",
          kind: "SERVER",
          startTimeMs: 1000,
          endTimeMs: 1015,
          status: { code: "OK" },
          attributes: { "audit.immutable": true, secretToken: "hide-me" },
          events: []
        },
        {
          traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
          spanId: "11f067aa0ba902b8",
          traceFlags: 1,
          tenantId: "tenant-alpha",
          correlationId: "corr-aud-1",
          name: "non-critical:ping",
          kind: "INTERNAL",
          startTimeMs: 1016,
          endTimeMs: 1017,
          status: { code: "OK" },
          attributes: {},
          events: []
        }
      ],
      metrics: [],
      logs: [
        {
          timestampMs: 1020,
          tenantId: "tenant-alpha",
          correlationId: "corr-aud-1",
          severity: "ERROR",
          body: "Protocol violation detected",
          attributes: {}
        },
        {
          timestampMs: 1021,
          tenantId: "tenant-alpha",
          correlationId: "corr-aud-1",
          severity: "INFO",
          body: "Routine info skipped by audit bridge",
          attributes: {}
        }
      ]
    },
    ctx
  );

  assert.equal(commitRes.ok && commitRes.value.committedEntries === 2 && ledger.length === 2, true);
  assert.equal((await ledger.append({ action: "key:rotated", payload: { keyId: "k2" } }, ctx)).ok, true);
  assert.equal(ledger.length, 3);
  assert.equal(ledger.getEntries()[0].signatures.length, 2); // HMAC-SHA256 + Ed25519

  // Verify intact chain
  const validRep = await ledger.verifyChain(ctx);
  assert.equal(validRep.valid === true && validRep.verifiedCount === 3, true);

  // Tamper payload on entry #2 -> ENTRY_HASH_TAMPERED at sequence 2
  const tamperedPayload = ledger.getEntries().map((e, i) =>
    i === 1 ? { ...e, payload: { ...e.payload, body: "TAMPERED" } } : e
  );
  const tamperRep = await ledger.verifyChain(ctx, undefined, tamperedPayload);
  assert.equal(tamperRep.valid === false && tamperRep.brokenAtSequence === 2 && tamperRep.reason === "ENTRY_HASH_TAMPERED", true);

  // Delete entry #2 -> PREV_HASH_MISMATCH at sequence 3
  const deletedMid = [ledger.getEntries()[0], ledger.getEntries()[2]];
  const delRep = await ledger.verifyChain(ctx, undefined, deletedMid);
  assert.equal(delRep.valid === false && delRep.brokenAtSequence === 3 && delRep.reason === "PREV_HASH_MISMATCH", true);

  // Signature downgrade / stripping attack: strip Ed25519 leaving only HMAC -> MUST FAIL
  const stripped = ledger.getEntries().map((e, i) =>
    i === 0 ? { ...e, signatures: e.signatures.filter((s) => s.algorithm === "HMAC-SHA256") } : e
  );
  const stripRep = await ledger.verifyChain(ctx, undefined, stripped);
  assert.equal(stripRep.valid === false && stripRep.brokenAtSequence === 1 && stripRep.reason === "SIGNATURE_VERIFICATION_FAILED", true);

  // Bounded in-memory retention preserves verifiable chain window via retainedGenesisHash
  const smallLedger = new ImmutableAuditLedger(signer, { nodeId: "small", clock, maxInMemoryEntries: 2 });
  await smallLedger.append({ action: "e1", payload: {} }, ctx);
  await smallLedger.append({ action: "e2", payload: {} }, ctx);
  await smallLedger.append({ action: "e3", payload: {} }, ctx);
  assert.equal(smallLedger.length, 2);
  const windowRep = await smallLedger.verifyChain(ctx);
  assert.equal(windowRep.valid === true && windowRep.verifiedCount === 2, true);

  // withSpan enforces maxAttributes & maxEvents caps
  const capped = [];
  await withSpan(
    "cap:test",
    { clock, maxAttributes: 2, maxEvents: 1, onSpanFinished: (s) => capped.push(s) },
    ctx,
    (_c, sp) => {
      sp.setAttribute("a", 1);
      sp.setAttribute("b", 2);
      sp.setAttribute("c", 3);
      sp.addEvent("ev1");
      sp.addEvent("ev2");
    }
  );
  assert.equal(Object.keys(capped[0].attributes).length, 2);
  assert.equal(capped[0].events.length, 1);
});

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok);
const report = { timestamp: new Date().toISOString(), total: results.length, passed, failedCount: failed.length, failed };

const reportPath = path.resolve(".antigravity/test_reports/telemetry_audit_run.json");
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

console.log(`Telemetry & Audit Tests: ${passed}/${results.length} passed`);
if (failed.length > 0) {
  console.error("Failed:", JSON.stringify(failed, null, 2));
  process.exit(1);
}
