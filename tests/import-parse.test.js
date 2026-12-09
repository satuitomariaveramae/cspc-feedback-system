const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStudentFile } = require('../lib/import-parse');
const csv = (s) => Buffer.from(s, 'utf8');

test('TC-U15 parses a valid CSV and normalises the email to lowercase', async () => {
  const f = csv('Student ID,Full Name,CSPC Email\n2412860,Maria Satuito,MarSatuito@my.cspc.edu.ph\n');
  const { rows, errors } = await parseStudentFile(f, 'students.csv');
  assert.equal(errors.length, 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].student_id, '2412860');
  assert.equal(rows[0].cspc_email, 'marsatuito@my.cspc.edu.ph');
});
test('TC-U16 builds the full name from First / Middle / Last columns', async () => {
  const f = csv('ID Number,First Name,Middle Name,Last Name\n2400001,Juan,Reyes,Dela Cruz\n');
  const { rows } = await parseStudentFile(f, 'a.csv');
  assert.equal(rows[0].full_name, 'Juan Reyes Dela Cruz');
});
test('TC-U17 rejects a file with no Student ID column', async () => {
  const { rows, errors } = await parseStudentFile(csv('Name,Email\nJuan,x@my.cspc.edu.ph\n'), 'a.csv');
  assert.equal(rows.length, 0);
  assert.match(errors[0].msg, /Missing required columns/);
});
test('TC-U18 flags an invalid Student ID and a duplicate Student ID with line numbers', async () => {
  const f = csv('Student ID,Name\n24 00001!,Ana Cruz\n2400002,Ben Lim\n2400002,Ben Lim\n');
  const { rows, errors } = await parseStudentFile(f, 'a.csv');
  assert.equal(rows.length, 1);
  assert.equal(errors.length, 2);
  assert.equal(errors[0].line, 2);
  assert.match(errors[1].msg, /Duplicate Student ID/);
});
test('TC-U19 ignores an email that is not a @my.cspc.edu.ph address', async () => {
  const { rows } = await parseStudentFile(csv('Student ID,Name,Email\n2400003,Cy Tan,cy@gmail.com\n'), 'a.csv');
  assert.equal(rows[0].cspc_email, '');
});
test('TC-U20 defuses spreadsheet formulas in cells (CSV injection)', async () => {
  const { rows } = await parseStudentFile(csv('Student ID,Name\n2400004,=HYPERLINK("http://x")\n'), 'a.csv');
  assert.ok(rows[0].full_name.startsWith("'"));
});
test('TC-U21 skips blank rows and drops a title row above the header', async () => {
  const f = csv('CSPC Student List\nStudent ID,Name\n2400005,Di Go\n,\n');
  const { rows, errors } = await parseStudentFile(f, 'a.csv');
  assert.equal(errors.length, 0);
  assert.equal(rows.length, 1);
});
test('TC-U22 an empty file returns a clear error', async () => {
  const { errors } = await parseStudentFile(csv(''), 'a.csv');
  assert.match(errors[0].msg, /empty/i);
});
