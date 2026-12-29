const test = require('node:test');
const assert = require('node:assert');
const { releaseAction, blob } = require('../bow.js');
// offset is measured from where the knob rests, positive = towards the other side
test('a tap switches', () => assert.equal(releaseAction(0, 52, false), 'slide'));
test('pulling back and letting go shoots it across', () => assert.equal(releaseAction(-30, 52, true), 'fling'));
test('sliding past halfway switches', () => assert.equal(releaseAction(30, 52, true), 'slide'));
test('a small pull or slide springs back', () => {
  assert.equal(releaseAction(-8, 52, true), 'stay');
  assert.equal(releaseAction(20, 52, true), 'stay');
});
test('ink frames keep one shape so the browser can blend them', () => {
  const shape = d => d.replace(/-?[\d.]+/g, '#');
  assert.equal(shape(blob(10, 10, 0, 0)), shape(blob(10, 10, 900, 3)));
});
