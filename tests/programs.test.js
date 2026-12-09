const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/programs');

test('TC-U10 every college has a name, a code and at least one program', () => {
  assert.ok(P.COLLEGES.length > 0);
  for (const c of P.COLLEGES) {
    assert.ok(c.name && c.code, 'college needs name and code');
    assert.ok(c.programs.length > 0, c.name + ' has no programs');
  }
});
test('TC-U11 program names are unique across all colleges', () => {
  const names = P.COLLEGES.flatMap((c) => c.programs.map((p) => p.name));
  assert.equal(new Set(names).size, names.length);
});
test('TC-U12 isValidPair accepts a real pair and rejects a mismatched one', () => {
  const ccs = P.COLLEGES.find((c) => c.code === 'CCS');
  const other = P.COLLEGES.find((c) => c.code !== 'CCS');
  assert.equal(P.isValidPair(ccs.name, ccs.programs[0].name), true);
  assert.equal(P.isValidPair(ccs.name, other.programs[0].name), false);
  assert.equal(P.isValidPair('Not a college', 'Not a course'), false);
});
test('TC-U13 abbreviate returns the abbreviation, or empty for unknown courses', () => {
  const p = P.COLLEGES[0].programs[0];
  assert.equal(P.abbreviate(p.name), p.abbr);
  assert.equal(P.abbreviate('Made-up Course'), '');
});
test('TC-U14 forClient exposes labels with the college code', () => {
  const data = P.forClient();
  assert.deepEqual(data.yearLevels, P.YEAR_LEVELS);
  assert.match(data.colleges[0].label, /\(.+\)$/);
});
