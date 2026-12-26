import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { URL } from 'node:url';
import { renderInviteOgHtml } from '../api/invite-og.js';

test('Auth restore only treats HTTP 401 as invalid session (keeps token on 502/503/network/timeout)', async () => {
  const apiSource = await readFile(new URL('../src/lib/api.js', import.meta.url), 'utf8');
  assert.ok(apiSource.includes('export const isAuthInvalidError = (error) => Number(error?.status) === 401;'));
  assert.ok(apiSource.includes('new AbortController()'), 'safeFetch uses AbortController for request timeouts');
  assert.ok(apiSource.includes("error?.name === 'AbortError'"), 'AbortError maps to friendly NETWORK_ERROR');

  const authSource = await readFile(new URL('../src/contexts/AuthContext.jsx', import.meta.url), 'utf8');
  assert.ok(authSource.includes('if (isAuthInvalidError(error))'), 'AuthContext checks 401 before clearing token');
  assert.ok(authSource.includes('setRestoreError('), 'AuthContext preserves token and surfaces retryable restoreError');
});

test('Invite OG handler personalizes metadata safely, sets noindex, and never leaks sealed note text', async () => {
  const baseHtml = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');

  const personalized = renderInviteOgHtml(baseHtml, {
    displayName: 'Maya <script>"&',
    note: 'TOP_SECRET_SEALED_NOTE_DO_NOT_LEAK'
  });

  assert.ok(personalized.includes('<title>Maya &lt;script&gt;&quot;&amp; saved a seat for you · Hakoware</title>'));
  assert.ok(personalized.includes('property="og:title" content="Maya &lt;script&gt;&quot;&amp; saved a seat for you · Hakoware"'));
  assert.ok(personalized.includes('name="twitter:title" content="Maya &lt;script&gt;&quot;&amp; saved a seat for you · Hakoware"'));
  assert.ok(personalized.includes('name="robots" content="noindex, nofollow"'));
  assert.equal(personalized.includes('TOP_SECRET_SEALED_NOTE_DO_NOT_LEAK'), false, 'sealed note text never appears in OG metadata');
  assert.equal(personalized.includes('<script>"&'), false, 'displayName is HTML-escaped');

  const fallback = renderInviteOgHtml(baseHtml, null);
  assert.ok(fallback.includes('<title>A friend saved a seat for you · Hakoware</title>'));
  assert.ok(fallback.includes('name="robots" content="noindex, nofollow"'));
});
