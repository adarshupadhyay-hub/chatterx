const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

const source = fs.readFileSync(require.resolve('../social.js'), 'utf8').replace(/\r\n/g, '\n');
const orbitLayout = new Function(source.match(/function orbitLayout[\s\S]*?\n}\n/)[0] + 'return orbitLayout;')();

test('every friend gets a planet and planets do not overlap', () => {
  for (let n = 1; n <= 150; n++) {
    const { size, rings } = orbitLayout(n);
    assert.equal(rings.reduce((total, ring) => total + ring.count, 0), n, n + ' friends');
    rings.forEach((ring, i) => {
      if (ring.count > 1) assert.ok(2 * ring.r * Math.sin(Math.PI / ring.count) >= size, n + ' friends: ring overlaps');
      if (i) assert.ok(ring.r - rings[i - 1].r >= size, n + ' friends: rings too close');
      assert.ok(ring.r - size / 2 > 7.5 && ring.r + size / 2 <= 50, n + ' friends: off the stage or on the sun');
    });
  }
});
