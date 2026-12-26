const test = require('node:test');
const assert = require('node:assert');
const S = require('../sounds.js');
const X = require('../extras.js');

test('every known button has its own sound', () => {
  const recipes = S.KNOWN.map(key => JSON.stringify(S.recipeFor(key)));
  assert.equal(new Set(recipes).size, S.KNOWN.length);
  assert.deepEqual(S.recipeFor('something-new'), S.recipeFor('something-new'));
});

test('sounds are soft, short and in one scale', () => {
  for (const key of [...S.KNOWN, 'a', 'b', 'c']) for (const note of S.recipeFor(key)) {
    assert.ok(S.SCALE.includes(note.freq), key);
    assert.ok(note.gain <= .08 && note.at + note.length <= .6, key);
  }
});

test('the button key tells buttons apart', () => {
  const el = (data = {}, extra = {}) => ({ dataset: data, id: '', classList: [], getAttribute: () => null, textContent: '', ...extra });
  assert.equal(S.keyFor(el({ action: 'call' })), 'call');
  assert.equal(S.keyFor(el({ view: 'orbit' })), 'view-orbit');
  assert.equal(S.keyFor(el({ callAction: 'mute' })), 'call-mute');
  assert.notEqual(S.keyFor(el({ action: 'emoji-insert', emoji: '😀' })), S.keyFor(el({ action: 'emoji-insert', emoji: '🔥' })));
});

const msg = (senderId, day) => ({ senderId, createdAt: new Date(`${day}T12:00:00`) });

test('a streak counts days where both sides wrote', () => {
  const days = X.chatDays([msg('me', '2026-12-23'), msg('you', '2026-12-23'), msg('me', '2026-12-24'), msg('you', '2026-12-24'), msg('me', '2026-12-25')], 'me');
  assert.deepEqual(days, ['2026-12-23', '2026-12-24']);
  assert.equal(X.streakOf(days, new Date('2026-12-25T09:00:00')), 2, 'still alive until today ends');
  assert.equal(X.streakOf(days, new Date('2026-12-26T09:00:00')), 0, 'broken after a missed day');
  assert.equal(X.streakOf(['2026-12-20', '2026-12-24', '2026-12-25'], new Date('2026-12-25T20:00:00')), 2);
});

test('special words start an emoji burst', () => {
  assert.equal(X.effectFor('Happy Birthday Riya!'), '🎂');
  assert.equal(X.effectFor('love it ❤️'), '❤️');
  assert.equal(X.effectFor('🎉'), '🎉');
  assert.equal(X.effectFor('see you at 5'), null);
});

test('a swipe replies only when it is clearly sideways', () => {
  assert.equal(X.isReplySwipe(80, 10), true);
  assert.equal(X.isReplySwipe(30, 0), false);
  assert.equal(X.isReplySwipe(80, 70), false);
  assert.equal(X.isReplySwipe(-90, 0), false);
});

test('chat search matches text, polls and lists', () => {
  const messages = [{ id: '1', text: 'Lunch today?' }, { id: '2', pollQuestion: 'Lunch spot' }, { id: '3', todoTitle: 'Bags', items: { a: { text: 'lunch box' } } }, { id: '4', text: 'bye' }, { id: '5', messageKind: 'mystery', text: 'lunch surprise' }];
  assert.deepEqual(X.matchMessages(messages, 'lunch'), ['1', '2', '3']);
  assert.deepEqual(X.matchMessages(messages, '  '), []);
});

test('streak history keeps moving after it is full', () => {
  const old = Array.from({ length: 400 }, (_, i) => new Date(2025, 0, 1 + i, 12).toLocaleDateString('en-CA'));
  const merged = X.mergeDays(old, ['2026-12-25']);
  assert.equal(merged.length, 400);
  assert.ok(merged.includes('2026-12-25'));
  assert.equal(X.mergeDays(merged, ['2026-12-25']), null, 'nothing new to save');
});
