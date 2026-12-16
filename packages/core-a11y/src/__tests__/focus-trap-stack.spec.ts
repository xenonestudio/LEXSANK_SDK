// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FocusTrapStack } from '../index.js';

describe('@lexsank/core-a11y — FocusTrapStack LIFO', () => {
  it('isolates nested traps (Trap A + Trap B) and restores focus deterministically on pop', () => {
    FocusTrapStack.resetForTesting();
    let focused: unknown = 'page-button';
    const focusNode = (node: unknown): void => {
      focused = node;
    };

    const nodesA = ['a-1', 'a-2'];
    const nodesB = ['b-1', 'b-2'];
    let escapedA = false;
    let escapedB = false;

    const releaseA = FocusTrapStack.push({
      trapId: 'trap-a',
      getFocusableNodes: () => nodesA,
      focusNode,
      returnFocusTo: 'page-button',
      onEscapeKeyDown: () => {
        escapedA = true;
      },
    });
    assert.equal(focused, 'a-1');
    assert.equal(FocusTrapStack.isTopMost('trap-a'), true);

    // Push nested Trap B triggered from 'a-2'
    const releaseB = FocusTrapStack.push({
      trapId: 'trap-b',
      getFocusableNodes: () => nodesB,
      focusNode,
      returnFocusTo: 'a-2',
      onEscapeKeyDown: () => {
        escapedB = true;
      },
    });
    assert.equal(focused, 'b-1');
    assert.equal(FocusTrapStack.isTopMost('trap-b'), true);
    assert.equal(FocusTrapStack.isTopMost('trap-a'), false);

    // Trap A must be inactive while Trap B is topmost
    assert.equal(FocusTrapStack.handleTabNavigation('trap-a', 'a-2', false), false);
    assert.equal(FocusTrapStack.handleEscapeKey('trap-a'), false);
    assert.equal(escapedA, false);

    // Trap B cycles Shift+Tab from first -> last and Tab from last -> first
    assert.equal(FocusTrapStack.handleTabNavigation('trap-b', 'b-1', true), true);
    assert.equal(focused, 'b-2');
    assert.equal(FocusTrapStack.handleTabNavigation('trap-b', 'b-2', false), true);
    assert.equal(focused, 'b-1');

    // Escape triggers Trap B callback only
    assert.equal(FocusTrapStack.handleEscapeKey('trap-b'), true);
    assert.equal(escapedB, true);
    assert.equal(escapedA, false);

    // Removing Trap B restores focus to 'a-2' and returns topmost control to Trap A
    releaseB();
    assert.equal(focused, 'a-2');
    assert.equal(FocusTrapStack.isTopMost('trap-a'), true);
    assert.equal(FocusTrapStack.handleTabNavigation('trap-a', 'a-2', false), true);
    assert.equal(focused, 'a-1');

    // Removing Trap A restores focus to original page trigger
    releaseA();
    assert.equal(focused, 'page-button');
    assert.equal(FocusTrapStack.depth, 0);
  });
});
