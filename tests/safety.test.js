const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(require.resolve('../' + file), 'utf8').replace(/\r\n/g, '\n');

test('only safe media links are shown', () => {
  const source = read('app.js').match(/function renderMedia[\s\S]*?\n}\n/)[0];
  const renderMedia = new Function('esc', 'cdn', source + 'return renderMedia;')(x => x, x => x);
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'http://x.test/a.png', 'data:text/html,hi', 'data:image/png;base64,AA', 'blob:https://x.test/1']) assert.equal(renderMedia(bad), '', bad);
  for (const good of ['https://x.test/a.png', 'https://res.cloudinary.com/demo/image/upload/a.jpg']) assert.ok(renderMedia(good).includes(good), good);
});

test('error reports carry no screen recording, personal data or clicked names', () => {
  let options; const captured = [], printed = [];
  const context = { window: {}, console: { error: (...a) => printed.push(a) }, Sentry: { init: o => { options = o; }, captureException: e => captured.push(e) } };
  context.window.Sentry = context.Sentry;
  vm.runInNewContext(read('sentry-config.js') + '\nwindow.sentryOnLoad(); this.boom = new Error("boom"); console.error("Sending failed:", this.boom); console.error("just text");', context);
  assert.equal(options.sendDefaultPii, false);
  assert.deepEqual([options.tracesSampleRate, options.replaysSessionSampleRate, options.replaysOnErrorSampleRate], [0, 0, 0]);
  assert.equal(options.beforeBreadcrumb({ category: 'ui.click' }), null);
  assert.equal(options.beforeBreadcrumb({ category: 'console' }), null);
  assert.ok(options.beforeBreadcrumb({ category: 'navigation' }));
  const event = options.beforeSend({ message: 'fail for riya@example.com Bearer abc.def', request: { url: 'x' }, user: { email: 'riya@example.com' }, extra: { text: 'private' }, breadcrumbs: [{ category: 'ui.click', message: 'clicked' }] });
  assert.equal(event.request, undefined);
  assert.equal(event.user, undefined);
  assert.equal(event.extra, undefined);
  assert.ok(!event.message.includes('riya@example.com'));
  assert.ok(event.message.includes('[email]'));
  assert.ok(!event.message.includes('abc.def'));
  assert.deepEqual(captured, [context.boom]);
  assert.equal(printed.length, 2, 'errors are still printed');
});
