// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-16 | Editado: 2026-12-16

import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));

function discoverLayerDirs(layer) {
  const base = path.join(rootDir, "packages", layer);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((d) => `packages/${layer}/${d.name}`);
}

const level0Dirs = discoverLayerDirs("level-0");
const level1Dirs = discoverLayerDirs("level-1");
const adapterDirs = discoverLayerDirs("adapters");
const level3Dirs = discoverLayerDirs("level-3");

const allowedLevel0Names = new Set([
  "@lexsank/core-canonical",
  "@lexsank/core-time",
  "@lexsank/core-kernel",
  "@lexsank/core-crypto",
  "@lexsank/core-patterns",
  "@lexsank/core-resilience"
]);

const violations = [];

// 1. Workspaces check
const workspaces = Array.isArray(rootPkg.workspaces) ? rootPkg.workspaces : [];
for (const required of ["packages/level-0/*", "packages/level-1/*", "packages/adapters/*"]) {
  if (!workspaces.includes(required)) {
    violations.push(`Missing workspace glob in root package.json: ${required}`);
  }
}

function listTsFiles(dir) {
  const full = path.join(rootDir, dir, "src");
  if (!fs.existsSync(full)) return [];
  const results = [];
  const stack = [full];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".ts")) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

// 2. Audit level-0 and level-1 packages
for (const dir of [...level0Dirs, ...level1Dirs]) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, dir, "package.json"), "utf8"));
  if (pkg.type !== "module") violations.push(`Not ESM: ${dir}`);

  const deps = pkg.dependencies ?? {};
  for (const depName of Object.keys(deps)) {
    if (!allowedLevel0Names.has(depName)) {
      violations.push(`Forbidden dependency in ${dir}: ${depName}`);
    }
  }

  for (const file of listTsFiles(dir)) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);
    if (!src.includes("LexSank - lexsank@lexsank.xyz")) violations.push(`Missing authorship header: ${rel}`);
    if (/:\s*any\b|as\s+any\b/.test(src)) violations.push(`Forbidden 'any' type: ${rel}`);
    if (/@lexsank\/adapter-/.test(src)) violations.push(`Reverse dependency on adapter in ${rel}`);
    if (dir.startsWith("packages/level-1/") && /JSON\.stringify\(/.test(src)) {
      violations.push(`Raw JSON.stringify in level-1: ${rel}`);
    }
    if (!dir.includes("core-time") && !dir.includes("core-canonical") && /Date\.now\(|new Date\(/.test(src)) {
      violations.push(`Direct Date call outside core-time: ${rel}`);
    }
  }
}

// 3. Audit adapter packages
for (const dir of adapterDirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, dir, "package.json"), "utf8"));
  if (pkg.type !== "module") violations.push(`Not ESM: ${dir}`);

  for (const file of listTsFiles(dir)) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);
    if (!src.includes("LexSank - lexsank@lexsank.xyz")) violations.push(`Missing authorship header: ${rel}`);
    if (/:\s*any\b|as\s+any\b/.test(src)) violations.push(`Forbidden 'any' type: ${rel}`);
    if (/JSON\.stringify\(/.test(src)) violations.push(`Raw JSON.stringify in adapter: ${rel}`);
    if (/Date\.now\(|new Date\(/.test(src)) violations.push(`Direct Date call in adapter: ${rel}`);

    // Check SQL template interpolations in DML/DDL statements
    const sqlInterpolations = src.match(/`[^`]*\b(SELECT|INSERT|UPDATE|DELETE|CREATE)\b[^`]*\$\{[^}]+\}[^`]*`/gi) ?? [];
    if (sqlInterpolations.length > 0) {
      violations.push(`Unparameterized SQL interpolation in ${rel}`);
    }
  }
}

// 4. Audit level-3 composition roots (cross-L1 composition allowed, hygiene enforced)
for (const dir of level3Dirs) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, dir, "package.json"), "utf8"));
  if (pkg.type !== "module") violations.push(`Not ESM: ${dir}`);
  if (!pkg.exports || !pkg.exports["."]) violations.push(`Missing exports in ${dir}`);

  for (const file of listTsFiles(dir)) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(rootDir, file);
    if (!src.includes("LexSank - lexsank@lexsank.xyz")) violations.push(`Missing authorship header: ${rel}`);
    if (/:\s*any\b|as\s+any\b/.test(src)) violations.push(`Forbidden 'any' type: ${rel}`);
    if (/@ts-ignore|@ts-expect-error/.test(src)) violations.push(`Forbidden ts-ignore in ${rel}`);
    if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(src)) violations.push(`Empty catch block in ${rel}`);
    if (/Date\.now\(|new Date\(/.test(src)) violations.push(`Direct Date call in level-3: ${rel}`);
  }
}

const totalPackages = level0Dirs.length + level1Dirs.length + adapterDirs.length + level3Dirs.length;
console.log(`Governance Audit: ${totalPackages} packages checked | violations=${violations.length}`);
if (violations.length > 0) {
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}
