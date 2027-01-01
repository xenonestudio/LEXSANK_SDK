// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2027-01-01 | Editado: 2027-01-01

import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const scanRoots = ["packages", "scripts", "tooling", "apps", ".github"];
const ignoreDirs = new Set(["node_modules", "dist", "dist-tests", ".git", "build", "compose_metrics"]);
const textExts = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".yml", ".yaml", ".md", ".kt", ".gradle"]);

const patterns = [
  { name: "Private Key PEM", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: "GitHub PAT", regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/ },
  { name: "AWS Access Key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Google API Key", regex: /\bAIza[0-9A-Za-z\-_]{35}\b/ },
  { name: "OpenAI-style Key", regex: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { name: "JWT Literal", regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ }
];

const findings = [];
let filesScanned = 0;

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile() && textExts.has(path.extname(entry.name))) {
      if (path.resolve(full) === path.resolve(rootDir, "scripts", "secret-scan.mjs")) continue;
      filesScanned++;
      const relPath = path.relative(rootDir, full);
      const text = fs.readFileSync(full, "utf8");
      const lines = text.split(/\r?\n/);
      const isTestFile = relPath.startsWith(`scripts${path.sep}tests${path.sep}`) || relPath.startsWith("scripts/tests/");
      for (let i = 0; i < lines.length; i++) {
        if (isTestFile && /(fake|sample|repeated)(Pem|Jwt)/i.test(lines[i])) continue;
        for (const p of patterns) {
          if (p.regex.test(lines[i])) {
            findings.push(`${relPath}:${i + 1} [${p.name}]`);
          }
        }
      }
    }
  }
}

for (const rel of scanRoots) {
  walk(path.join(rootDir, rel));
}

console.log(`Secret Scan: ${filesScanned} files scanned | findings=${findings.length}`);
if (findings.length > 0) {
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}
