const test = require('node:test');
const assert = require('node:assert/strict');
const { namesMatch, parseName } = require('../lib/names');

test('TC-U01 same name in "First Last" and "Last, First" order matches', () => {
  assert.equal(namesMatch('Juan Dela Cruz', 'Dela Cruz, Juan'), true);
});
test('TC-U02 case, accents and extra spaces are ignored', () => {
  assert.equal(namesMatch('  MARIA   peña ', 'maria pena'), true);
});
test('TC-U03 a missing middle name still matches', () => {
  assert.equal(namesMatch('Maria Vera Mae Satuito', 'Maria Satuito'), true); // middle name(s) may be missing
  assert.equal(namesMatch('Juan A. Santos', 'Juan Santos'), true);
});
test('TC-U04 middle initial matches full middle name', () => {
  assert.equal(namesMatch('Juan A. Santos', 'Juan Antonio Santos'), true);
});
test('TC-U05 different surname does not match', () => {
  assert.equal(namesMatch('Juan Santos', 'Juan Reyes'), false);
});
test('TC-U06 different given name does not match', () => {
  assert.equal(namesMatch('Juan Santos', 'Jose Santos'), false);
});
test('TC-U07 conflicting suffixes do not match', () => {
  assert.equal(namesMatch('Juan Santos Jr.', 'Juan Santos Sr.'), false);
});
test('TC-U08 empty or one-word names never match', () => {
  assert.equal(namesMatch('', ''), false);
  assert.equal(namesMatch('Juan', 'Juan'), false);
  assert.equal(namesMatch(null, undefined), false);
});
test('TC-U09 parseName splits "Last, First Middle"', () => {
  const p = parseName('Satuito, Maria Vera Mae');
  assert.deepEqual(p.last, ['satuito']);
  assert.deepEqual(p.given, ['maria', 'vera', 'mae']);
});

// Known limitation (logged as DEF-01 in the defect log): without a comma the code treats the LAST word as the
// surname, so a compound surname ("Dela Cruz") with a middle initial on only one side is not recognised.
// It matches when BOTH names are written in the "Last, First" style.
test('TC-U23 compound surname + middle initial: mismatch across styles (known), match when both are "Last, First"', () => {
  assert.equal(namesMatch('Juan A. Dela Cruz', 'Juan Dela Cruz'), false);
  assert.equal(namesMatch('Dela Cruz, Juan A.', 'Juan Dela Cruz'), false);
  assert.equal(namesMatch('Dela Cruz, Juan A.', 'Dela Cruz, Juan'), true);
});
