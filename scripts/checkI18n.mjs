import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ZH_STRINGS } from '../src/i18n/zh.js';

const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('ZH_STRINGS has valid, non-empty Simplified Chinese entries with zero em dashes', () => {
  const entries = Object.entries(ZH_STRINGS);
  assert.ok(entries.length >= 250, `Expected comprehensive Chinese dictionary, got ${entries.length}`);
  for (const [key, value] of entries) {
    assert.equal(typeof value, 'string', `Value for "${key}" must be a string`);
    assert.ok(value.trim().length > 0, `Value for "${key}" must not be empty`);
    assert.equal(value.includes('—'), false, `Value for "${key}" must not contain em dashes`);
  }
});

test('ZH_STRINGS preserves all interpolation placeholders accurately', () => {
  for (const [key, value] of Object.entries(ZH_STRINGS)) {
    const keyVars = placeholders(key);
    const valueVars = placeholders(value);
    assert.deepEqual(
      valueVars,
      keyVars,
      `Placeholder mismatch for "${key}": expected [${keyVars.join(', ')}], got [${valueVars.join(', ')}]`
    );
  }
});
