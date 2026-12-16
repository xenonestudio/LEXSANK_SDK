// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RovingTabindexEngine } from '../index.js';
import type { FocusableItemDescriptor } from '../index.js';

describe('@lexsank/core-a11y — RovingTabindexEngine', () => {
  const tenItems: ReadonlyArray<FocusableItemDescriptor> = [
    { id: 'item-0', disabled: false, textValue: 'Argentina' },
    { id: 'item-1', disabled: false, textValue: 'Brasil' },
    { id: 'item-2', disabled: true, textValue: 'Canada' },
    { id: 'item-3', disabled: false, textValue: 'Chile' },
    { id: 'item-4', disabled: false, textValue: 'Colombia' },
    { id: 'item-5', disabled: true, textValue: 'Cameroon' },
    { id: 'item-6', disabled: false, textValue: 'Cambodia' },
    { id: 'item-7', disabled: false, textValue: 'Denmark' },
    { id: 'item-8', disabled: false, textValue: 'Ecuador' },
    { id: 'item-9', disabled: false, textValue: 'Finland' },
  ];

  it('skips disabled indices 2 and 5 on ArrowDown (1 -> 3 and 4 -> 6) and loops cleanly', () => {
    const engine = new RovingTabindexEngine({
      orientation: 'vertical',
      activationMode: 'manual',
      loop: true,
      enableTypeahead: true,
    });

    const r1 = engine.handleKeyDown('ArrowDown', tenItems, 'item-1');
    assert.equal(r1.handled, true);
    assert.equal(r1.nextFocusedId, 'item-3');
    assert.equal(r1.shouldActivate, false);

    const r2 = engine.handleKeyDown('ArrowDown', tenItems, 'item-4');
    assert.equal(r2.nextFocusedId, 'item-6');

    // Wrap from last enabled item back to first
    const rWrap = engine.handleKeyDown('ArrowDown', tenItems, 'item-9');
    assert.equal(rWrap.nextFocusedId, 'item-0');

    // Enter confirms selection in manual mode
    const rEnter = engine.handleKeyDown('Enter', tenItems, 'item-6');
    assert.equal(rEnter.shouldActivate, true);
    assert.equal(rEnter.nextFocusedId, 'item-6');
  });

  it('matches multi-character typeahead "ca" within 650ms while ignoring disabled items', () => {
    const engine = new RovingTabindexEngine({
      orientation: 'vertical',
      activationMode: 'manual',
      loop: true,
      enableTypeahead: true,
    });

    const t1 = engine.handleKeyDown('c', tenItems, 'item-0', false, 1000);
    assert.equal(t1.handled, true);
    assert.equal(t1.nextFocusedId, 'item-3'); // Chile (Canada at index 2 is disabled)

    const t2 = engine.handleKeyDown('a', tenItems, t1.nextFocusedId, false, 1200);
    assert.equal(t2.handled, true);
    assert.equal(t2.nextFocusedId, 'item-6'); // Cambodia (Canada & Cameroon are disabled)
  });

  it('supports horizontal RTL inversion and automatic activation mode', () => {
    const engine = new RovingTabindexEngine({
      orientation: 'horizontal',
      activationMode: 'automatic',
      loop: false,
      enableTypeahead: false,
    });

    const rtlNext = engine.handleKeyDown('ArrowLeft', tenItems, 'item-0', true);
    assert.equal(rtlNext.nextFocusedId, 'item-1');
    assert.equal(rtlNext.shouldActivate, true);

    const endKey = engine.handleKeyDown('End', tenItems, 'item-0', true);
    assert.equal(endKey.nextFocusedId, 'item-9');
  });
});
