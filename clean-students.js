// Deletes ALL student accounts and ALL Student Records (and resets their ID counters),
// so registration can be tested from a clean slate.
// Keeps admin accounts and feedback submissions untouched.
// Usage (stop the server first):   node clean-students.js
require('dotenv').config();
const { db } = require('./database/db');

(async () => {
  const { c: accBefore } = await db.get('SELECT COUNT(*) AS c FROM students');
  const { c: recBefore } = await db.get('SELECT COUNT(*) AS c FROM student_records');

  // Accounts first: students.record_id points at student_records.
  await db.run('DELETE FROM students');
  await db.run('DELETE FROM student_records');
  await db.run('ALTER TABLE students AUTO_INCREMENT = 1');
  await db.run('ALTER TABLE student_records AUTO_INCREMENT = 1');

  const { c: admins } = await db.get('SELECT COUNT(*) AS c FROM admins');
  console.log(`Student accounts deleted: ${accBefore}`);
  console.log(`Student records deleted:  ${recBefore}`);
  console.log(`Admin accounts kept: ${admins}`);
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
