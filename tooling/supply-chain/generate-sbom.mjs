// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const rootDir = process.cwd();
const packageGroupRoots = [
  "packages/level-0",
  "packages/level-1",
  "packages/adapters"
];
const directPackageDirs = [
  "packages/core-tokens",
  "packages/core-bus",
  "packages/core-kinematics",
  "packages/core-a11y",
  "packages/platform-web",
  "packages/platform-android"
];

function collectFilesRecursive(dir, extensions) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
        results.push(fullPath);
      }
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

function sha256DirectoryRecursive(baseDir, extensions) {
  const files = collectFilesRecursive(baseDir, extensions);
  if (files.length === 0) return null;

  const hash = crypto.createHash("sha256");
  for (const filePath of files) {
    const rel = path.relative(baseDir, filePath).replace(/\\/g, "/");
    hash.update(rel);
    hash.update("\0");
    hash.update(fs.readFileSync(filePath));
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

const packageDirs = [];
for (const group of packageGroupRoots) {
  const groupDir = path.join(rootDir, group);
  if (!fs.existsSync(groupDir)) continue;
  const entries = fs.readdirSync(groupDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.isDirectory()) {
      packageDirs.push(path.join(groupDir, entry.name));
    }
  }
}
for (const relDir of directPackageDirs) {
  const full = path.join(rootDir, relDir);
  if (fs.existsSync(full)) packageDirs.push(full);
}

const components = [];
for (const pkgDir of packageDirs) {
  const pkgJsonPath = path.join(pkgDir, "package.json");
  const isAndroidGradle = !fs.existsSync(pkgJsonPath) && fs.existsSync(path.join(pkgDir, "build.gradle.kts"));

  if (isAndroidGradle) {
    const ktHash = sha256DirectoryRecursive(path.join(pkgDir, "src"), [".kt"]);
    components.push({
      type: "library",
      "bom-ref": "com.lexsank.sdk:platform-android@0.2.0",
      name: "com.lexsank.sdk:platform-android",
      version: "0.2.0",
      purl: "pkg:maven/com.lexsank.sdk/platform-android@0.2.0",
      ...(ktHash ? { hashes: [{ alg: "SHA-256", content: ktHash }] } : {})
    });
    continue;
  }

  if (!fs.existsSync(pkgJsonPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  const distHash = sha256DirectoryRecursive(path.join(pkgDir, "dist"), [".js", ".css", ".kt"]);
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
