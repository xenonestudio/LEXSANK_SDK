// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import {
  CausalMetricsEngine,
  CausalTracer,
  compareHlcStamps,
  formatTraceparent,
  InMemoryMetricsSink,
  InMemorySpanExporter,
  ObservabilityEventRouter,
  parseTraceparent,
  parseTracestate,
  W3CContextPropagator
} from "../../packages/level-1/core-observability/dist/index.js";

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

const ctx = (tenantId = "t-1", correlationId = "c-1", signal) => ({
  tenantId,
  correlationId,
  ...(signal ? { signal } : {})
});

await test("W3C traceparent/tracestate valid & invalid vectors", async () => {
  const valid = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
  const parsed = parseTraceparent(valid);
  assert.equal(parsed.ok, true);
  assert.equal(formatTraceparent(parsed.value), valid);

  assert.equal(parseTraceparent("01-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01").ok, false);
  assert.equal(parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01").ok, false);
  assert.equal(parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-0000000000000000-01").ok, false);
  assert.equal(parseTraceparent("malformed").ok, false);

  const ts = parseTracestate("congo=t61rcWkgMzE,rojo=00f067aa0ba902b7");
  assert.equal(ts.ok, true);
  assert.equal(ts.value.get("congo"), "t61rcWkgMzE");
  assert.equal(parseTracestate("BadKey=1").ok, false);

  const prop = new W3CContextPropagator();
  const headers = { traceparent: valid, tracestate: "app@v1=ok" };
  const ext = prop.extract(headers);
  assert.equal(ext.ok, true);
  const out = {};
  prop.inject(ext.value, out);
  assert.equal(out.traceparent, valid);
  assert.equal(out.tracestate, "app@v1=ok");
});

await test("CausalTracer HLC monotonicity on backward clock jump, redaction & AbortSignal", async () => {
  const clock = new ManualClock(10_000);
  const tracer = new CausalTracer({ nodeId: "node-a", clock });
  const exporter = new InMemorySpanExporter();

  const s1Res = tracer.startSpan(ctx("t1", "c1"), "root", {
    attributes: { token: "super-secret", route: "/v1/orders" }
  });
  assert.equal(s1Res.ok, true);
  const s1 = s1Res.value;

  // Backward physical clock jump must still produce strictly greater HLC
  clock.setMs(5_000);
  const s1End = s1.end("OK");
  assert.equal(s1End.ok, true);
  assert.ok(compareHlcStamps(s1End.value.endHlc, s1End.value.startHlc) > 0);
  assert.notEqual(s1End.value.attributes.token, "super-secret");
  assert.equal(s1End.value.attributes.route, "/v1/orders");

  // Double end rejected
  assert.equal(s1.end("OK").ok, false);

  // Remote child span preserves traceId and parentSpanId
  const s2Res = tracer.startSpan(ctx("t1", "c2"), "child", {
    parent: s1.context,
    remoteHlc: s1End.value.endHlc
  });
  assert.equal(s2Res.ok, true);
  assert.equal(s2Res.value.context.traceId, s1.context.traceId);
  const s2End = s2Res.value.end("OK");
  assert.equal(s2End.ok, true);
  assert.ok(compareHlcStamps(s2End.value.startHlc, s1End.value.endHlc) > 0);

  // AbortSignal prevents startSpan
  const ac = new AbortController();
  ac.abort();
  const abRes = tracer.startSpan(ctx("t1", "c3", ac.signal), "aborted");
  assert.equal(abRes.ok, false);
  assert.equal(abRes.error.code, "CONTEXT_ABORTED");

  const flushed = await tracer.flush(ctx("t1", "c4"), exporter);
  assert.equal(flushed.ok && flushed.value, 2);
  assert.equal(exporter.exported.length, 2);
});

await test("CausalMetricsEngine Counter, Gauge, Histogram & cardinality cap", async () => {
  const clock = new ManualClock(1_000);
  const metrics = new CausalMetricsEngine({
    nodeId: "node-m",
    clock,
    maxSeries: 3,
    cardinalityPolicy: "DROP_NEW"
  });
  const sink = new InMemoryMetricsSink();

  const c1 = metrics.incrementCounter("t1", "http.requests", 2, { labels: { method: "GET" }, traceId: "a".repeat(32) });
  assert.equal(c1.ok && c1.value, 2);
  assert.equal(metrics.incrementCounter("t1", "http.requests", -1).ok, false);

  const g1 = metrics.setGauge("t1", "queue.depth", 7);
  assert.equal(g1.ok && g1.value, 7);

  const h1 = metrics.observeHistogram("t1", "req.latency", 42, { buckets: [10, 50, 100] });
  assert.equal(h1.ok, true);
  assert.equal(h1.value.count, 1);
  assert.equal(h1.value.buckets["50"], 1);

  // Exceed maxSeries=3 with DROP_NEW
  const over = metrics.incrementCounter("t2", "extra.series", 1);
  assert.equal(over.ok, false);
  assert.equal(over.error.code, "CARDINALITY_LIMIT_EXCEEDED");
  assert.equal(metrics.droppedCount, 1);

  const flushed = await metrics.flush(ctx("t1", "flush"), sink);
  assert.equal(flushed.ok && flushed.value, 3);
  assert.equal(sink.flushed.length, 3);
});

await test("ObservabilityEventRouter wildcard routing, tenant filter, redaction, fault isolation & backpressure", async () => {
  const clock = new ManualClock(2_000);
  const router = new ObservabilityEventRouter({ clock, maxQueueSize: 2 });
  const received = [];

  router.subscribe("obs.trace.*", (ev) => {
    received.push(ev);
  }, "t1");
  router.subscribe("obs.**", () => {
    throw new Error("boom subscriber");
  });

  const pub1 = router.publish(ctx("t1", "c1"), "obs.trace.span", { apiKey: "secret-key", ok: true });
  assert.equal(pub1.ok, true);
  assert.notEqual(pub1.value.payload.apiKey, "secret-key");

  const pub2 = router.publish(ctx("t2", "c2"), "obs.trace.span", { msg: "other-tenant" });
  assert.equal(pub2.ok, true);

  // Queue full backpressure
  const pub3 = router.publish(ctx("t1", "c3"), "obs.trace.span", { msg: "overflow" });
  assert.equal(pub3.ok, false);
  assert.equal(pub3.error.code, "QUEUE_FULL");
  assert.equal(router.dropped, 1);

  const drained = await router.drain();
  assert.equal(drained.ok && drained.value, 2);
  assert.equal(received.length, 1); // tenant t1 only
  assert.equal(router.subscriberErrors, 2); // isolated failures
});

console.log(`\nObservability Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
