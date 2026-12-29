// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { canonicalJson, redactObject, safeJsonReviver } from "../../packages/level-0/core-canonical/dist/index.js";
import { timingSafeEqualHex } from "../../packages/level-0/core-crypto/dist/index.js";
import { validateSchema } from "../../packages/level-1/core-schema/dist/index.js";

const ROOT = process.cwd();
const REPORT_PATH = path.resolve(ROOT, ".antigravity", "test_reports", "asvs_enterprise.json");
const results = [];

function collectTsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...collectTsFiles(full));
    else if (e.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

async function check(id, standard, name, fn) {
  try {
    await fn();
    results.push({ id, standard, name, status: "PASS" });
    console.log(`  PASS [${id}] (${standard}) ${name}`);
  } catch (cause) {
    const msg = cause instanceof Error ? cause.message : String(cause);
    results.push({ id, standard, name, status: "FAIL", error: msg });
    console.error(`  FAIL [${id}] (${standard}) ${name} -> ${msg}`);
  }
}

// 1. ASVS V2/V3 & CASA: zero hardcoded secrets in level-0 / level-1 sources
await check("ENT-01", "ASVS/CASA", "Zero hardcoded secrets or private keys in SDK src", async () => {
  const secretPatterns = [
    /AKIA[0-9A-Z]{16}/,
    /sk_live_[0-9a-zA-Z]{16,}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /ghp_[0-9a-zA-Z]{30,}/
  ];
  const files = [
    ...collectTsFiles(path.join(ROOT, "packages", "level-0")),
    ...collectTsFiles(path.join(ROOT, "packages", "level-1"))
  ];
  const hits = [];
  for (const file of files) {
    const txt = fs.readFileSync(file, "utf8");
    for (const re of secretPatterns) {
      if (re.test(txt)) hits.push(`${path.relative(ROOT, file)} matched ${re}`);
    }
  }
  assert.equal(hits.length, 0, `Secret patterns found: ${hits.join("; ")}`);
});

// 2. ASVS V7 / Apple / CASA: zero cleartext http:// URLs in executable lines (excluding authorship header)
await check("ENT-02", "ASVS/Apple/CASA", "Zero cleartext http:// URLs in SDK runtime code", async () => {
  const files = [
    ...collectTsFiles(path.join(ROOT, "packages", "level-0")),
    ...collectTsFiles(path.join(ROOT, "packages", "level-1"))
  ];
  const hits = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) continue;
      if (/http:\/\/(?!127\.0\.0\.1|localhost)/i.test(line)) {
        hits.push(`${path.relative(ROOT, file)}:${i + 1}`);
      }
    }
  }
  assert.equal(hits.length, 0, `Cleartext URLs found: ${hits.join(", ")}`);
});

// 3. PCI-DSS Req 3 / HIPAA / FERPA: sensitive key redaction without false positives
await check("ENT-03", "PCI-DSS/HIPAA/FERPA", "Redacts PAN/CVV/CVC/IBAN/PIN/passport/MRN/studentId without breaking safe keys", async () => {
  const input = {
    pan: "4111111111111111",
    cvv: "123",
    cvc: "456",
    iban: "DE89370400440532013000",
    pin: "9988",
    passport: "AB123456",
    mrn: "MRN-7788",
    studentId: "STU-2026-01",
    panel: "dashboard",
    spinner: true,
    company: "LexSank"
  };
  const out = redactObject(input);
  assert.equal(out.pan, "[REDACTED]");
  assert.equal(out.cvv, "[REDACTED]");
  assert.equal(out.cvc, "[REDACTED]");
  assert.equal(out.iban, "[REDACTED]");
  assert.equal(out.pin, "[REDACTED]");
  assert.equal(out.passport, "[REDACTED]");
  assert.equal(out.mrn, "[REDACTED]");
  assert.equal(out.studentId, "[REDACTED]");
  // Non-sensitive keys MUST remain untouched
  assert.equal(out.panel, "dashboard");
  assert.equal(out.spinner, true);
  assert.equal(out.company, "LexSank");
});

// 4. ASVS V5: Validation strictness & anti-proto across JSON/Schema
await check("ENT-04", "ASVS-V5", "Strict schema rejects unknown fields and safeJsonReviver blocks proto pollution", async () => {
  const schema = {
    id: "ent",
    version: "1.0.0",
    node: { kind: "object", properties: { name: { schema: { kind: "string", minLength: 1 } } } }
  };
  assert.equal(validateSchema(schema, { name: "ok", extra: 1 }, { unknownFields: "reject" }).ok, false);
  const parsed = JSON.parse('{"name":"ok","__proto__":{"pwned":true}}', safeJsonReviver);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, "__proto__"), false);
  assert.equal({}.pwned, undefined);
  assert.equal(canonicalJson(parsed), '{"name":"ok"}');
  assert.equal(timingSafeEqualHex("abcd", "abcd"), true);
  assert.equal(timingSafeEqualHex("abcd", "abce"), false);
});

// 5. HECVAT / SOC 2 / ISO 27001 readiness artifacts present & valid
await check("ENT-05", "HECVAT/SOC2/ISO27001", "Lockfile, SBOM, traceability, standards map & SAST workflow present", async () => {
  const required = [
    "package-lock.json",
    ".antigravity/sbom.cdx.json",
    ".github/workflows/ci-slsa.yml",
    ".github/workflows/sast-codeql.yml",
    "docs/TRAZABILIDAD_PRUEBAS_v0.3.0.md",
    "docs/MAPA_ESTANDARES_Y_ALCANCE_v0.3.0.md"
  ];
  for (const rel of required) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing required artifact: ${rel}`);
  }
  const sbom = JSON.parse(fs.readFileSync(path.join(ROOT, ".antigravity/sbom.cdx.json"), "utf8"));
  assert.ok(Array.isArray(sbom.components) && sbom.components.length >= 59);
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL").length;
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
fs.writeFileSync(REPORT_PATH, JSON.stringify({ suite: "verify-asvs-enterprise", passed, failed, results }, null, 2));

console.log(`\nASVS & Enterprise Readiness Suite: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
