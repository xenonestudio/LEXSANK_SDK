// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const updateLock = process.argv.includes('--update-lock');

const CORE_PACKAGES = ['core-tokens', 'core-bus', 'core-kinematics', 'core-a11y'];
const FORBIDDEN_CORE_IMPORTS = [
  /from\s+['"]react['"]/,
  /from\s+['"]react-dom['"]/,
  /from\s+['"]@lexsank\/platform-/,
  /\bdocument\./,
  /\bwindow\./,
];
const FORBIDDEN_SECURITY_SINKS = [
  /\bdangerouslySetInnerHTML\b/,
  /\.innerHTML\s*=/,
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
];

function collectTsFiles(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'tests') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function extractExportedSymbols(dtsContent) {
  const symbols = new Set();
  const matches = dtsContent.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g);
  for (const m of matches) {
    const body = m[1] ?? '';
    for (const part of body.split(',')) {
      const clean = part.trim().split(/\s+as\s+/).pop()?.trim();
      if (clean) symbols.add(clean);
    }
  }
  return Array.from(symbols).sort();
}

const failures = [];

// 1. Architectural isolation check (0 platform imports in Level 0-1 core-*)
for (const pkg of CORE_PACKAGES) {
  const pkgJsonPath = resolve(repoRoot, 'packages', pkg, 'package.json');
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  if (pkgJson.sideEffects !== false) {
    failures.push(`${pkg}: package.json must declare "sideEffects": false`);
  }
  const externalDeps = Object.keys(pkgJson.dependencies ?? {}).filter((d) => !d.startsWith('@lexsank/core-'));
  if (externalDeps.length > 0) {
    failures.push(`${pkg}: forbidden external runtime dependencies (${externalDeps.join(', ')})`);
  }

  const srcDir = resolve(repoRoot, 'packages', pkg, 'src');
  for (const file of collectTsFiles(srcDir)) {
    const content = readFileSync(file, 'utf8');
    for (const pattern of FORBIDDEN_CORE_IMPORTS) {
      if (pattern.test(content)) {
        failures.push(`${pkg}: forbidden platform reference (${pattern}) in ${file}`);
      }
    }
    for (const sink of FORBIDDEN_SECURITY_SINKS) {
      if (sink.test(content)) {
        failures.push(`${pkg}: forbidden XSS/injection sink (${sink}) in ${file}`);
      }
    }
  }
}

// 1b. Scan platform-web for forbidden XSS/injection sinks, hardcoded chromatic colors, and rogue schedulers
const CHROMATIC_OKLCH = /oklch\(\s*(?!1[\s_]+0[\s_]+0|0[\s_]+0[\s_]+0)/;
for (const file of collectTsFiles(resolve(repoRoot, 'packages', 'platform-web', 'src'))) {
  const content = readFileSync(file, 'utf8');
  for (const sink of FORBIDDEN_SECURITY_SINKS) {
    if (sink.test(content)) {
      failures.push(`platform-web: forbidden XSS/injection sink (${sink}) in ${file}`);
    }
  }
  if (file.endsWith('.tsx') && CHROMATIC_OKLCH.test(content)) {
    failures.push(`platform-web: hardcoded chromatic oklch() in ${file} (use core-tokens CSS variables)`);
  }
  if (/new\s+KinematicScheduler\s*\(/.test(content) && !file.endsWith('use-spring-value.ts')) {
    failures.push(`platform-web: private KinematicScheduler in ${file} (use getWebScheduler())`);
  }
}

// 2. Web registry & subpath exports check
const webPkg = JSON.parse(readFileSync(resolve(repoRoot, 'packages', 'platform-web', 'package.json'), 'utf8'));
for (const subpath of ['.', './surface', './button', './tabs', './dialog', './styles.css']) {
  if (!webPkg.exports?.[subpath]) {
    failures.push(`platform-web: missing subpath export "${subpath}"`);
  }
}
const registryPath = resolve(repoRoot, 'packages', 'platform-web', 'registry.json');
if (!existsSync(registryPath)) {
  failures.push('platform-web: missing shadcn-compatible registry.json');
} else {
  const reg = JSON.parse(readFileSync(registryPath, 'utf8'));
  if (!Array.isArray(reg.items) || reg.items.length < 4) {
    failures.push('platform-web: registry.json must expose at least 4 spatial components');
  }
}

// 3. Android distribution artifacts check
for (const relPath of [
  'packages/platform-android/build.gradle.kts',
  'packages/platform-android/bom/build.gradle.kts',
  'packages/platform-android/src/commonMain/kotlin/com/lexsank/sdk/designsystem/tokens/GeneratedTokens.kt',
  'packages/platform-android/src/commonMain/kotlin/com/lexsank/sdk/designsystem/bridge/LegacyXmlBridge.kt',
]) {
  if (!existsSync(resolve(repoRoot, relPath))) {
    failures.push(`Android deliverable missing: ${relPath}`);
  }
}

// 4. Public API surface lock (SemVer breaking-change guard)
const currentSurface = {};
for (const pkg of [...CORE_PACKAGES, 'platform-web']) {
  const dtsPath = resolve(repoRoot, 'packages', pkg, 'dist', 'index.d.ts');
  if (!existsSync(dtsPath)) {
    failures.push(`${pkg}: missing compiled dist/index.d.ts (run npm run build first)`);
    continue;
  }
  currentSurface[`@lexsank/${pkg}`] = extractExportedSymbols(readFileSync(dtsPath, 'utf8'));
}

const lockPath = resolve(repoRoot, 'docs', 'api-surface.lock.json');
if (updateLock || !existsSync(lockPath)) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const tmp = `${lockPath}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ version: '1.0.0', packages: currentSurface }, null, 2)}\n`, 'utf8');
  renameSync(tmp, lockPath);
  console.log('[release-check] Updated docs/api-surface.lock.json');
} else {
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  for (const [pkgName, lockedSymbols] of Object.entries(lock.packages ?? {})) {
    const actual = new Set(currentSurface[pkgName] ?? []);
    for (const sym of lockedSymbols) {
      if (!actual.has(sym)) {
        failures.push(`SemVer BREAKING: exported symbol "${sym}" was removed from ${pkgName}`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error('[release-check] FAILED:\n' + failures.map((f) => `  - ${f}`).join('\n'));
  process.exit(1);
}

console.log(
  `[release-check] PASS: 0 core-* platform leaks, Web registry + subpaths valid, Android BOM + bridge present, API surface locked (${Object.keys(currentSurface).length} packages).`
);
