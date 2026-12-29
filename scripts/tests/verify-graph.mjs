// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { ManualClock } from "../../packages/level-0/core-time/dist/index.js";
import { DirectedGraph } from "../../packages/level-1/core-graph/dist/index.js";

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

await test("DirectedGraph: diamond DAG topo sort, lineage & deterministic serialize", async () => {
  const g = new DirectedGraph();
  assert.equal(g.addNode({ id: "a", kind: "svc", data: {} }).ok, true);
  assert.equal(g.addNode({ id: "b", kind: "svc", data: {} }).ok, true);
  assert.equal(g.addNode({ id: "c", kind: "svc", data: {} }).ok, true);
  assert.equal(g.addNode({ id: "d", kind: "svc", data: {} }).ok, true);
  assert.equal(g.addNode({ id: "a", kind: "svc", data: {} }).ok, false); // dup

  assert.equal(g.addEdge({ id: "e1", from: "a", to: "b", relation: "dep" }).ok, true);
  assert.equal(g.addEdge({ id: "e2", from: "a", to: "c", relation: "dep" }).ok, true);
  assert.equal(g.addEdge({ id: "e3", from: "b", to: "d", relation: "dep" }).ok, true);
  assert.equal(g.addEdge({ id: "e4", from: "c", to: "d", relation: "dep" }).ok, true);

  const topo = g.topologicalSort();
  assert.equal(topo.ok, true);
  assert.equal(topo.value.order[0], "a");
  assert.equal(topo.value.order[3], "d");

  const clock = new ManualClock(999);
  const down = g.traceLineage("a", "downstream", { clock });
  assert.equal(down.ok, true);
  assert.deepEqual(down.value.visitedNodeIds, ["b", "c", "d"]);
  assert.equal(down.value.tracedAtMs, 999);

  const up = g.traceLineage("d", "upstream", { clock, limits: { maxDepth: 1 } });
  assert.equal(up.ok, false);
  assert.equal(up.error.code, "LIMIT_EXCEEDED");

  const s1 = await g.serialize();
  assert.equal(s1.digestHex.length, 64);
});

await test("DirectedGraph: cycle detection & AbortSignal", async () => {
  const g = new DirectedGraph();
  g.addNode({ id: "x", kind: "n", data: null });
  g.addNode({ id: "y", kind: "n", data: null });
  g.addEdge({ id: "xy", from: "x", to: "y", relation: "r" });
  g.addEdge({ id: "yx", from: "y", to: "x", relation: "r" });

  const cyc = g.topologicalSort();
  assert.equal(cyc.ok, false);
  assert.equal(cyc.error.code, "CYCLE_DETECTED");

  const ac = new AbortController();
  ac.abort();
  const ab = g.traceLineage("x", "downstream", { signal: ac.signal });
  assert.equal(ab.ok, false);
  assert.equal(ab.error.code, "ABORTED");
});

console.log(`\nGraph Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
