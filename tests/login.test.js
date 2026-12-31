const test = require('node:test');
const assert = require('node:assert');
const { stepsFor, stepProblem } = require('../login.js');

test('joining asks for a name first', () => {
  assert.deepEqual(stepsFor(false), ['email', 'password']);
  assert.deepEqual(stepsFor(true), ['name', 'email', 'password']);
});
test('a step is only left when its field is usable', () => {
  assert.ok(stepProblem('name', '  '));
  assert.ok(stepProblem('email', 'riya@'));
  assert.equal(stepProblem('email', ' riya@example.com '), '');
});
test('new accounts need a strong password, old accounts still sign in', () => {
  assert.ok(stepProblem('password', 'short1', true));
  assert.ok(stepProblem('password', 'onlyletters', true));
  assert.equal(stepProblem('password', 'goodpass1', true), '');
  assert.equal(stepProblem('password', 'old6ch', false), '');
});
