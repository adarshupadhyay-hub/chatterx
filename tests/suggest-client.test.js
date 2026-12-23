const test = require('node:test');
const assert = require('node:assert');
const { recentTexts } = require('../suggest.js');

test('keeps only real text, marks whose it is, last 10', () => {
  const skip = ['mystery', 'poll', 'todo', 'pulse'].map(messageKind => ({ senderId: 'b', text: 'secret', messageKind }));
  assert.deepEqual(recentTexts([...skip, { senderId: 'b', text: '  ' }], 'a'), []);
  const many = Array.from({ length: 12 }, (_, i) => ({ senderId: i % 2 ? 'a' : 'b', text: 'm' + i }));
  const out = recentTexts(many, 'a');
  assert.equal(out.length, 10);
  assert.deepEqual(out[0], { mine: false, text: 'm2' });
  assert.deepEqual(out[9], { mine: true, text: 'm11' });
});
