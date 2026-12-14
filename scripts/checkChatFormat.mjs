import test from 'node:test';
import assert from 'node:assert/strict';
import { parseChatMessageBlocks, tokenizeInline } from '../src/lib/chatFormat.js';

test('formats bold, italic, strike, and inline code cleanly', () => {
  const tokens = tokenizeInline('Hello **world**, *friends*, _quietly_, ~~nope~~, and `npm run build`!');
  assert.deepEqual(tokens, [
    { type: 'text', text: 'Hello ' },
    { type: 'bold', text: 'world' },
    { type: 'text', text: ', ' },
    { type: 'bold', text: 'friends' },
    { type: 'text', text: ', ' },
    { type: 'italic', text: 'quietly' },
    { type: 'text', text: ', ' },
    { type: 'strike', text: 'nope' },
    { type: 'text', text: ', and ' },
    { type: 'code', text: 'npm run build' },
    { type: 'text', text: '!' }
  ]);
});

test('leaves snake_case, math expressions, and code contents literal', () => {
  assert.deepEqual(tokenizeInline('my_var_name = 2 * 3 * 4'), [
    { type: 'text', text: 'my_var_name = 2 * 3 * 4' }
  ]);
  assert.deepEqual(tokenizeInline('`**not bold** _not italic_`'), [
    { type: 'code', text: '**not bold** _not italic_' }
  ]);
});

test('keeps URLs with underscores or asterisks intact and groups > quote blocks', () => {
  const blocks = parseChatMessageBlocks(
    '> **important** reminder\n> second line\nCheck https://example.com/a_b_c*d and _tell me_!'
  );
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'quote');
  assert.equal(blocks[0].lines.length, 2);
  assert.deepEqual(blocks[0].lines[0], [
    { type: 'bold', text: 'important' },
    { type: 'text', text: ' reminder' }
  ]);

  assert.equal(blocks[1].type, 'paragraph');
  assert.deepEqual(blocks[1].lines[0], [
    { type: 'text', text: 'Check ' },
    { type: 'link', text: 'https://example.com/a_b_c*d', href: 'https://example.com/a_b_c*d' },
    { type: 'text', text: ' and ' },
    { type: 'italic', text: 'tell me' },
    { type: 'text', text: '!' }
  ]);
});
