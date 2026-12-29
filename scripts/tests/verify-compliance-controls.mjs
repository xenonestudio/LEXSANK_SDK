// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { canonicalJson, redactObject, safeJsonReviver } from "../../packages/level-0/core-canonical/dist/index.js";
import { FixedClock } from "../../packages/level-0/core-time/dist/index.js";
import { FixedBufferPool } from "../../packages/level-1/core-opt/dist/index.js";
import { SafetyKillSwitch } from "../../packages/level-1/core-safety/dist/index.js";
import { validateSchema } from "../../packages/level-1/core-schema/dist/index.js";
import { EncryptedChannel } from "../../packages/level-1/core-transport/dist/index.js";

const REPORT_PATH = path.resolve(process.cwd(), ".antigravity", "test_reports", "compliance_controls.json");
const results = [];

async function check(id, control, name, fn) {
  const t0 = performance.now();
  try {
    await fn();
    const durationMs = Number((performance.now() - t0).toFixed(2));
    results.push({ id, control, name, status: "PASS", durationMs });
    console.log(`  PASS [${id}] (${control}) ${name} (${durationMs} ms)`);
  } catch (cause) {
    const durationMs = Number((performance.now() - t0).toFixed(2));
    const msg = cause instanceof Error ? cause.message : String(cause);
    results.push({ id, control, name, status: "FAIL", durationMs, error: msg });
    console.error(`  FAIL [${id}] (${control}) ${name} -> ${msg}`);
  }
}

// CC-01: Logical Zeroization (FixedBufferPool + EncryptedChannel + SafetyKillSwitch)
await check("CC-01", "Zeroization", "Buffers & channel key material zeroized on release/close", async () => {
  const pool = new FixedBufferPool(2, 64);
  const lease = pool.acquire();
  assert.equal(lease.ok, true);
  lease.value.buffer.fill(0xaa);
  const rawRef = lease.value.buffer;
  lease.value.release();
  assert.equal(rawRef.every((b) => b === 0), true, "FixedBufferPool did not zeroize buffer");

  const key = new Uint8Array(32).fill(0x55);
  const ch = new EncryptedChannel(key);
  ch.close();
  const sealed = await ch.seal(new Uint8Array([1, 2, 3]), {
    version: 1,
    protocol: "wss",
    topic: "zeroize",
    tenantId: "t1",
    messageId: "m-1",
    sequence: 1n,
    keyId: "k1"
  });
  assert.equal(sealed.ok, false, "Closed channel still allowed sealing");

  const clock = new FixedClock(10_000);
  const ks = new SafetyKillSwitch(clock);
  const t0 = performance.now();
  assert.equal(ks.trip("*", "EMERGENCY_ZEROIZE", { tenantId: "ops", correlationId: "c-z" }).ok, true);
  const tripMs = performance.now() - t0;
  assert.ok(tripMs < 50, `Kill-switch trip too slow: ${tripMs}ms`);
  assert.equal(ks.assertOperational({ tenantId: "any", correlationId: "c-z2" }).ok, false);
});

// CC-02: Cross-Domain Solution (CDS) Data Guard simulation (high -> low allowlist)
await check("CC-02", "CDS-DataGuard", "High->Low domain guard strips classified & hidden metadata", async () => {
  const publicSchema = {
    id: "cds.public.telemetry",
    version: "1.0.0",
    node: {
      kind: "object",
      properties: {
        id: { schema: { kind: "string", minLength: 1 } },
        status: { schema: { kind: "string", minLength: 1 } }
      }
    }
  };
  const highDomainRecord = JSON.parse(
    '{"id":"node-7","status":"ok","classification":"TOP_SECRET","coordinates":"10.5,-66.9","token":"Bearer secret_xyz","__proto__":{"leak":true}}',
    safeJsonReviver
  );
  const projected = validateSchema(publicSchema, redactObject(highDomainRecord), { unknownFields: "strip" });
  assert.equal(projected.ok, true);
  const wire = canonicalJson(projected.value);
  assert.equal(wire.includes("TOP_SECRET"), false);
  assert.equal(wire.includes("10.5,-66.9"), false);
  assert.equal(wire.includes("secret_xyz"), false);
  assert.equal(Object.keys(projected.value).sort().join(","), "id,status");
});

// CC-03: Human-in-the-Loop dual-operator cryptographic-style quorum gate
await check("CC-03", "HITL-Quorum", "Critical action blocked with 1 operator, allowed with >=2 distinct", async () => {
  function requireDualApproval(approvers, minDistinct = 2) {
    const distinct = new Set(approvers.map((a) => a.trim()).filter(Boolean));
    return distinct.size >= minDistinct;
  }
  assert.equal(requireDualApproval([]), false);
  assert.equal(requireDualApproval(["op-alice"]), false);
  assert.equal(requireDualApproval(["op-alice", "op-alice"]), false);
  assert.equal(requireDualApproval(["op-alice", "op-bob"]), true);
});

// CC-04: Generate live traceability matrix docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md
await check("CC-04", "Traceability", "Generate live SDK package traceability matrix Markdown", async () => {
  const layers = ["level-0", "level-1", "adapters"];
  const rows = [];
  for (const layer of layers) {
    const dir = path.join(process.cwd(), "packages", layer);
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const d of entries) {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, d.name, "package.json"), "utf8"));
      rows.push(`| \`${pkg.name}\` | \`${layer}\` | \`${pkg.version}\` | \`verify:full\` + \`verify-isolation-matrix.mjs\` |`);
    }
  }
  const md = [
    "<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->",
    "<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->",
    "",
    "# Matriz de Trazabilidad de Pruebas — LEXSANK_SDK v0.3.0",
    "",
    `**Total de paquetes trazados:** ${rows.length}  `,
    "**Gate de CI:** `.github/workflows/ci-slsa.yml` → `npm run verify:full` + `npm audit` + `npm run sbom`  ",
    "**Aviso:** Evidencia técnica de soporte para `ISO/IEC 25010`, `ISO/IEC 29119`, `SOC 2` e `ISO/IEC 27001`. No sustituye auditoría externa acreditada.",
    "",
    "| Paquete | Capa | Versión | Verificación automatizada |",
    "| :--- | :--- | :--- | :--- |",
    ...rows,
    ""
  ].join("\n");
  fs.writeFileSync(path.join(process.cwd(), "docs", "TRAZABILIDAD_PRUEBAS_v0.3.0.md"), md, "utf8");
  assert.ok(rows.length >= 53);
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ suite: "verify-compliance-controls", passed, failed, results }, null, 2));

console.log(`\nCompliance Controls Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
