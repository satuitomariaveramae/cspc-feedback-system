const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const isProd = process.env.NODE_ENV === 'production';

// ---------- Connection settings (all from environment variables) ----------
function sslOption() {
  // TLS is ON by default in production. Set DB_SSL=false only for local MySQL.
  const flag = (process.env.DB_SSL || (isProd ? 'true' : 'false')).toLowerCase();
  if (flag !== 'true') return undefined;
  const ssl = { rejectUnauthorized: true };
  if (process.env.DB_SSL_CA) ssl.ca = process.env.DB_SSL_CA.replace(/\\n/g, '\n');
  return ssl;
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: sslOption(),
  connectionLimit: 5,
  waitForConnections: true,
  charset: 'utf8mb4',
  timezone: 'Z',        // JS Dates are sent as UTC
  dateStrings: true     // DATETIME comes back as 'YYYY-MM-DD HH:MM:SS' (UTC), like before
});

// Make CURRENT_TIMESTAMP / NOW() UTC on every connection.
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

// ---------- Small query helpers ----------
async function all(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}
async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0];
}
async function run(sql, params = []) {
  const [result] = await pool.query(sql, params);
  return result; // { insertId, affectedRows, ... }
}

// JS Date -> 'YYYY-MM-DD HH:MM:SS' (UTC) for DATETIME columns
function toSqlDate(d = new Date()) {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

const db = { pool, all, get, run, toSqlDate };

// ---------- Schema + default admin (runs once at startup) ----------
async function initDb() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  // Was the student_records table already there? (used to seed the sample record once)
  const existed = await get(
    `SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'student_records'`
  );
  const studentRecordsIsNew = existed.c === 0;

  const statements = schema
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
  for (const stmt of statements) await run(stmt);

  // Link feedback to the student account that submitted it (added with the Student Dashboard).
  const hasCol = await get(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'feedbacks' AND column_name = 'student_account_id'`
  );
  if (hasCol.c === 0) {
    await run('ALTER TABLE feedbacks ADD COLUMN student_account_id INT UNSIGNED NULL AFTER student_id');
    await run('ALTER TABLE feedbacks ADD KEY idx_feedbacks_student (student_account_id)');
    console.log('Migrated: feedbacks.student_account_id added');
  }

  // Attachments are kept in the database so they survive redeploys on hosts with a temporary disk.
  const hasBlob = await get(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'feedback_attachments' AND column_name = 'file_data'`
  );
  if (hasBlob.c === 0) {
    await run('ALTER TABLE feedback_attachments ADD COLUMN file_data LONGBLOB NULL');
    console.log('Migrated: feedback_attachments.file_data added');
  }

  // Bell notifications keep the ticket status they announce (so history stays accurate) and the moment of that status change.
  const hasNotifStatus = await get(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'student_notifications' AND column_name = 'status'`
  );
  if (Number(hasNotifStatus.c) === 0) {
    await run('ALTER TABLE student_notifications ADD COLUMN status VARCHAR(20) NULL AFTER kind');
    await run('ALTER TABLE student_notifications ADD COLUMN event_at DATETIME NULL AFTER status');
    await run(`UPDATE student_notifications SET status = CASE kind
                 WHEN 'under_review' THEN 'In Review' WHEN 'resolved' THEN 'Resolved'
                 WHEN 'closed' THEN 'Closed' WHEN 'pending' THEN 'Pending' ELSE NULL END`);
    await run('ALTER TABLE student_notifications ADD KEY idx_snotif_feedback (feedback_id, id)');
    await run('ALTER TABLE student_notifications ADD UNIQUE KEY uq_snotif_event (feedback_id, status, event_at)');
    console.log('Migrated: student_notifications.status / event_at added');
  }

  // Student password recovery (verification code + reset link) columns, added
  // after the students table first shipped.
  const hasReset = await get(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'students' AND column_name = 'reset_token_hash'`
  );
  if (hasReset.c === 0) {
    await run('ALTER TABLE students ADD COLUMN reset_token_hash VARCHAR(255) NULL');
    await run('ALTER TABLE students ADD COLUMN reset_token_expires DATETIME NULL');
    await run('ALTER TABLE students ADD COLUMN reset_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0');
    console.log('Migrated: students password-reset columns added');
  }

  // My Profile page: the student-editable contact number lives on the account.
  const hasContact = await get(
    `SELECT COUNT(*) AS c FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'students' AND column_name = 'contact_number'`
  );
  if (hasContact.c === 0) {
    await run('ALTER TABLE students ADD COLUMN contact_number VARCHAR(20) NULL');
    await run('ALTER TABLE students ADD COLUMN profile_updated_at DATETIME NULL');
    console.log('Migrated: students contact_number added');
  }

  // Edit Profile: separate name parts + profile picture (stored under /uploads/avatars).
  // Each column is checked on its own, so a partly-migrated database is also repaired.
  const profileCols = {
    first_name: 'VARCHAR(80) NULL',
    middle_name: 'VARCHAR(80) NULL',
    last_name: 'VARCHAR(80) NULL',
    avatar_file: 'VARCHAR(100) NULL',
    // Academic details are chosen by the student in Edit Profile (the admin record keeps only name / ID / email).
    college: 'VARCHAR(150) NULL',
    course: 'VARCHAR(150) NULL',
    year_level: 'VARCHAR(30) NULL',
    section: 'VARCHAR(30) NULL'
  };
  for (const [col, def] of Object.entries(profileCols)) {
    const has = await get(
      `SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'students' AND column_name = ?`,
      [col]
    );
    if (Number(has.c) === 0) {
      await run(`ALTER TABLE students ADD COLUMN ${col} ${def}`);
      console.log('Migrated: students.' + col + ' added');
    }
  }

  // One-time, best-effort carry-over for databases that still have the old admin-side columns:
  // copy a matching program / year / section onto students that have not set their own yet.
  try {
    const legacy = await get(
      `SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'student_records' AND column_name = 'course'`
    );
    if (Number(legacy.c) > 0) {
      const { programByName } = require('../lib/programs');
      const hasYear = Number((await get(`SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'student_records' AND column_name = 'year_level'`)).c) > 0;
      const hasSec = Number((await get(`SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'student_records' AND column_name = 'section'`)).c) > 0;
      const rows = await all(
        `SELECT s.id, r.course${hasYear ? ', r.year_level' : ''}${hasSec ? ', r.section' : ''}
           FROM students s JOIN student_records r ON r.id = s.record_id
          WHERE s.course IS NULL AND r.course IS NOT NULL`
      );
      for (const r of rows) {
        const hit = programByName(r.course);
        if (!hit) continue;
        await run('UPDATE students SET college = ?, course = ?, year_level = COALESCE(year_level, ?), section = COALESCE(section, ?) WHERE id = ? AND course IS NULL',
          [hit.college.name, hit.program.name, (r.year_level || null), (r.section || null), r.id]);
      }
    }
  } catch (e) { console.warn('Profile academic carry-over skipped:', e.message); }

  // Student Database: academic info comes from the school's official list (admin import).
  // The CSPC email becomes optional (school lists usually don't have it; it is saved at registration).
  const recCols = {
    department: 'VARCHAR(150) NULL', course: 'VARCHAR(150) NULL', year_level: 'VARCHAR(30) NULL',
    block: 'VARCHAR(30) NULL', academic_year: 'VARCHAR(20) NULL'
  };
  let recColsAdded = false;
  for (const [col, def] of Object.entries(recCols)) {
    const has = await get(
      `SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'student_records' AND column_name = ?`, [col]);
    if (Number(has.c) === 0) {
      await run(`ALTER TABLE student_records ADD COLUMN ${col} ${def}`);
      recColsAdded = true;
      console.log('Migrated: student_records.' + col + ' added');
    }
  }
  const emailCol = await get(
    `SELECT is_nullable AS n FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'student_records' AND column_name = 'cspc_email'`);
  if (emailCol && emailCol.n === 'NO') {
    await run('ALTER TABLE student_records MODIFY cspc_email VARCHAR(255) NULL');
    console.log('Migrated: student_records.cspc_email is now optional');
  }
  if (recColsAdded) {
    // Existing registered students: carry what they already chose in Profile over to their record once.
    await run(
      `UPDATE student_records r JOIN students s ON s.record_id = r.id
          SET r.department = s.college, r.course = s.course, r.year_level = s.year_level, r.block = s.section
        WHERE r.department IS NULL AND r.course IS NULL`);
  }

  // Registration no longer depends on the Student Database (CSPC email + OTP instead):
  // older databases have students.record_id NOT NULL with a foreign key, so relax it.
  try {
    const fk = await get(
      `SELECT COUNT(*) AS c FROM information_schema.table_constraints
        WHERE table_schema = DATABASE() AND table_name = 'students'
          AND constraint_name = 'fk_students_record' AND constraint_type = 'FOREIGN KEY'`
    );
    if (Number(fk.c) > 0) {
      await run('ALTER TABLE students DROP FOREIGN KEY fk_students_record');
      console.log('Migrated: students.fk_students_record dropped');
    }
    const rid = await get(
      `SELECT is_nullable AS n FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'students' AND column_name = 'record_id'`
    );
    if (rid && rid.n === 'NO') {
      await run('ALTER TABLE students MODIFY record_id INT UNSIGNED NULL');
      console.log('Migrated: students.record_id is now optional');
    }
  } catch (e) { console.warn('students.record_id migration skipped:', e.message); }

  // Initial sample student record (only when the table is first created, so a
  // record the admin later deletes is not silently re-added on restart).
  if (studentRecordsIsNew) {
    await run(
      'INSERT IGNORE INTO student_records (full_name, student_id, cspc_email, status) VALUES (?, ?, ?, ?)',
      ['Maria Vera Mae O. Satuito', '2412860', 'marsatuito@my.cspc.edu.ph', 'Active']
    );
    console.log('Seeded sample student record: 2412860');
  }

  // Admin Profile page: profile picture + display name live on the admin account (added after the admins table first shipped).
  const adminProfileCols = {
    display_name: 'VARCHAR(60) NULL',
    avatar_file: 'VARCHAR(100) NULL',
    profile_updated_at: 'DATETIME NULL'
  };
  for (const [col, def] of Object.entries(adminProfileCols)) {
    const has = await get(
      `SELECT COUNT(*) AS c FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'admins' AND column_name = ?`,
      [col]
    );
    if (Number(has.c) === 0) {
      await run(`ALTER TABLE admins ADD COLUMN ${col} ${def}`);
      console.log('Migrated: admins.' + col + ' added');
    }
  }

  const { c } = await get('SELECT COUNT(*) AS c FROM admins');
  if (c === 0) {
    const password = process.env.DEFAULT_ADMIN_PASSWORD || (isProd ? null : 'cspc-admin2026');
    if (!password) {
      throw new Error('No admin account exists. Set DEFAULT_ADMIN_PASSWORD in the environment to create one.');
    }
    await run(
      'INSERT INTO admins (username, password_hash, full_name, role, email) VALUES (?, ?, ?, ?, ?)',
      ['admin', bcrypt.hashSync(password, 10), 'CSPC System Administrator', 'Super Admin', process.env.DEFAULT_ADMIN_EMAIL || null]
    );
    console.log('Seeded default admin -> username: admin');
  }

  if (process.env.DEFAULT_ADMIN_EMAIL) {
    await run(
      `UPDATE admins SET email = ? WHERE username = 'admin' AND (email IS NULL OR email = '')`,
      [process.env.DEFAULT_ADMIN_EMAIL]
    );
  }
}

// ---------- Ticket number generator ----------
// Random and non-sequential, e.g. CSPC-2026-K7M49QXB
// 32^8 = over 1 trillion combinations, so it can't be guessed.
// Skips look-alike characters (0/O, 1/I) so it is easy to read and type.
const TICKET_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function generateTicketNo() {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 10; attempt++) {
    const bytes = crypto.randomBytes(8);
    let code = '';
    for (let i = 0; i < 8; i++) code += TICKET_CHARS[bytes[i] % TICKET_CHARS.length];
    const ticket = `CSPC-${year}-${code}`;
    const taken = await get('SELECT 1 FROM feedbacks WHERE ticket_no = ?', [ticket]);
    if (!taken) return ticket;
  }
  throw new Error('Could not generate a unique ticket number');
}

module.exports = { db, initDb, generateTicketNo };
