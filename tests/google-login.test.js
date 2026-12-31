const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8').replace(/\r\n/g, '\n');

test('the sign-in card shows a Google button with the Google logo', () => {
  const html = read('index.html');
  assert.match(html, /id="authGoogle"/);
  assert.match(html, /Log in with/);
  assert.match(html, /class="google-logo"/);
});

test('the Google button starts the Google sign-in', () => {
  const app = read('app.js');
  assert.match(app, /GoogleAuthProvider/);
  assert.match(app, /signInWithPopup/);
  assert.match(app, /signInWithRedirect/);
  assert.match(app, /#authGoogle/);
});

test('the security policy allows the Google sign-in window', () => {
  const policy = JSON.parse(read('vercel.json')).headers[0].headers.find(h => h.key === 'Content-Security-Policy').value;
  assert.match(policy, /frame-src[^;]*https:\/\/accounts\.google\.com/);
  assert.match(policy, /connect-src[^;]*https:\/\/\*\.googleapis\.com/);
});
