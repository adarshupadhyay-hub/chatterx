const test = require('node:test');
const assert = require('node:assert');

// Once the Firebase key only accepts our website, the server must say which site it is.
for (const name of ['chatbot', 'suggest', 'turn']) {
  test(`${name}: the sign-in check names our website`, async () => {
    const real = global.fetch;
    let headers;
    global.fetch = async (url, options) => { if (url.includes('identitytoolkit')) headers = options.headers; return { ok: false, json: async () => ({}) }; };
    const response = { setHeader() {}, status() { return { json() {}, end() {} }; } };
    await require(`../api/${name}.js`)({ method: 'POST', headers: { authorization: 'Bearer t' }, body: {} }, response);
    global.fetch = real;
    assert.equal(headers.Referer, 'https://chatterx-nine.vercel.app/');
  });
}
