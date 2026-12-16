// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTokenAST } from '@lexsank/core-tokens';
import { SPRING_PRESETS } from '@lexsank/core-kinematics';

describe('Single Source of Truth — core-tokens vs core-kinematics spring parity', () => {
  it('keeps SPRING_PRESETS identical to physics.tokens.json for every tokenized profile', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const resolverPath = resolve(here, '..', '..', '..', 'packages', 'core-tokens', 'tokens.resolver.json');
    const ast = buildTokenAST(resolverPath);

    assert.ok(ast.springs.length >= 4, 'Expected at least 4 tokenized spring profiles');

    for (const token of ast.springs) {
      const preset = SPRING_PRESETS[token.name as keyof typeof SPRING_PRESETS];
      assert.ok(preset, `core-kinematics is missing preset "${token.name}"`);
      assert.equal(preset.stiffness, token.stiffness, `${token.name}.stiffness drifted`);
      assert.equal(preset.damping, token.damping, `${token.name}.damping drifted`);
      assert.equal(preset.mass, token.mass, `${token.name}.mass drifted`);
    }
  });
});
