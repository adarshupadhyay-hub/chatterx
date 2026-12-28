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
