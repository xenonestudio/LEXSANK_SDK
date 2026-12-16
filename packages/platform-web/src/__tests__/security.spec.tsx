// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { redactSensitivePayload } from '@lexsank/core-bus';
import { SdkInvariantError, sanitizeSpringParameters } from '@lexsank/core-kinematics';
import { SpatialButton, applySafeOklchToken, isValidOklchCssValue } from '../index.js';
import { createDomHarness } from './dom-setup.js';

describe('@lexsank/sdk — End-to-End API & Security Hardening', () => {
  it('blocks CSS injection in applySafeOklchToken and accepts strictly valid OKLCH values', () => {
    const harness = createDomHarness();
    try {
      const el = document.createElement('div');
      assert.equal(isValidOklchCssValue('oklch(0.62 0.19 260 / 0.85)'), true);
      assert.equal(isValidOklchCssValue('oklch(0.62 0.19 260); background: url(https://evil.test)'), false);

      assert.equal(applySafeOklchToken(el, '--sdk-accent', 'oklch(0.62 0.19 260)'), true);
      assert.equal(el.style.getPropertyValue('--sdk-accent'), 'oklch(0.62 0.19 260)');

      assert.equal(applySafeOklchToken(el, '--evil-var', 'oklch(0.62 0.19 260)'), false);
      assert.equal(applySafeOklchToken(el, '--sdk-accent', 'red; } body { display: none'), false);
    } finally {
      harness.cleanup();
    }
  });

  it('redacts sensitive event types and payload fields in ReactiveBus privacy filter', () => {
    assert.equal(redactSensitivePayload('AUTH_PASSWORD_CHANGED', { password: '123' }), '[REDACTED_SENSITIVE_EVENT]');
    const cleaned = redactSensitivePayload('USER_UPDATED', {
      username: 'lex',
      apiToken: 'secret-xyz',
      nested: { otpCode: '999999', role: 'admin' },
    }) as Record<string, unknown>;

    assert.equal(cleaned.username, 'lex');
    assert.equal(cleaned.apiToken, '[REDACTED]');
    assert.equal((cleaned.nested as Record<string, unknown>).otpCode, '[REDACTED]');
    assert.equal((cleaned.nested as Record<string, unknown>).role, 'admin');
  });

  it('fails fast with SdkInvariantError in devMode and safely clamps invalid spring params in prod', () => {
    assert.throws(
      () => sanitizeSpringParameters({ stiffness: -10, damping: 20, mass: 1 }, true),
      (err: unknown) => err instanceof SdkInvariantError && err.code === 'SDK_KIN_001'
    );

    const clamped = sanitizeSpringParameters({ stiffness: -50, damping: Number.NaN, mass: 0 }, false);
    assert.equal(clamped.stiffness, 0);
    assert.equal(clamped.damping, 35);
    assert.equal(clamped.mass, 0.01);
  });

  it('blocks untrusted synthetic clicks on SpatialButton when requireTrustedEvent is true', async () => {
    const harness = createDomHarness();
    const root = createRoot(harness.container);
    let dangerClicks = 0;

    try {
      await act(async () => {
        root.render(
          <SpatialButton
            variant="danger"
            requireTrustedEvent
            onClick={() => {
              dangerClicks += 1;
            }}
          >
            Revoke Keys
          </SpatialButton>
        );
      });

      const btn = harness.container.querySelector('button') as HTMLButtonElement;
      await act(async () => {
        btn.click(); // synthetic event -> isTrusted === false
      });

      assert.equal(dangerClicks, 0);
    } finally {
      await act(async () => {
        root.unmount();
      });
      harness.cleanup();
    }
  });
});
