// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

import { canonicalJson, redactObject } from "../../packages/level-0/core-canonical/dist/index.js";
import { decryptAesGcm, encryptAesGcm } from "../../packages/level-0/core-crypto/dist/index.js";
import { FixedBufferPool } from "../../packages/level-1/core-opt/dist/index.js";
import { BackpressureController } from "../../packages/level-1/core-resilience-runtime/dist/index.js";
import { SeededPrng } from "../../packages/level-1/core-testing/dist/index.js";

const ROOT = process.cwd();
const MD_REPORT_PATH = path.resolve(ROOT, "docs", "REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md");
const JSON_REPORT_PATH = path.resolve(ROOT, ".antigravity", "test_reports", "unified_run.json");

const durationMinutes = Number(process.env.DURATION_MINUTES ?? "5");
const durationSeconds =
  process.env.DURATION_SECONDS !== undefined
    ? Number(process.env.DURATION_SECONDS)
    : Math.max(10, Math.round(durationMinutes * 60));

const toMb = (b) => Number((b / (1024 * 1024)).toFixed(2));

function runStep(name, cmd, args) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const startedAt = new Date().toISOString();
    const useCmd = process.platform === "win32" && cmd === "npm";
    const child = spawn(useCmd ? "cmd.exe" : cmd, useCmd ? ["/c", "npm", ...args] : args, {
      cwd: ROOT,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("close", (code) => {
      const durationMs = Number((performance.now() - t0).toFixed(2));
      const lines = (stdout + "\n" + stderr)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const issues = lines.filter(
        (l) => /\bFAIL\b|\bBREAK\b|\[DEFECT|ExperimentalWarning|Error:/i.test(l)
      );
      const summaryLine =
        lines
          .slice()
          .reverse()
          .find((l) => /passed|violations=|SBOM Generated|Complete:|Suite:/i.test(l)) ??
        lines.at(-1) ??
        "";
      resolve({
        name,
        startedAt,
        exitCode: code ?? 1,
        status: code === 0 ? "PASS" : "FAIL",
        durationMs,
        summaryLine,
        issues: issues.slice(0, 20)
      });
    });
  });
}

async function runRandomIntervalSoak(totalSec) {
  const prng = new SeededPrng(0x2026_1229);
  const bp = new BackpressureController({
    maxCapacity: 512,
    highWatermark: 400,
    lowWatermark: 128,
    strategy: "DROP_OLDEST"
  });
  const pool = new FixedBufferPool(16, 64);
  const key = new Uint8Array(32).fill(0x4a);
  const pt = new TextEncoder().encode("unified-soak-event-payload");

  const t0 = performance.now();
  const endAt = t0 + totalSec * 1000;
  const trace = [];
  let totalOps = 0;
  let cryptoOps = 0;
  let errors = 0;
  let nextReportAt = t0;
  let windowOps = 0;
  let windowStart = t0;
  let sampleIdx = 0;

  while (performance.now() < endAt) {
    const burstSize = prng.nextInt(500, 3500);
    for (let i = 0; i < burstSize; i++) {
      bp.tryEnqueue(i);
      if ((i & 1) === 0) bp.dequeue();
      const l = pool.acquire();
      if (l.ok) l.value.release();
      if ((i & 127) === 0) canonicalJson(redactObject({ idx: i, token: "Bearer secret_abc" }));
      totalOps++;
      windowOps++;
    }

    // Periodic real AES-256-GCM round-trip inside random bursts
    if (prng.nextBool(0.6)) {
      const enc = await encryptAesGcm(pt, key);
      if (!enc.ok) {
        errors++;
      } else {
        const dec = await decryptAesGcm(enc.value, key);
        if (!dec.ok) errors++;
        cryptoOps++;
      }
    }

    const now = performance.now();
    if (now >= nextReportAt) {
      if (typeof globalThis.gc === "function") globalThis.gc();
      const mem = process.memoryUsage();
      const winSec = Math.max(0.001, (now - windowStart) / 1000);
      trace.push({
        seq: ++sampleIdx,
        timestamp: new Date().toISOString(),
        elapsedSec: Number(((now - t0) / 1000).toFixed(1)),
        burstOps: windowOps,
        opsPerSec: Math.round(windowOps / winSec),
        cryptoOpsTotal: cryptoOps,
        bpSize: bp.size,
        poolAvailable: pool.available,
        heapUsedMb: toMb(mem.heapUsed),
        rssMb: toMb(mem.rss),
        errors
      });
      windowOps = 0;
      windowStart = now;
      // Record time trace every ~15s (or faster for short smoke runs)
      nextReportAt = now + Math.min(15_000, Math.max(2_000, (totalSec * 1000) / 20));
    }

    // Random interval pause (50ms - 350ms) to simulate uneven real traffic bursts
    const sleepMs = Math.min(prng.nextInt(50, 350), Math.max(0, Math.floor(endAt - performance.now())));
    if (sleepMs > 0) {
      await new Promise((r) => setTimeout(r, sleepMs));
    }
  }

  while (bp.dequeue() !== undefined) {
    // drain
  }
  if (typeof globalThis.gc === "function") globalThis.gc();
  const finalMem = process.memoryUsage();
  const elapsedSec = Number(((performance.now() - t0) / 1000).toFixed(2));
  return {
    elapsedSec,
    totalOps,
    avgOpsPerSec: Math.round(totalOps / Math.max(0.001, elapsedSec)),
    cryptoOps,
    errors,
    finalHeapUsedMb: toMb(finalMem.heapUsed),
    finalRssMb: toMb(finalMem.rss),
    trace
  };
}

const runStartIso = new Date().toISOString();
const t0All = performance.now();

console.log(`[UNIFIED] Starting full suite + random-interval soak (${durationSeconds}s)...`);
const stepResults = [];
stepResults.push(await runStep("verify:all (36 suites + formal + fuzz)", "npm", ["run", "verify:all"]));
stepResults.push(await runStep("stress-redteam-hardening (1M ops, chaos, sec)", "node", ["./scripts/tests/stress-redteam-hardening.mjs"]));
stepResults.push(await runStep("stress-break-limits (4-core + edge limits)", "node", ["./scripts/tests/stress-break-limits.mjs"]));
stepResults.push(await runStep("verify-isolation-matrix (53/53 + 6 combos)", "node", ["./scripts/tests/verify-isolation-matrix.mjs"]));
stepResults.push(await runStep("verify-industrial-qa (bypass, property, L7, WCET)", "node", ["./scripts/tests/verify-industrial-qa.mjs"]));
stepResults.push(await runStep("verify-high-assurance (SEU, Y2038, replay, power)", "node", ["./scripts/tests/verify-high-assurance.mjs"]));
stepResults.push(await runStep("verify-compliance-controls (zeroize, CDS, HITL)", "node", ["./scripts/tests/verify-compliance-controls.mjs"]));
stepResults.push(await runStep("verify-crypto-kat (NIST SHA-256, RFC5869, PoR)", "node", ["./scripts/tests/verify-crypto-kat.mjs"]));
stepResults.push(await runStep("verify-asvs-enterprise (ASVS, PCI, HIPAA, HECVAT)", "node", ["./scripts/tests/verify-asvs-enterprise.mjs"]));

console.log(`[UNIFIED] Running continuous random-interval soak for ${durationSeconds}s...`);
const soak = await runRandomIntervalSoak(durationSeconds);
const totalDurationSec = Number(((performance.now() - t0All) / 1000).toFixed(2));
const failedSteps = stepResults.filter((s) => s.status === "FAIL");

const allIssues = stepResults.flatMap((s) => s.issues.map((i) => ({ suite: s.name, detail: i })));

const summaryJson = {
  startedAt: runStartIso,
  finishedAt: new Date().toISOString(),
  totalDurationSec,
  stepsPassed: stepResults.length - failedSteps.length,
  stepsFailed: failedSteps.length,
  steps: stepResults,
  soak,
  issuesFound: allIssues
};

fs.mkdirSync(path.dirname(JSON_REPORT_PATH), { recursive: true });
fs.writeFileSync(JSON_REPORT_PATH, JSON.stringify(summaryJson, null, 2), "utf8");

// Generate Markdown Report
const mdLines = [
  "<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->",
  "<!-- Creado: 2026-12-29 | Editado: 2026-12-29 -->",
  "",
  "# Reporte Unificado de Pruebas, Errores y Traza Temporal — LEXSANK_SDK v0.3.0",
  "",
  `- **Inicio (UTC):** \`${runStartIso}\``,
  `- **Fin (UTC):** \`${summaryJson.finishedAt}\``,
  `- **Duración total:** \`${totalDurationSec} s\``,
  `- **Suites ejecutadas:** **${summaryJson.stepsPassed} PASS / ${summaryJson.stepsFailed} FAIL**`,
  `- **Soak continuo con intervalos aleatorios:** \`${soak.elapsedSec} s\` | **\`${soak.totalOps.toLocaleString("en-US")}\` ops** (\`${soak.avgOpsPerSec.toLocaleString("en-US")} ops/s\`) | \`${soak.cryptoOps}\` ops AES-256-GCM | \`${soak.errors}\` errores`,
  `- **Memoria final tras drenado y GC:** Heap \`${soak.finalHeapUsedMb} MB\` | RSS \`${soak.finalRssMb} MB\``,
  "",
  "---",
  "",
  "## 1. Resumen de todas las suites ejecutadas",
  "",
  "| Suite | Estado | Duración (ms) | Resumen |",
  "| :--- | :---: | ---: | :--- |",
  ...stepResults.map(
    (s) => `| ${s.name} | **${s.status}** | ${s.durationMs} | \`${s.summaryLine.replace(/\|/g, "/")}\` |`
  ),
  "",
  "---",
  "",
  "## 2. Errores, advertencias y hallazgos detectados",
  "",
  allIssues.length === 0
    ? "- Ningún error, fallo ni advertencia registrada."
    : allIssues.map((it) => `- **[${it.suite}]** \`${it.detail.replace(/`/g, "'")}\``).join("\n"),
  "",
  "---",
  "",
  "## 3. Traza temporal de rendimiento y eventos (soak en intervalos aleatorios)",
  "",
  "| # | Timestamp (UTC) | Tiempo (s) | Ops ventana | Ops/s | Cripto acum. | Heap (MB) | RSS (MB) | Errores |",
  "| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...soak.trace.map(
    (t) =>
      `| ${t.seq} | \`${t.timestamp}\` | ${t.elapsedSec} | ${t.burstOps} | ${t.opsPerSec} | ${t.cryptoOpsTotal} | ${t.heapUsedMb} | ${t.rssMb} | ${t.errors} |`
  ),
  "",
  "---",
  "",
  "## 4. Cómo reproducir",
  "",
  "```powershell",
  "# 5 minutos (por defecto)",
  "npm run verify:report",
  "",
  "# 10 minutos",
  "$env:DURATION_MINUTES=10; npm run verify:report",
  "```",
  ""
];

fs.writeFileSync(MD_REPORT_PATH, mdLines.join("\n"), "utf8");
console.log(`[UNIFIED] Done in ${totalDurationSec}s | Report: docs/REPORTE_UNIFICADO_PRUEBAS_v0.3.0.md`);
if (failedSteps.length > 0 || soak.errors > 0) process.exit(1);
