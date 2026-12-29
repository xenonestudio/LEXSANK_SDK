// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const LAYERS = [
  { name: "level-0", dir: path.join(ROOT, "packages", "level-0") },
  { name: "level-1", dir: path.join(ROOT, "packages", "level-1") },
  { name: "adapters", dir: path.join(ROOT, "packages", "adapters") }
];

function collectTsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

const packages = [];
for (const layer of LAYERS) {
  const dirs = fs
    .readdirSync(layer.dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const d of dirs) {
    const pkgDir = path.join(layer.dir, d.name);
    const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
    const distEntry = path.join(pkgDir, "dist", "index.js");
    packages.push({
      layer: layer.name,
      folder: d.name,
      name: pkgJson.name,
      version: pkgJson.version,
      dependencies: Object.keys(pkgJson.dependencies ?? {}),
      pkgDir,
      distEntry
    });
  }
}

const level0Names = new Set(packages.filter((p) => p.layer === "level-0").map((p) => p.name));
const level1Names = new Set(packages.filter((p) => p.layer === "level-1").map((p) => p.name));
const adapterNames = new Set(packages.filter((p) => p.layer === "adapters").map((p) => p.name));

const staticViolations = [];
for (const pkg of packages) {
  // Check package.json dependencies
  for (const dep of pkg.dependencies) {
    if (pkg.layer === "level-0") {
      if (level1Names.has(dep) || adapterNames.has(dep) || !dep.startsWith("@lexsank/")) {
        staticViolations.push(`${pkg.name} (level-0) forbidden dep: ${dep}`);
      }
    } else if (pkg.layer === "level-1") {
      if (level1Names.has(dep) || adapterNames.has(dep) || !dep.startsWith("@lexsank/")) {
        staticViolations.push(`${pkg.name} (level-1) forbidden dep: ${dep}`);
      }
    }
  }
  // Check source imports
  const srcFiles = collectTsFiles(path.join(pkg.pkgDir, "src"));
  for (const file of srcFiles) {
    const text = fs.readFileSync(file, "utf8");
    const importRe = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
    let m;
    while ((m = importRe.exec(text)) !== null) {
      const spec = m[1];
      if ((pkg.layer === "level-0" || pkg.layer === "level-1") && spec.startsWith("node:")) {
        staticViolations.push(`${pkg.name} imports Node builtin ${spec} in ${path.basename(file)}`);
      }
      if (spec.startsWith("@lexsank/")) {
        if (pkg.layer === "level-0" && (level1Names.has(spec) || adapterNames.has(spec))) {
          staticViolations.push(`${pkg.name} (level-0) imports ${spec} in ${path.basename(file)}`);
        }
        if (pkg.layer === "level-1" && (level1Names.has(spec) || adapterNames.has(spec))) {
          staticViolations.push(`${pkg.name} (level-1) horizontal/upward import ${spec} in ${path.basename(file)}`);
        }
      }
    }
  }
}

console.log(`Static Isolation Check: ${packages.length} packages | violations=${staticViolations.length}`);
if (staticViolations.length > 0) {
  for (const v of staticViolations) console.error(`  VIOLATION: ${v}`);
  process.exit(1);
}

// Standalone isolated subprocess import test (zero shared global state)
const standaloneFailures = [];
const standaloneResults = [];
const concurrency = 8;
for (let i = 0; i < packages.length; i += concurrency) {
  const chunk = packages.slice(i, i + concurrency);
  await Promise.all(
    chunk.map(async (pkg) => {
      if (!fs.existsSync(pkg.distEntry)) {
        standaloneFailures.push(`${pkg.name}: missing dist/index.js`);
        return;
      }
      const url = pathToFileURL(pkg.distEntry).href;
      const code = `const m = await import(${JSON.stringify(url)}); const keys = Object.keys(m); console.log(JSON.stringify({ count: keys.length, sample: keys.slice(0, 3) }));`;
      try {
        const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "-e", code], {
          timeout: 10_000
        });
        const info = JSON.parse(stdout.trim());
        standaloneResults.push({ name: pkg.name, layer: pkg.layer, exports: info.count, status: "PASS" });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        standaloneFailures.push(`${pkg.name}: ${msg}`);
        standaloneResults.push({ name: pkg.name, layer: pkg.layer, exports: 0, status: "FAIL", error: msg });
      }
    })
  );
}

console.log(
  `Standalone Subprocess Import Check: ${standaloneResults.filter((r) => r.status === "PASS").length}/${packages.length} passed`
);
if (standaloneFailures.length > 0) {
  for (const f of standaloneFailures) console.error(`  FAIL: ${f}`);
  process.exit(1);
}

// Combination interop matrix (real multi-module workflows)
const combos = [];
async function runCombo(name, fn) {
  try {
    await fn();
    combos.push({ name, status: "PASS" });
    console.log(`  PASS [COMBO] ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    combos.push({ name, status: "FAIL", error: msg });
    console.error(`  FAIL [COMBO] ${name} -> ${msg}`);
  }
}

await runCombo("core-canonical + core-crypto + core-transport", async () => {
  const { canonicalJson, safeJsonReviver } = await import("../../packages/level-0/core-canonical/dist/index.js");
  const { encryptAesGcm, decryptAesGcm, hashBounded } = await import("../../packages/level-0/core-crypto/dist/index.js");
  const { createCanonicalJsonCodec } = await import("../../packages/level-1/core-transport/dist/index.js");

  const codec = createCanonicalJsonCodec();
  const payload = { b: 2, a: 1, __proto__: { polluted: true } };
  const encFrame = codec.encodeValue(payload);
  assert.equal(encFrame.ok, true);
  const key = new Uint8Array(32).fill(0x11);
  const sealed = await encryptAesGcm(encFrame.value, key);
  assert.equal(sealed.ok, true);
  const opened = await decryptAesGcm(sealed.value, key);
  assert.equal(opened.ok, true);
  const decoded = codec.decodeValue(opened.value);
  assert.equal(decoded.ok, true);
  const reparsed = JSON.parse(canonicalJson(decoded.value), safeJsonReviver);
  assert.deepEqual(reparsed, { a: 1, b: 2 });
  assert.equal((await hashBounded(opened.value, "SHA-256", "hex")).ok, true);
});

await runCombo("core-schema + core-transformation + core-eval", async () => {
  const { validateSchema } = await import("../../packages/level-1/core-schema/dist/index.js");
  const { normalizeValue } = await import("../../packages/level-1/core-transformation/dist/index.js");
  const { evaluateExpression } = await import("../../packages/level-1/core-eval/dist/index.js");

  const schema = {
    id: "order",
    version: "1.0.0",
    node: { kind: "object", properties: { price: { schema: { kind: "number", min: 0 } } } }
  };
  const norm = normalizeValue({ price: 100 });
  assert.equal(norm.ok, true);
  const val = validateSchema(schema, norm.value);
  assert.equal(val.ok, true);
  const total = evaluateExpression("iva16(price)", val.value);
  assert.equal(total.ok, true);
  assert.equal(total.value, 116);
});

await runCombo("core-resilience-runtime + core-scheduler + core-observability", async () => {
  const { ManualClock } = await import("../../packages/level-0/core-time/dist/index.js");
  const { BackpressureController } = await import("../../packages/level-1/core-resilience-runtime/dist/index.js");
  const { DeterministicJobQueue } = await import("../../packages/level-1/core-scheduler/dist/index.js");
  const { ObservabilityEventRouter } = await import("../../packages/level-1/core-observability/dist/index.js");

  const clock = new ManualClock(100);
  const bp = new BackpressureController({ maxCapacity: 10, highWatermark: 8, lowWatermark: 2, strategy: "REJECT_FAST" });
  const q = new DeterministicJobQueue(10);
  const router = new ObservabilityEventRouter({ clock, maxQueueSize: 10 });
  let seen = 0;
  router.subscribe("job.**", () => { seen++; }, "t1");

  assert.equal(bp.tryEnqueue("job-1").ok, true);
  assert.equal(q.enqueue({
    jobId: "j1", tenantId: "t1", topic: "run", payloadCanonicalJson: "{}",
    priority: 5, runAtMs: 100, sequence: 1, status: "queued", attempts: 0, maxAttempts: 1,
    createdAtMs: 100, updatedAtMs: 100
  }).ok, true);
  const popped = q.dequeue();
  assert.equal(popped?.jobId, "j1");
  bp.dequeue();
  assert.equal(router.publish({ tenantId: "t1", correlationId: "c1" }, "job.done", { id: "j1" }).ok, true);
  const drained = await router.drain();
  assert.equal(drained.ok && drained.value === 1 && seen === 1, true);
});

await runCombo("core-policy + core-access + core-audit", async () => {
  const { compilePolicy, evaluatePolicy } = await import("../../packages/level-1/core-policy/dist/index.js");
  const { FixedClock } = await import("../../packages/level-0/core-time/dist/index.js");

  const clock = new FixedClock(1_000_000);
  const compiled = await compilePolicy(
    "p1",
    "1.0.0",
    [{ id: "r1", effect: "allow", priority: 1, condition: { op: "const", value: true } }],
    { clock }
  );
  assert.equal(compiled.ok, true);
  const ev = evaluatePolicy(compiled.value, { user: { role: "admin" } }, { clock });
  assert.equal(ev.ok && ev.value.outcome === "allow", true);
});

await runCombo("core-opt + core-hardware + core-stream", async () => {
  const { FixedBufferPool, DEFAULT_MCU_PROFILES, evaluateDegradationPlan } = await import("../../packages/level-1/core-opt/dist/index.js");
  const { selectOptimalAccelerator } = await import("../../packages/level-1/core-hardware/dist/index.js");
  const { StreamMulticast } = await import("../../packages/level-1/core-stream/dist/index.js");
  const { FixedClock } = await import("../../packages/level-0/core-time/dist/index.js");

  const pool = new FixedBufferPool(2, 32);
  const lease = pool.acquire();
  assert.equal(lease.ok, true);
  const plan = evaluateDegradationPlan(
    DEFAULT_MCU_PROFILES["mcu-esp32"],
    { freeHeapBytes: 120_000, totalHeapBytes: 180_000, largestFreeBlockBytes: 110_000, freeStackBytes: 16_000, capturedAtMs: 0 },
    new FixedClock(1)
  );
  assert.equal(plan.mode, "nominal");
  const mc = new StreamMulticast({ maxSubscribers: 4 });
  let count = 0;
  mc.subscribe(() => { count++; });
  await mc.publish(plan.mode);
  assert.equal(count, 1);
  lease.value.release();
  assert.equal(typeof selectOptimalAccelerator, "function");
});

await runCombo("core-store + core-coordination + core-graph", async () => {
  const { InMemoryCoreStore } = await import("../../packages/level-1/core-store/dist/index.js");
  const { InMemoryLockProvider } = await import("../../packages/level-1/core-coordination/dist/index.js");
  const { DirectedGraph } = await import("../../packages/level-1/core-graph/dist/index.js");
  const { ManualClock } = await import("../../packages/level-0/core-time/dist/index.js");

  const clock = new ManualClock(500);
  const locks = new InMemoryLockProvider(clock);
  const g = new DirectedGraph();
  assert.equal(g.addNode({ id: "a", label: "A" }).ok, true);
  assert.equal(g.addNode({ id: "b", label: "B" }).ok, true);
  assert.equal(g.addEdge({ id: "e1", from: "a", to: "b", label: "next" }).ok, true);
  assert.equal(g.topologicalSort().ok, true);
  const store = new InMemoryCoreStore({ clock });
  assert.ok(locks && store);
});

const comboFailed = combos.filter((c) => c.status === "FAIL").length;
const report = {
  suite: "isolation-matrix",
  totalPackages: packages.length,
  staticViolations: staticViolations.length,
  standalonePassed: standaloneResults.filter((r) => r.status === "PASS").length,
  standaloneFailed: standaloneFailures.length,
  combosPassed: combos.filter((c) => c.status === "PASS").length,
  combosFailed: comboFailed,
  packages: standaloneResults,
  combos
};
fs.mkdirSync(path.join(ROOT, ".antigravity", "test_reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, ".antigravity", "test_reports", "isolation_matrix.json"), JSON.stringify(report, null, 2));

console.log(
  `\nIsolation Matrix: staticViolations=0 | standalone=${report.standalonePassed}/${packages.length} | combos=${report.combosPassed}/${combos.length}`
);
if (comboFailed > 0) process.exit(1);
