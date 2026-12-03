import assert from 'node:assert/strict';
import test from 'node:test';
import { shortBubbles } from '../src/chat/short-bubbles';

test('shortBubbles splits 1-4 concise plain paragraphs into IM bubbles', () => {
  assert.deepEqual(shortBubbles('收到了\n\n这就帮你看下浏览器'), [
    '收到了',
    '这就帮你看下浏览器',
  ]);
  assert.deepEqual(shortBubbles('一条回复'), ['一条回复']);
});

test('shortBubbles returns null for code, links, lists, or long prose', () => {
  assert.equal(shortBubbles('```ts\nconst x = 1;\n```'), null);
  assert.equal(shortBubbles('- item 1\n- item 2'), null);
  assert.equal(shortBubbles('See https://example.com'), null);
  assert.equal(shortBubbles('1\n\n2\n\n3\n\n4\n\n5'), null);
  assert.equal(shortBubbles('**加粗**文本'), null);
});
