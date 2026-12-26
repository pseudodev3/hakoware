import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL } from 'node:url';

const SRC_ROOT = new URL('../src', import.meta.url).pathname;

async function walkFiles(dir, extFilter) {
  const entries = await readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...await walkFiles(full, extFilter));
    } else if (!extFilter || extFilter(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const cssFiles = await walkFiles(SRC_ROOT, (name) => name.endsWith('.css'));
const codeFiles = await walkFiles(SRC_ROOT, (name) => /\.(css|js|jsx|mjs)$/.test(name));

test('Zero CSS gradients across all stylesheets in src/', async () => {
  const hits = [];
  for (const file of cssFiles) {
    const text = await readFile(file, 'utf8');
    if (/(?:linear|radial|conic)-gradient\(/i.test(text)) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

test('Zero em dashes across all source files in src/', async () => {
  const hits = [];
  for (const file of codeFiles) {
    const text = await readFile(file, 'utf8');
    if (text.includes('\u2014')) hits.push(file);
  }
  assert.deepEqual(hits, []);
});

test('Zero stale Fraunces font-variation-settings and zero transition: all across src/', async () => {
  const staleVar = [];
  const transitionAll = [];
  for (const file of cssFiles) {
    const text = await readFile(file, 'utf8');
    if (/font-variation-settings\s*:/i.test(text)) staleVar.push(file);
    if (/transition\s*:\s*all\b/i.test(text)) transitionAll.push(file);
  }
  assert.deepEqual(staleVar, []);
  assert.deepEqual(transitionAll, []);
});

test('Core design tokens, monospace stack, and z-index scale are defined in src/index.css', async () => {
  const indexCss = await readFile(join(SRC_ROOT, 'index.css'), 'utf8');
  const requiredTokens = [
    '--bg-dark:',
    '--surface-1:',
    '--surface-2:',
    '--surface-3:',
    '--accent-border:',
    '--aura-red-ink:',
    '--aura-green-ink:',
    '--aura-gold-ink:',
    '--font-mono: ui-monospace',
    '--radius-sm:',
    '--radius-md:',
    '--radius-lg:',
    '--radius-xl:',
    '--z-sticky:',
    '--z-drawer:',
    '--z-dock:',
    '--z-panel:',
    '--z-modal:',
    '--z-toast:',
    '--ease-out: cubic-bezier(.16, 1, .3, 1)'
  ];
  for (const token of requiredTokens) {
    assert.ok(indexCss.includes(token), `Missing token in src/index.css: ${token}`);
  }
});

test('Navigation enforces restrained single-accent hierarchy (no per-tab rainbow overrides)', async () => {
  const layoutCss = await readFile(join(SRC_ROOT, 'shared/components/Layout.css'), 'utf8');
  assert.equal(/\[data-nav='settings'\]/.test(layoutCss), false);
  assert.equal(/\[data-nav='you'\]/.test(layoutCss), false);
  assert.equal(/\[data-nav='contracts'\]/.test(layoutCss), false);
});
