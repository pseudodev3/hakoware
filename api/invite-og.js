/* global process, fetch, AbortController, setTimeout, clearTimeout */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;
const DEFAULT_API_BASE = 'https://api.hakoware.xyz';
const SITE_ORIGIN = 'https://hakoware.xyz';

const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const sanitizeDisplayName = (raw) => {
  const clean = String(raw || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return clean || null;
};

export const renderInviteOgHtml = (baseHtml, preview = null) => {
  const name = sanitizeDisplayName(preview?.displayName);
  const titleText = name
    ? `${name} saved a seat for you · Hakoware`
    : 'A friend saved a seat for you · Hakoware';
  const descText = name
    ? `Open your sealed note from ${name} at their private Hakoware table.`
    : 'Open your sealed note and pull up a chair at a private Hakoware table.';

  const safeTitle = escapeHtml(titleText);
  const safeDesc = escapeHtml(descText);

  return String(baseHtml || '')
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/(<meta\s+name="robots"\s+content=")[^"]*(")/i, '$1noindex, nofollow$2')
    .replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
    .replace(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
    .replace(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`)
    .replace(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${safeTitle}$2`)
    .replace(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${safeDesc}$2`);
};

let cachedIndexHtml = null;
const loadBaseIndexHtml = async () => {
  if (cachedIndexHtml) return cachedIndexHtml;
  const candidates = [
    path.join(process.cwd(), 'dist', 'index.html'),
    path.join(process.cwd(), 'index.html')
  ];
  for (const filePath of candidates) {
    try {
      const content = await readFile(filePath, 'utf8');
      if (content && content.includes('<div id="root">')) {
        cachedIndexHtml = content;
        return cachedIndexHtml;
      }
    } catch {
      // Try next location.
    }
  }
  const fallbackRes = await fetch(`${SITE_ORIGIN}/index.html`);
  if (!fallbackRes.ok) throw new Error('Base HTML unavailable');
  cachedIndexHtml = await fallbackRes.text();
  return cachedIndexHtml;
};

const fetchInvitePreview = async (token) => {
  const apiBase = String(process.env.API_URL || process.env.VITE_API_URL || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${apiBase}/api/users/invite-preview/${encodeURIComponent(token)}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    // Only use displayName; never expose sealed note text in public OG metadata.
    return data?.displayName ? { displayName: data.displayName } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export default async function handler(req, res) {
  const token = String(req.query?.invite || '').trim();
  const validToken = INVITE_TOKEN_RE.test(token) ? token : '';

  try {
    const [baseHtml, preview] = await Promise.all([
      loadBaseIndexHtml(),
      validToken ? fetchInvitePreview(validToken) : Promise.resolve(null)
    ]);

    const html = renderInviteOgHtml(baseHtml, preview);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
    return res.status(200).send(html);
  } catch {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.redirect(302, '/');
  }
}
