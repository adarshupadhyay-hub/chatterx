const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('profile has a ChatterX Plus card and a badge next to the name', () => {
  const html = read('index.html');
  assert.match(html, /data-action="plus-open"/);
  assert.match(html, /id="plusBadge"/);
  assert.match(html, /id="plusCardText"/);
  assert.match(html, /₹49 a month/);
  assert.match(read('taps.css'), /\.plus-badge\s*\{/);
});
test('the app shows the price, asks the server for a payment page and reads the plan', () => {
  const app = read('app.js');
  assert.match(app, /const PLUS_PRICE = 49;/);
  assert.match(app, /fetch\('\/api\/billing'/);
  assert.match(app, /collection\('billing'\)\.doc\(currentUser\.uid\)/);
  assert.match(app, /case 'plus-buy'/);
  assert.match(app, /function plusMark\(\)/);
});
test('rules keep the plan and the public badge server-only', () => {
  const rules = read('firestore.rules');
  assert.match(rules, /match \/billing\/\{uid\} \{\s*allow read: if isMe\(uid\);\s*allow write: if false;/);
  assert.match(rules, /'theme', 'photoURL', 'plus'\]\)/);
  assert.match(rules, /request\.resource\.data\.get\('plus', false\) == false/);
  assert.match(rules, /request\.resource\.data\.get\('plus', false\) == resource\.data\.get\('plus', false\)/);
});
test('the service worker offers the new app files', () => {
  assert.match(read('sw.js'), /chatterx-shell-6/);
});
