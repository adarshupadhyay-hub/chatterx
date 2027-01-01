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
  assert.match(rules, /'theme', 'skin', 'photoURL', 'plus'\]\)/);
  assert.match(rules, /request\.resource\.data\.get\('plus', false\) == false/);
  assert.match(rules, /request\.resource\.data\.get\('plus', false\) == resource\.data\.get\('plus', false\)/);
});
test('the service worker offers the new app files', () => {
  assert.match(read('sw.js'), /chatterx-shell-7/);
});
test('Phase 2 Plus features: uploads, Moments, Capsules, themes, hidden name, pins and groups', () => {
  const app = read('app.js'), social = read('social.js'), capsule = read('capsule.js'), html = read('index.html'), css = read('taps.css'), rules = read('firestore.rules');
  assert.match(app, /const PLUS_UPLOAD_MAX = \{ image: 20 \* 1024 \* 1024, video: 50 \* 1024 \* 1024, audio: 20 \* 1024 \* 1024 \};/);
  assert.match(app, /const CAPSULE_FREE_LIMIT = 5;/);
  assert.match(app, /const GROUP_FREE_LIMIT = 100, GROUP_PLUS_LIMIT = 250;/);
  assert.match(app, /const PLUS_SKINS = \['ocean', 'sunset', 'forest', 'rose'\];/);
  assert.match(app, /function applySkin\(skin\)/);
  assert.match(app, /case 'skin-pick'/);
  assert.match(app, /function saveCloudPins\(\)/);
  assert.match(html, /data-action="skin-pick" data-id="ocean"/);
  assert.match(css, /:root\[data-skin="ocean"\]/);
  assert.match(social, /const maxText = state\.plus \? 1000 : 500;/);
  assert.match(social, /id="momentAnon"/);
  assert.match(social, /anonymous: anon/);
  assert.match(social, /hiddenAuthor = m\.anonymous === true/);
  assert.match(capsule, /CAPSULE_FREE_LIMIT/);
  assert.match(rules, /function isPlusUser\(\)/);
  assert.match(rules, /momentTextMax\(\)/);
  assert.match(rules, /d\.participants\.size\(\) <= \(isPlusUser\(\) \? 250 : 100\)/);
  assert.match(rules, /'anonymous'/);
  assert.match(rules, /d\.skin in \['', 'ocean', 'sunset', 'forest', 'rose'\]/);
});
