// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTokenAST, loadResolverConfig } from './build-ast.js';
import { emitWebCss } from './emit-css.js';
import { emitAndroidKotlin } from './emit-kotlin.js';

function atomicWriteFile(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp`;
  writeFileSync(tmpPath, content, 'utf8');
  renameSync(tmpPath, targetPath);
}

function main(): void {
  const args = new Set(process.argv.slice(2));
  const validateOnly = args.has('--validate-only');

  const here = dirname(fileURLToPath(import.meta.url));
  const pkgRoot = resolve(here, '..', '..');
  const resolverPath = resolve(pkgRoot, 'tokens.resolver.json');

  const ast = buildTokenAST(resolverPath);

  if (validateOnly) {
    console.log(
      `[core-tokens] OK: ${ast.colors.length} colors, ${ast.surfaces.length} surfaces, ${ast.springs.length} springs validated.`
    );
    return;
  }

  const resolver = loadResolverConfig(resolverPath);
  const cssOut = resolve(pkgRoot, resolver.targets.webCss);
  const kotlinOut = resolve(pkgRoot, resolver.targets.androidKotlin);
  const astOut = resolve(pkgRoot, resolver.targets.astJson);

  atomicWriteFile(cssOut, emitWebCss(ast));
  atomicWriteFile(kotlinOut, emitAndroidKotlin(ast));
  atomicWriteFile(astOut, `${JSON.stringify(ast, null, 2)}\n`);

  console.log(
    `[core-tokens] Compiled: CSS (${ast.surfaces.length} surfaces, ${ast.colors.length} colors), Kotlin (SdkDesignTokens.kt), AST JSON.`
  );
}

main();
