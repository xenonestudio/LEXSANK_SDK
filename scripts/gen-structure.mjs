// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-29 | Editado: 2026-12-29

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const LAYERS = ["level-0", "level-1", "adapters"];

const lines = [
  "<!-- LexSank - lexsank@lexsank.xyz - http://lexsank.xyz -->",
  "<!-- Creado: 2026-12-15 | Editado: 2026-12-29 -->",
  "",
  "# STRUCTURE — LEXSANK_SDK v0.3.1 (Live Index)",
  "",
  "- **Tags:** `v0.3.1` (actual), `v0.3.0`",
  "- **CI:** `.github/workflows/ci-slsa.yml` (`verify:full`, `npm audit`, SBOM, SLSA), `.github/workflows/sast-codeql.yml` (CodeQL SAST)",
  "- **SBOM:** `.antigravity/sbom.cdx.json` (CycloneDX, 69 componentes)",
  ""
];

let total = 0;
for (const layer of LAYERS) {
  const dir = path.join(ROOT, "packages", layer);
  const dirs = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  total += dirs.length;
  lines.push(`## packages/${layer} (${dirs.length})`);
  for (const d of dirs) {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, d.name, "package.json"), "utf8"));
    const deps = Object.keys(pkg.dependencies ?? {});
    const depText = deps.length > 0 ? deps.map((x) => `\`${x}\``).join(", ") : "_none_";
    lines.push(`- \`${pkg.name}@${pkg.version}\` — deps: ${depText}`);
  }
  lines.push("");
}

const scripts = fs
  .readdirSync(path.join(ROOT, "scripts", "tests"))
  .filter((f) => f.endsWith(".mjs"))
  .sort();
lines.push(`## scripts/tests (${scripts.length})`);
for (const f of scripts) {
  lines.push(`- \`scripts/tests/${f}\``);
}
lines.push("");

const docs = fs
  .readdirSync(path.join(ROOT, "docs"))
  .filter((f) => f.endsWith(".md"))
  .sort();
lines.push(`## docs (${docs.length})`);
for (const f of docs) {
  lines.push(`- \`docs/${f}\``);
}
lines.push("");

lines.splice(6, 0, `- **Total paquetes SDK:** ${total}`);
fs.writeFileSync(path.join(ROOT, "STRUCTURE.md"), lines.join("\n"), "utf8");
console.log(`STRUCTURE.md regenerated: packages=${total}, scripts=${scripts.length}, docs=${docs.length}`);
