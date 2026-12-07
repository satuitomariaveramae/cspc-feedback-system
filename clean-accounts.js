// Deletes ALL student accounts and any pending OTP registrations, and resets the ID counter.
// Keeps admin accounts, feedback submissions and the Student Database records untouched.
// Usage (stop the server first):   node clean-accounts.js
require('dotenv').config();
const { db } = require('./database/db');

(async () => {
  const { c: accBefore } = await db.get('SELECT COUNT(*) AS c FROM students');
  let pendBefore = 0;
  try { pendBefore = (await db.get('SELECT COUNT(*) AS c FROM student_signup_otps')).c; } catch (e) { /* table not created yet */ }

  try { await db.run('DELETE FROM student_signup_otps'); } catch (e) { /* table not created yet */ }
  await db.run('DELETE FROM students');
  await db.run('ALTER TABLE students AUTO_INCREMENT = 1');

  const { c: admins } = await db.get('SELECT COUNT(*) AS c FROM admins');
  console.log(`Student accounts deleted: ${accBefore}`);
  console.log(`Pending OTP registrations deleted: ${pendBefore}`);
  console.log(`Admin accounts kept: ${admins}`);
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
