// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const rootDir = process.cwd();
const packageRoots = [
  "packages/level-0",
  "packages/level-1",
  "packages/adapters"
];

function sha256DistDirectory(distDir) {
  if (!fs.existsSync(distDir)) return null;
  const files = fs
    .readdirSync(distDir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".js"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
  if (files.length === 0) return null;

  const hash = crypto.createHash("sha256");
  for (const name of files) {
    hash.update(name);
    hash.update("\0");
    hash.update(fs.readFileSync(path.join(distDir, name)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function getCommitTimestamp() {
  try {
    return execSync("git log -1 --format=%cI", { cwd: rootDir, stdio: ["ignore", "pipe", "ignore"] })
      .toString("utf8")
      .trim();
  } catch {
    return "2026-12-16T00:00:00Z";
  }
}

const components = [];
for (const group of packageRoots) {
  const groupDir = path.join(rootDir, group);
  if (!fs.existsSync(groupDir)) continue;
  const entries = fs.readdirSync(groupDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgJsonPath = path.join(groupDir, entry.name, "package.json");
    if (!fs.existsSync(pkgJsonPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    const distHash = sha256DistDirectory(path.join(groupDir, entry.name, "dist"));
    const hashes = distHash ? [{ alg: "SHA-256", content: distHash }] : [];

    components.push({
      type: "library",
      "bom-ref": `${pkg.name}@${pkg.version}`,
      name: pkg.name,
      version: pkg.version,
      purl: `pkg:npm/${pkg.name.replace("@", "%40")}@${pkg.version}`,
      ...(hashes.length > 0 ? { hashes } : {})
    });
  }
}

const sbom = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  version: 1,
  metadata: {
    timestamp: getCommitTimestamp(),
    component: {
      type: "application",
      name: "LEXSANK_SDK",
      version: "0.2.0"
    }
  },
  components
};

const outPath = path.join(rootDir, ".antigravity", "sbom.cdx.json");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(sbom, null, 2)}\n`, "utf8");
console.log(`SBOM Generated: components=${components.length} -> ${path.relative(rootDir, outPath)}`);
