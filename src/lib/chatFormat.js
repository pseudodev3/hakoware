import { messageParts } from './chatLinks.js';

// Linear-time, ReDoS-safe inline formatter for chat messages.
// Supports: **bold**, *bold*, _italic_, ~~strike~~, `code`, and > quoted lines.
// Explicit URLs are extracted first via messageParts so underscores/asterisks
// inside URLs never break links.

const isWordChar = (ch) => Boolean(ch && /[\p{L}\p{N}]/u.test(ch));

const findClosing = (text, start, marker) => {
  const len = marker.length;
  for (let i = start; i <= text.length - len; i += 1) {
    if (text.startsWith(marker, i)) {
      const inner = text.slice(start, i);
      if (!inner.length) return -1;
      // Closing marker cannot be immediately preceded by whitespace for emphasis markers.
      if (marker !== '`' && /\s/.test(inner[inner.length - 1])) continue;
      // For single-char * or _, require non-alphanumeric after closing marker so foo_bar_baz stays literal.
      if (len === 1 && marker !== '`' && isWordChar(text[i + 1])) continue;
      return i;
    }
  }
  return -1;
};

export const tokenizeInline = (input) => {
  const text = String(input || '');
  if (!text) return [];
  const tokens = [];
  let plain = '';
  let i = 0;

  const flushPlain = () => {
    if (plain) {
      tokens.push({ type: 'text', text: plain });
      plain = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : '';

    // Inline code: `code`
    if (ch === '`') {
      const end = findClosing(text, i + 1, '`');
      if (end !== -1) {
        flushPlain();
        tokens.push({ type: 'code', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Bold: **text**
    if (ch === '*' && text[i + 1] === '*' && text[i + 2] && !/\s/.test(text[i + 2])) {
      const end = findClosing(text, i + 2, '**');
      if (end !== -1) {
        flushPlain();
        tokens.push({ type: 'bold', text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (ch === '~' && text[i + 1] === '~' && text[i + 2] && !/\s/.test(text[i + 2])) {
      const end = findClosing(text, i + 2, '~~');
      if (end !== -1) {
        flushPlain();
        tokens.push({ type: 'strike', text: text.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // WhatsApp-style bold: *text* (bounded so 2 * 3 * 4 stays literal)
    if (ch === '*' && text[i + 1] !== '*' && !isWordChar(prev) && text[i + 1] && !/\s/.test(text[i + 1])) {
      const end = findClosing(text, i + 1, '*');
      if (end !== -1) {
        flushPlain();
        tokens.push({ type: 'bold', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Italic: _text_ (bounded so snake_case_name stays literal)
    if (ch === '_' && text[i + 1] !== '_' && !isWordChar(prev) && text[i + 1] && !/\s/.test(text[i + 1])) {
      const end = findClosing(text, i + 1, '_');
      if (end !== -1) {
        flushPlain();
        tokens.push({ type: 'italic', text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    plain += ch;
    i += 1;
  }

  flushPlain();
  return tokens;
};

const formatSegmentWithLinks = (segment) => {
  const parts = messageParts(segment);
  const out = [];
  for (const part of parts) {
    if (part.href) {
      out.push({ type: 'link', text: part.text, href: part.href });
    } else if (part.text) {
      out.push(...tokenizeInline(part.text));
    }
  }
  return out;
};

// Groups raw message text into paragraphs and > quote blocks while preserving line breaks.
export const parseChatMessageBlocks = (rawText) => {
  const value = String(rawText || '');
  if (!value) return [];
  const lines = value.split('\n');
  const blocks = [];

  for (const line of lines) {
    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      const quoteContent = quoteMatch[1];
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'quote') {
        prev.lines.push(formatSegmentWithLinks(quoteContent));
      } else {
        blocks.push({ type: 'quote', lines: [formatSegmentWithLinks(quoteContent)] });
      }
    } else {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'paragraph') {
        prev.lines.push(formatSegmentWithLinks(line));
      } else {
        blocks.push({ type: 'paragraph', lines: [formatSegmentWithLinks(line)] });
      }
    }
  }

  return blocks;
};

// Wraps the active textarea selection with formatting markers (e.g. Cmd+B -> **word**).
export const applyComposerFormatShortcut = (event, value, setValue) => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return false;
  const key = String(event.key || '').toLowerCase();
  let marker = '';
  if (key === 'b' && !event.shiftKey) marker = '**';
  else if (key === 'i' && !event.shiftKey) marker = '_';
  else if (key === 'x' && event.shiftKey) marker = '~~';
  else if (key === 'e' && !event.shiftKey) marker = '`';
  if (!marker) return false;

  const el = event.currentTarget;
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? value.length;
  if (start === end) return false;

  event.preventDefault();
  const selected = value.slice(start, end);
  const wrapped = `${marker}${selected}${marker}`;
  const next = `${value.slice(0, start)}${wrapped}${value.slice(end)}`;
  if (next.length > (el.maxLength > 0 ? el.maxLength : 1000)) return true;

  setValue(next);
  requestAnimationFrame(() => {
    try {
      el.setSelectionRange(start + marker.length, end + marker.length);
    } catch {
      /* Selection restore is best effort. */
    }
  });
  return true;
};
