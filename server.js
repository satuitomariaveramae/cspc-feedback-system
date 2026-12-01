require('dotenv').config();

const express = require('express');
require('express-async-errors'); // lets async route handlers forward errors to Express
const session = require('express-session');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const bodyParser = require('body-parser');
const MySQLStore = require('express-mysql-session')(session);
const fs = require('fs');
const multer = require('multer');

const { db, initDb, generateTicketNo } = require('./database/db');
const { sendPasswordResetEmail, sendStudentPasswordResetEmail, sendNewFeedbackEmail, sendConfirmationEmail } = require('./database/mailer');

const app = express();
const PORT = process.env.PORT || 3000;

// Wrap async route handlers so a rejected promise reaches the error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET is required in production.');
  process.exit(1);
}

// ---------- View engine ----------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ---------- Middleware ----------
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// Self-hosted fonts and the Motion animation library (installed via npm).
const NM = path.join(__dirname, 'node_modules');
app.use('/vendor/fonts/jakarta', express.static(path.join(NM, '@fontsource-variable', 'plus-jakarta-sans')));
app.use('/vendor/fonts/instrument-serif', express.static(path.join(NM, '@fontsource', 'instrument-serif')));
app.get('/vendor/motion.js', (req, res) => res.sendFile(path.join(NM, 'motion', 'dist', 'motion.js')));

// ---------- Split portals (public form vs. admin panel) ----------
// Set PUBLIC_URL and ADMIN_URL in .env to serve the two areas on separate
// hostnames from this one app + one database, e.g.
//   PUBLIC_URL=https://feedback.cspc.edu.ph
//   ADMIN_URL=https://admin-feedback.cspc.edu.ph
// If they are not set (e.g. local development) every route works on any host.
function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return null; }
}
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const ADMIN_URL = (process.env.ADMIN_URL || '').replace(/\/+$/, '');
const PUBLIC_HOST = hostOf(PUBLIC_URL);
const ADMIN_HOST = hostOf(ADMIN_URL);
const SPLIT_MODE = Boolean(PUBLIC_HOST && ADMIN_HOST && PUBLIC_HOST !== ADMIN_HOST);

if (process.env.NODE_ENV === 'production' || SPLIT_MODE) {
  app.set('trust proxy', 1); // running behind nginx / a reverse proxy
}

app.locals.SPLIT_MODE = SPLIT_MODE;
app.locals.PUBLIC_URL = SPLIT_MODE ? PUBLIC_URL : '';
app.locals.ADMIN_URL = SPLIT_MODE ? ADMIN_URL : '';

if (SPLIT_MODE) {
  console.log(`[portals] public -> ${PUBLIC_HOST} | admin -> ${ADMIN_HOST}`);

  const PUBLIC_PATHS = /^\/(submit|success|track|help|privacy|terms|student)(\/|$)/;

  app.use((req, res, next) => {
    const host = (req.hostname || '').toLowerCase();
    const notFound = () => res.status(404).render('404', { title: 'Not Found' });

    if (host === ADMIN_HOST) {
      // Admin portal: only /admin/* (plus "/" which goes to the login page).
      if (req.path === '/') return res.redirect('/admin/login');
      if (!req.path.startsWith('/admin')) return notFound();
      return next();
    }

    // Any other host (including feedback.cspc.edu.ph) is the public portal:
    // the admin panel simply does not exist here.
    if (req.path.startsWith('/admin')) return notFound();
    if (req.path === '/' || PUBLIC_PATHS.test(req.path)) return next();
    return notFound();
  });
}

app.use(
  session({
    store: new MySQLStore(
      {
        clearExpired: true,
        checkExpirationInterval: 15 * 60 * 1000,
        expiration: 8 * 60 * 60 * 1000,
        createDatabaseTable: true
      },
      db.pool
    ),
    secret: process.env.SESSION_SECRET || 'dev-only-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      // No maxAge: a browser-session cookie that is cleared when the browser closes.
      // The server-side session store still expires after 8 hours (see `expiration` above).
      httpOnly: true,
      sameSite: 'lax',
      // Only send the cookie over HTTPS in production / split-portal mode.
      secure: process.env.NODE_ENV === 'production' || SPLIT_MODE
    }
  })
);

// Flash-style one-time messages via session
app.use((req, res, next) => {
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.admin = req.session.admin || null;
  res.locals.student = req.session.student || null;
  next();
});

function setFlash(req, type, text, field) {
  req.session.flash = { type, text, field: field || null };
}

const requireAuth = wrap(async function requireAuth(req, res, next) {
  if (req.session.admin) {
    // Bell notifications: pending count + 5 newest pending tickets
    const { c: count } = await db.get(`SELECT COUNT(*) c FROM feedbacks WHERE status = 'Pending'`);
    const items = (await db
      .all(`SELECT id, ticket_no, subject, feedback_type, created_at FROM feedbacks WHERE status = 'Pending' ORDER BY created_at DESC, id DESC LIMIT 5`))
      .map(r => ({ id: r.id, ticket_no: r.ticket_no, subject: r.subject, type: r.feedback_type, ago: timeAgo(r.created_at) }));
    res.locals.notif = { count, items };
    return next();
  }
  setFlash(req, 'error', 'Please log in to access the admin panel.');
  return res.redirect('/admin/login');
});

// ---------- Constants ----------
const COLLEGES = [
  'College of Health Sciences',
  'College of Computer Studies',
  'College of Tourism, Hospitality and Business Management',
  'College of Engineering and Architecture',
  'College of Arts and Sciences',
  'College of Technological and Developmental Education'
];

const CATEGORIES = [
  'Academic Affairs',
  'Faculty & Staff',
  'Facilities & Equipment',
  'Administration & Services',
  'Canteen & Amenities',
  'Library',
  'ICT / Online Systems',
  'Other'
];

const STATUSES = ['Pending', 'In Review', 'Resolved', 'Closed'];
const TYPES = ['Feedback', 'Suggestion', 'Complaint'];

app.locals.COLLEGES = COLLEGES;
// View helpers shared by the admin dashboard / feedback list pages.
const COLLEGE_SHORT = {
  'College of Health Sciences': 'CHS',
  'College of Computer Studies': 'CCS',
  'College of Tourism, Hospitality and Business Management': 'CTHBM',
  'College of Engineering and Architecture': 'CEA',
  'College of Engineering': 'CEA',
  'College of Arts and Sciences': 'CAS',
  'College of Technological and Developmental Education': 'CTDE'
};
app.locals.shortCollege = (name) => COLLEGE_SHORT[name] || String(name || '').replace(/^College of /, '');
app.locals.statusClass = (st) => 'st-' + String(st).replace(/\s+/g, '-').toLowerCase();
app.locals.CATEGORIES = CATEGORIES;
app.locals.STATUSES = STATUSES;
app.locals.TYPES = TYPES;
app.locals.icon = require('./lib/icons');
app.locals.sdIcon = require('./lib/sd-icons');
app.locals.ph = require('./lib/ph-icons');
app.locals.SUPPORT = {
  phone: process.env.SUPPORT_PHONE || '+63 950 357 7267',
  email: process.env.SUPPORT_EMAIL || 'cspcfeedback@gmail.com',
  hours: process.env.SUPPORT_HOURS || 'Monday to Friday, 8:00 AM \u2013 5:00 PM',
  location: process.env.SUPPORT_LOCATION || 'Office of Student Affairs and Services, CSPC Main Campus',
  response: process.env.SUPPORT_RESPONSE || '3 to 5 working days'
};

// "2 days ago"-style label from a SQLite CURRENT_TIMESTAMP (UTC) value
function timeAgo(sqlDate) {
  const t = Date.parse(String(sqlDate).replace(' ', 'T') + 'Z');
  if (isNaN(t)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  const wks = Math.floor(days / 7);
  if (days < 30) return `${wks} week${wks === 1 ? '' : 's'} ago`;
  const mos = Math.floor(days / 30);
  return mos < 12 ? `${mos} month${mos === 1 ? '' : 's'} ago` : 'over a year ago';
}
const STATUS_VIEW = {
  'Pending':   { kind: 'pending',  label: 'Pending' },
  'In Review': { kind: 'progress', label: 'Under Review' },
  'Resolved':  { kind: 'done',     label: 'Resolved' },
  'Closed':    { kind: 'done',     label: 'Closed' }
};


// ---------- File uploads (Send Files on the Submit Feedback page) ----------
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const IMAGE_EXTS = ['jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'png', 'apng', 'gif', 'webp', 'bmp', 'dib', 'heic', 'heif', 'avif', 'tif', 'tiff', 'ico', 'jp2', 'jxl'];
const VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'avi', 'webm', 'mkv', 'wmv', '3gp', 'mpg', 'mpeg'];
const DOC_EXTS = ['pdf', 'doc', 'docx', 'dot', 'dotx', 'docm', 'rtf', 'odt'];
// Formats a browser can show in an <img> / <video> tag. Everything else is offered as a download.
const BROWSER_IMAGE_EXTS = ['jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'png', 'apng', 'gif', 'webp', 'bmp', 'avif', 'ico'];
const BROWSER_VIDEO_EXTS = ['mp4', 'm4v', 'mov', 'webm'];
const UPLOAD_EXT = new RegExp('\\.(' + [].concat(IMAGE_EXTS, VIDEO_EXTS, DOC_EXTS).join('|') + ')$', 'i');
const INLINE_EXT = new RegExp('\\.(' + [].concat(BROWSER_IMAGE_EXTS, BROWSER_VIDEO_EXTS, ['pdf']).join('|') + ')$', 'i');
const MAX_UPLOAD_MB = 30;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const MAX_UPLOAD_FILES = 5;
const UPLOAD_TYPES_TEXT = 'images (PNG, JPG, GIF, WEBP...), videos (MP4, MOV, AVI, WEBM...) and documents (PDF, DOC, DOCX...)';
const uploader = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname).toLowerCase())
  }),
  limits: { files: MAX_UPLOAD_FILES, fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    // Name is decoded as latin1 by busboy; restore UTF-8 so non-ASCII file names display correctly.
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    // The extension decides; browsers report inconsistent MIME types for AVI, MKV, DOCX, etc.
    if (!UPLOAD_EXT.test(file.originalname)) {
      req.badFile = file.originalname;
      return cb(null, false);
    }
    cb(null, true);
  }
}).array('attachments', MAX_UPLOAD_FILES);

// Confirm the real file contents match the extension (a renamed .exe is not a PNG).
function sniffOk(filePath, name) {
  try {
    const fd = fs.openSync(filePath, 'r'); const buf = Buffer.alloc(16);
    const n = fs.readSync(fd, buf, 0, 16, 0); fs.closeSync(fd);
    if (n < 4) return false;
    const ext = path.extname(name).slice(1).toLowerCase();
    const at = (i, str) => buf.slice(i, i + str.length).toString('latin1') === str;
    const hex = (h) => buf.slice(0, h.length / 2).toString('hex') === h;
    switch (ext) {
      case 'png': return hex('89504e470d0a1a0a');
      case 'jpg': case 'jpeg': case 'jpe': case 'jfif': case 'pjpeg': case 'pjp': return hex('ffd8ff');
      case 'apng': return hex('89504e470d0a1a0a');
      case 'ico': return hex('00000100');
      case 'jp2': return hex('0000000c6a502020');
      case 'jxl': return hex('ff0a') || hex('0000000c4a584c20');
      case 'dib': return buf.readUInt32LE(0) >= 12 && buf.readUInt32LE(0) <= 124;
      case 'gif': return at(0, 'GIF8');
      case 'webp': return at(0, 'RIFF') && at(8, 'WEBP');
      case 'bmp': return at(0, 'BM');
      case 'tif': case 'tiff': return hex('49492a00') || hex('4d4d002a');
      case 'heic': case 'heif': case 'avif': case 'mp4': case 'm4v': case 'mov': case '3gp': return at(4, 'ftyp') || at(4, 'moov') || at(4, 'mdat') || at(4, 'wide') || at(4, 'free');
      case 'webm': case 'mkv': return hex('1a45dfa3');
      case 'avi': return at(0, 'RIFF') && at(8, 'AVI');
      case 'wmv': return hex('3026b2758e66cf11');
      case 'mpg': case 'mpeg': return hex('000001ba') || hex('000001b3');
      case 'pdf': return at(0, '%PDF-');
      case 'doc': case 'dot': return hex('d0cf11e0a1b11ae1');
      case 'docx': case 'dotx': case 'docm': case 'odt': return hex('504b0304') || hex('504b0506');
      case 'rtf': return at(0, '{\\rtf');
    }
  } catch (_) {}
  return false;
}

// fetch()/XHR submissions get JSON; plain form posts fall back to flash + redirect.
const wantsJson = (req) => req.get('X-Requested-With') === 'fetch';
function failSubmit(req, res, msg, status) {
  (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
  if (wantsJson(req)) return res.status(status || 400).json({ ok: false, error: msg });
  setFlash(req, 'error', msg);
  return res.redirect('/student/submit');
}
function handleUpload(req, res, next) {
  uploader(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be ' + MAX_UPLOAD_MB + ' MB or smaller. Please remove or compress the larger file.'
        : (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') ? 'You can attach up to ' + MAX_UPLOAD_FILES + ' files.'
        : 'Your files could not be uploaded.';
      return failSubmit(req, res, msg);
    }
    if (req.badFile) return failSubmit(req, res, '"' + req.badFile + '" is not a supported file type. You can attach ' + UPLOAD_TYPES_TEXT + '.');
    const bad = (req.files || []).find((f) => !sniffOk(f.path, f.originalname));
    if (bad) return failSubmit(req, res, '"' + bad.originalname + '" does not look like a valid ' + path.extname(bad.originalname).slice(1).toUpperCase() + ' file.');
    next();
  });
}

// =====================================================
// PUBLIC ROUTES
// =====================================================

// Homepage: student landing page. Logged-in students go straight to their dashboard.
app.get('/', (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  res.render('landing', { title: 'Every Voice Counts' });
});

// The feedback form is for logged-in students only (/student/submit).
// Old /submit links go there; guests are sent to the student login first.
app.get('/submit', (req, res) => res.redirect('/student/submit'));

app.post('/submit', (req, res, next) => requireStudent(req, res, next), handleUpload, async (req, res) => {
  try {
    const {
      full_name,
      email,
      student_id,
      college,
      category,
      feedback_type,
      subject,
      message,
      rating,
      is_anonymous
    } = req.body;

    // One-time form token: a double-click or a re-sent request cannot create a second ticket.
    const token = String(req.body.submit_token || '');
    const tokens = req.session.submitTokens || [];
    if (!token || !tokens.includes(token)) {
      if (req.session.lastTicket) {
        (req.files || []).forEach((f) => fs.unlink(f.path, () => {}));
        const dupUrl = '/student/success/' + req.session.lastTicket;
        return wantsJson(req) ? res.json({ ok: true, redirect: dupUrl, duplicate: true }) : res.redirect(dupUrl);
      }
      return failSubmit(req, res, 'This form has expired. Please reload the page and try again.');
    }
    req.session.submitTokens = tokens.filter((t) => t !== token);

    if (!college || !category || !subject || !message) {
      req.session.submitTokens.push(token);
      return failSubmit(req, res, 'Please fill in all required fields.');
    }

    const anonymous = is_anonymous === 'on' ? 1 : 0;

    if (subject.length > 120 || message.length > 1000) {
      req.session.submitTokens.push(token);
      return failSubmit(req, res, 'Your subject or message is too long.');
    }

    const ticket_no = await generateTicketNo();

    // Every submission is linked to the logged-in student's account (student_account_id), so the
    // student can always see and track it. That link is internal only: it is never shown in any
    // admin / department view. For an anonymous submission the identity columns (name, email,
    // student ID) are stored empty, so the reviewing department cannot tell who sent it.
    const acct = req.session.student || null;

    await db.run(
      `INSERT INTO feedbacks
        (ticket_no, full_name, email, student_id, student_account_id, college, category, feedback_type, subject, message, rating, is_anonymous)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
      ticket_no,
      anonymous ? null : (acct ? acct.full_name : (full_name || null)),
      anonymous ? null : (acct ? acct.email : (email || null)),
      anonymous ? null : (acct ? acct.student_id : (student_id || null)),
      acct ? acct.id : null,
      college,
      category,
      feedback_type || 'Feedback',
      subject,
      message,
      rating ? parseInt(rating, 10) : null,
      anonymous
      ]
    );

    const saved = await db.get('SELECT * FROM feedbacks WHERE ticket_no = ?', [ticket_no]);
    for (const f of (req.files || [])) {
      await db.run(
        'INSERT INTO feedback_attachments (feedback_id, original_name, stored_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)',
        [saved.id, f.originalname.slice(0, 255), f.filename, (f.mimetype || '').slice(0, 120), f.size]
      );
    }

    // Send emails in the background so a mail problem never blocks the form.
    console.log('[mailer] sending notification for', saved.ticket_no, 'to', process.env.FEEDBACK_RECEIVER || process.env.GMAIL_USER);
    sendNewFeedbackEmail(saved)
      .then((r) => console.log('[mailer] notify result:', JSON.stringify(r)))
      .catch((e) => console.error('[mailer] notify failed:', e.message));
    sendConfirmationEmail(saved)
      .then((r) => console.log('[mailer] confirm result:', JSON.stringify(r)))
      .catch((e) => console.error('[mailer] confirm failed:', e.message));

    req.session.lastTicket = ticket_no;
    const okUrl = `/student/success/${ticket_no}`;
    if (wantsJson(req)) return res.json({ ok: true, redirect: okUrl, ticket: ticket_no });
    res.redirect(okUrl);
  } catch (err) {
    console.error(err);
    return failSubmit(req, res, 'Something went wrong while submitting your feedback. Please try again.', 500);
  }
});

// Old confirmation links now open the confirmation page inside the student portal.
app.get('/success/:ticket', (req, res) => res.redirect('/student/success/' + encodeURIComponent(req.params.ticket)));

// Format a SQLite CURRENT_TIMESTAMP (UTC) value in Philippine time
function fmtManila(sqlDate) {
  const t = Date.parse(String(sqlDate).replace(' ', 'T') + 'Z');
  if (isNaN(t)) return '';
  return new Date(t).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' });
}

app.get('/help', (req, res) => {
  res.render('help', { title: 'Help Center' });
});

app.get('/contact', (req, res) => {
  res.render('contact', { title: 'Contact' });
});

app.get('/privacy', (req, res) => {
  res.render('privacy', { title: 'Privacy Policy' });
});

app.get('/terms', (req, res) => {
  res.render('terms', {
    title: 'Terms and Conditions',
    from: req.query.from === 'register' ? 'register' : '',
    upload: { maxFiles: MAX_UPLOAD_FILES, maxMb: MAX_UPLOAD_MB }
  });
});

app.get('/track', (req, res) => {
  res.render('track', {
    title: 'Track Feedback', result: null, searched: false,
    ticket_no: String(req.query.ticket || '').trim().slice(0, 40)
  });
});

app.post('/track', async (req, res) => {
  const raw = String(req.body.ticket_no || '').trim().slice(0, 40);
  const result = raw
    ? await db.get('SELECT * FROM feedbacks WHERE ticket_no = ?', [raw.toUpperCase()])
    : undefined;
  res.render('track', {
    title: 'Track Feedback',
    result: result || null,
    searched: true,
    ticket_no: raw,
    submittedAt: result ? fmtManila(result.created_at) : '',
    updatedAt: result ? fmtManila(result.updated_at || result.created_at) : ''
  });
});

// =====================================================
// ADMIN AUTH
// =====================================================

// ---- Login attempt limit (per IP + email) ----
// 5 wrong tries within 15 minutes locks that email on that device for 15 minutes.
// Kept in memory, so it resets when the server restarts.
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginAttempts = new Map(); // key -> { count, first, lockedUntil }

function loginKey(req, username) {
  return `${req.ip}|${String(username).toLowerCase()}`;
}
function loginLockLeftMs(key) {
  const rec = loginAttempts.get(key);
  return rec && rec.lockedUntil > Date.now() ? rec.lockedUntil - Date.now() : 0;
}
// Records a failed try; returns how many tries are left before the lock.
function recordLoginFailure(key) {
  const now = Date.now();
  let rec = loginAttempts.get(key);
  if (!rec || now - rec.first > LOGIN_WINDOW_MS) rec = { count: 0, first: now, lockedUntil: 0 };
  rec.count += 1;
  if (rec.count >= LOGIN_MAX_ATTEMPTS) rec.lockedUntil = now + LOGIN_LOCK_MS;
  loginAttempts.set(key, rec);
  return Math.max(0, LOGIN_MAX_ATTEMPTS - rec.count);
}
setInterval(() => {
  const now = Date.now();
  for (const [k, r] of loginAttempts) {
    if (r.lockedUntil < now && now - r.first > LOGIN_WINDOW_MS) loginAttempts.delete(k);
  }
}, 10 * 60 * 1000).unref();

app.get('/admin/login', (req, res) => {
  if (req.session.admin) return res.redirect('/admin/dashboard');
  res.render('admin/login', { title: 'Admin Login' });
});

app.post('/admin/login', async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = req.body.password || '';

  if (!username) {
    setFlash(req, 'error', 'Please enter your email address.', 'username');
    return res.redirect('/admin/login');
  }
  if (!password) {
    setFlash(req, 'error', 'Please enter your password.', 'password');
    return res.redirect('/admin/login');
  }
  if (req.body.terms_accepted !== 'on') {
    setFlash(req, 'error', 'You must agree to the Terms & Conditions before logging in.', 'terms');
    return res.redirect('/admin/login');
  }

  const key = loginKey(req, username);
  const lockMs = loginLockLeftMs(key);
  if (lockMs > 0) {
    const mins = Math.ceil(lockMs / 60000);
    setFlash(req, 'error', `Too many failed attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`, 'password');
    return res.redirect('/admin/login');
  }

  const admin = await db.get('SELECT * FROM admins WHERE username = ? OR email = ?', [username, username]);

  // Same message whether the email or the password is wrong, so we don't
  // reveal which accounts exist.
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    const left = recordLoginFailure(key);
    let msg = 'Invalid email or password.';
    if (left === 0) msg = `Too many failed attempts. Please try again in ${Math.ceil(LOGIN_LOCK_MS / 60000)} minutes.`;
    else if (left <= 2) msg += ` ${left} attempt${left === 1 ? '' : 's'} left before a temporary lock.`;
    setFlash(req, 'error', msg, 'password');
    return res.redirect('/admin/login');
  }

  loginAttempts.delete(key);
  req.session.admin = {
    id: admin.id,
    username: admin.username,
    full_name: admin.full_name,
    role: admin.role
  };
  setFlash(req, 'success', `Welcome back, ${admin.full_name}!`);
  res.redirect('/admin/dashboard');
});

app.post('/admin/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/admin/login'));
});

// =====================================================
// ADMIN — FORGOT / RESET PASSWORD
// =====================================================

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const RESEND_COOLDOWN_S = 60;

// Generates a brand-new code + link token, overwriting the previous ones
// (so any earlier code stops working), and emails it to the admin.
async function issueResetCode(req, admin) {
  // Raw token backs the emailed link; only its hash (and the code's hash)
  // are stored in the DB.
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const code = String(crypto.randomInt(100000, 999999));
  const expires = db.toSqlDate(new Date(Date.now() + RESET_TOKEN_TTL_MS));

  await db.run(
    `UPDATE admins SET reset_token_hash = ?, reset_token_expires = ? WHERE id = ?`,
    [`${tokenHash}:${hashToken(code)}`, expires, admin.id]
  );

  const baseUrl = ADMIN_URL || process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  await sendPasswordResetEmail({
    to: admin.email,
    resetUrl: `${baseUrl}/admin/reset-password/${rawToken}`,
    code,
    fullName: admin.full_name
  });
}

function resendCooldownLeft(req) {
  const last = req.session.lastResendAt || 0;
  return Math.max(0, Math.ceil(RESEND_COOLDOWN_S - (Date.now() - last) / 1000));
}

// ---- Admin recovery: one view, four steps ('email' | 'code' | 'reset' | 'success') ----
const ADMIN_CODE_MAX_TRIES = 5;   // wrong codes allowed before the code is thrown away
const ADMIN_REQUEST_GAP_S = 60;   // minimum seconds between two emails for one account
const ADMIN_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function adminRenderRecovery(res, step, extra) {
  res.render('admin/forgot-password', Object.assign({
    title: step === 'success' ? 'Password Reset Successful' : 'Forgot Password',
    step, codeError: false, codeMsg: '', digits: '', token: '',
    cooldown: 0, maskedEmail: ''
  }, extra || {}));
}

function adminRenderCodeStep(req, res, extra) {
  adminRenderRecovery(res, 'code', Object.assign({
    cooldown: resendCooldownLeft(req),
    maskedEmail: maskEmail(req.session.resetEmail || '')
  }, extra || {}));
}

// Server-side throttle (works even if the visitor drops their cookies): the code's expiry
// tells us when it was issued.
function adminIssueWaitS(admin) {
  if (!admin.reset_token_expires) return 0;
  const issuedAt = new Date(String(admin.reset_token_expires).replace(' ', 'T') + 'Z').getTime() - RESET_TOKEN_TTL_MS;
  return Math.max(0, Math.ceil(ADMIN_REQUEST_GAP_S - (Date.now() - issuedAt) / 1000));
}

// Slows down e-mail guessing on the admin forgot-password form.
const adminLookupHits = new Map(); // ip -> { count, first }
function adminLookupThrottled(req) {
  const key = req.ip || 'x', now = Date.now();
  let rec = adminLookupHits.get(key);
  if (!rec || now - rec.first > 10 * 60 * 1000) rec = { count: 0, first: now };
  rec.count += 1;
  adminLookupHits.set(key, rec);
  return rec.count > 20;
}

const findAdminByResetToken = (token) => db.get(
  `SELECT * FROM admins WHERE reset_token_hash LIKE ? AND reset_token_expires > ?`,
  [`${hashToken(String(token))}:%`, db.toSqlDate()]
);

// ---- Step 1: enter the registered admin email ----
app.get('/admin/forgot-password', (req, res) => {
  if (req.session.admin) return res.redirect('/admin/dashboard');
  adminRenderRecovery(res, 'email');
});

// Also used by the no-JavaScript "Resend code" button (resend=1).
// Order: format check -> registered-admin check -> email the code -> only then the Verification
// Code step. Any failure keeps the person on step 1 with an error.
app.post('/admin/forgot-password', async (req, res) => {
  const isResend = req.body.resend === '1';
  const email = normEmail(isResend ? req.session.resetEmail : req.body.identifier);
  const fail = (msg) => { setFlash(req, 'error', msg, 'identifier'); return res.redirect('/admin/forgot-password'); };

  try {
    if (!email) {
      return fail(isResend ? 'Your session has expired. Please enter your email address again.' : 'Please enter your email address.');
    }
    if (email.length > 255 || !ADMIN_EMAIL_RE.test(email)) return fail('Please enter a valid email address.');
    if (isResend && resendCooldownLeft(req) > 0) return res.redirect('/admin/verify-code');
    if (adminLookupThrottled(req)) return fail('Too many attempts. Please wait a few minutes and try again.');

    const admin = await db.get('SELECT * FROM admins WHERE email = ?', [email]);
    if (!admin) return fail('No administrator account was found with this email address.');

    // A code emailed in the last minute is still valid, so don't send another one.
    if (adminIssueWaitS(admin) === 0) await issueResetCode(req, admin); // throws if the email can't be sent

    req.session.resetEmail = admin.email;
    req.session.lastResendAt = Date.now();
    req.session.adminCodeTries = 0;
    res.redirect('/admin/verify-code');
  } catch (err) {
    console.error('[admin forgot-password]', err && err.code ? err.code : 'error'); // never log the code or link
    setFlash(req, 'error', 'We could not send the verification code. Please try again.');
    res.redirect('/admin/forgot-password');
  }
});

// ---- Resend code (AJAX): issues a new code, invalidating the old one ----
app.post('/admin/resend-code', async (req, res) => {
  const email = req.session.resetEmail;
  if (!email) {
    return res.status(401).json({ ok: false, message: 'Your session has expired. Please request a new code.' });
  }
  const wait = resendCooldownLeft(req);
  if (wait > 0) {
    return res.status(429).json({ ok: false, retryAfter: wait });
  }
  try {
    const admin = await db.get('SELECT * FROM admins WHERE email = ?', [email]);
    if (!admin) {
      return res.status(401).json({ ok: false, message: 'Your session has expired. Please request a new code.' });
    }
    const gap = adminIssueWaitS(admin);
    if (gap > 0) return res.status(429).json({ ok: false, retryAfter: gap });
    await issueResetCode(req, admin);
    req.session.lastResendAt = Date.now();
    req.session.adminCodeTries = 0;
    res.json({ ok: true, cooldown: RESEND_COOLDOWN_S });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, message: 'Something went wrong. Please try again.' });
  }
});

// ---- Step 2: enter the 6-digit code ----
app.get('/admin/verify-code', (req, res) => {
  if (req.session.admin) return res.redirect('/admin/dashboard');
  if (!req.session.resetEmail) return res.redirect('/admin/forgot-password');
  adminRenderCodeStep(req, res);
});

app.post('/admin/reset-password/code/verify', async (req, res) => {
  const email = req.session.resetEmail || '';
  const code = String(req.body.code || '').trim();

  if (!email) {
    setFlash(req, 'error', 'Your session has expired. Please request a new code.', 'identifier');
    return res.redirect('/admin/forgot-password');
  }

  const admin = await db.get('SELECT * FROM admins WHERE email = ?', [email]);
  const live = admin && admin.reset_token_hash && admin.reset_token_hash.includes(':') &&
    admin.reset_token_expires && admin.reset_token_expires > db.toSqlDate();
  const codeHash = live ? admin.reset_token_hash.split(':')[1] : '';

  if (live && /^\d{6}$/.test(code) && codeHash === hashToken(code)) {
    // Correct: swap in a fresh single-use link token and mark the code as used, so the
    // same code can never be verified a second time.
    const rawToken = crypto.randomBytes(32).toString('hex');
    await db.run(`UPDATE admins SET reset_token_hash = ? WHERE id = ?`, [`${hashToken(rawToken)}:used`, admin.id]);
    req.session.adminCodeTries = 0;
    return res.redirect(`/admin/reset-password/${rawToken}`);
  }

  // Wrong, expired or already used: same message either way. After too many misses the code is discarded.
  req.session.adminCodeTries = (req.session.adminCodeTries || 0) + 1;
  if (req.session.adminCodeTries >= ADMIN_CODE_MAX_TRIES) {
    if (admin) await db.run(`UPDATE admins SET reset_token_hash = NULL, reset_token_expires = NULL WHERE id = ?`, [admin.id]);
    delete req.session.resetEmail;
    setFlash(req, 'error', 'Too many incorrect attempts. Please request a new code.', 'identifier');
    return res.redirect('/admin/forgot-password');
  }
  adminRenderCodeStep(req, res, {
    codeError: true,
    codeMsg: 'The verification code you entered is incorrect or has expired.',
    digits: code.replace(/\D/g, '').slice(0, 6)
  });
});

// ---- Step 3: choose a new password (reached from the code step or the emailed link) ----
app.get('/admin/reset-password/:token', async (req, res) => {
  const admin = await findAdminByResetToken(req.params.token);
  if (!admin) {
    setFlash(req, 'error', 'This password reset link is invalid or has expired. Please request a new one.');
    return res.redirect('/admin/forgot-password');
  }
  adminRenderRecovery(res, 'reset', { token: req.params.token });
});

app.post('/admin/reset-password/:token', async (req, res) => {
  const { password = '', confirm_password } = req.body;
  const token = req.params.token;

  const admin = await findAdminByResetToken(token);
  if (!admin) {
    setFlash(req, 'error', 'This password reset link is invalid or has expired. Please request a new one.');
    return res.redirect('/admin/forgot-password');
  }

  const back = (text, field) => {
    setFlash(req, 'error', text, field);
    return res.redirect(`/admin/reset-password/${token}`);
  };
  // Same four password rules as the student side (the page checks them live).
  if (typeof password !== 'string' || password.length < 8) return back('Password must be at least 8 characters long.', 'password');
  if (password.length > 72) return back('Password is too long (72 characters max).', 'password');
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) return back('Password must contain both a lowercase and an uppercase letter.', 'password');
  if (!/\d/.test(password)) return back('Password must contain at least 1 number.', 'password');
  if (!/[^A-Za-z0-9\s]/.test(password)) return back('Password must contain at least 1 symbol.', 'password');
  if (!confirm_password) return back('Please confirm your password.', 'confirm_password');
  if (password !== confirm_password) return back('Passwords do not match.', 'confirm_password');

  const newHash = bcrypt.hashSync(password, 10);
  await db.run(
    `UPDATE admins SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL WHERE id = ?`,
    [newHash, admin.id]
  );
  delete req.session.resetEmail;
  delete req.session.lastResendAt;
  delete req.session.adminCodeTries;

  // The success step is only rendered after the database update above has completed.
  adminRenderRecovery(res, 'success');
});

// =====================================================
// ADMIN DASHBOARD
// =====================================================

const DASH_RANGES = { '7': 'Last 7 Days', '30': 'Last 30 Days', all: 'All Time' };

// Builds the WHERE clause for the dashboard's date-range filter.
function dashRange(req) {
  const range = Object.prototype.hasOwnProperty.call(DASH_RANGES, req.query.range) ? req.query.range : 'all';
  if (range === 'all') return { range, where: '', params: [] };
  return { range, where: `WHERE created_at >= (UTC_TIMESTAMP() - INTERVAL ? DAY)`, params: [parseInt(range, 10)] };
}

app.get('/admin/dashboard', requireAuth, async (req, res) => {
  const { range, where, params } = dashRange(req);
  const and = where ? `${where} AND` : 'WHERE';

  const { c: total } = await db.get(`SELECT COUNT(*) c FROM feedbacks ${where}`, params);
  const { c: pending } = await db.get(`SELECT COUNT(*) c FROM feedbacks ${and} status = 'Pending'`, params);
  const { c: inReview } = await db.get(`SELECT COUNT(*) c FROM feedbacks ${and} status = 'In Review'`, params);
  const { c: resolved } = await db.get(`SELECT COUNT(*) c FROM feedbacks ${and} status = 'Resolved'`, params);

  const byCategory = await db.all(`SELECT category, COUNT(*) c FROM feedbacks ${where} GROUP BY category ORDER BY c DESC`, params);

  const byCollege = await db.all(`SELECT college, COUNT(*) c FROM feedbacks ${where} GROUP BY college ORDER BY c DESC`, params);

  const avgRatingRow = await db.get(`SELECT AVG(rating) a FROM feedbacks ${and} rating IS NOT NULL`, params);

  const recent = await db.all(`SELECT * FROM feedbacks ${where} ORDER BY created_at DESC LIMIT 8`, params);

  res.render('admin/dashboard', {
    title: 'Dashboard',
    stats: { total, pending, inReview, resolved, avgRating: avgRatingRow.a === null ? null : Number(avgRatingRow.a) },
    byCategory,
    byCollege,
    recent,
    range,
    rangeLabel: DASH_RANGES[range],
    ranges: DASH_RANGES
  });
});

// CSV export of the submissions in the selected date range ("Generate Report").
app.get('/admin/dashboard/report.csv', requireAuth, async (req, res) => {
  const { range, where, params } = dashRange(req);
  const rows = await db.all(`SELECT ticket_no, subject, category, feedback_type, college, status, rating, created_at FROM feedbacks ${where} ORDER BY created_at DESC`, params);

  const cell = (v) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // neutralise spreadsheet formulas
    return `"${t.replace(/"/g, '""')}"`;
  };
  const head = ['Ticket', 'Subject', 'Category', 'Type', 'College / Department', 'Status', 'Rating', 'Submitted'];
  const lines = [head.map(cell).join(',')].concat(
    rows.map((r) => [r.ticket_no, r.subject, r.category, r.feedback_type, r.college, r.status, r.rating, r.created_at].map(cell).join(','))
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="cspc-feedback-report-${range}.csv"`);
  res.send('\ufeff' + lines.join('\r\n'));
});

// =====================================================
// ADMIN FEEDBACK LIST / FILTER
// =====================================================

app.get('/admin/feedbacks', requireAuth, async (req, res) => {
  const { status, category, college, type, q } = req.query;

  let sql = 'SELECT * FROM feedbacks WHERE 1=1';
  const params = [];

  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (college) {
    sql += ' AND college = ?';
    params.push(college);
  }
  if (type) {
    sql += ' AND feedback_type = ?';
    params.push(type);
  }
  if (q) {
    // Search ticket, subject, message, category, type and college.
    // Colleges are stored by full name but shown as short names (COE, CCS...),
    // so a college also matches when the typed text is part of its short name.
    const like = `%${q}%`;
    const ql = q.toLowerCase();
    const matchedColleges = [...new Set([...COLLEGES, ...Object.keys(COLLEGE_SHORT)])].filter(
      (c) => c.toLowerCase().includes(ql) || app.locals.shortCollege(c).toLowerCase().includes(ql)
    );
    sql +=
      ' AND (subject LIKE ? OR message LIKE ? OR ticket_no LIKE ? OR category LIKE ? OR feedback_type LIKE ? OR college LIKE ?' +
      (matchedColleges.length ? ` OR college IN (${matchedColleges.map(() => '?').join(',')})` : '') +
      ')';
    params.push(like, like, like, like, like, like, ...matchedColleges);
  }

  sql += ' ORDER BY created_at DESC';

  const feedbacks = await db.all(sql, params);

  const { c: pendingCount } = await db.get(`SELECT COUNT(*) c FROM feedbacks WHERE status = 'Pending'`);

  res.render('admin/list', {
    title: 'All Feedback',
    feedbacks,
    pendingCount,
    filters: { status, category, college, type, q }
  });
});

// =====================================================
// ADMIN FEEDBACK DETAIL / UPDATE
// =====================================================

app.get('/admin/feedbacks/:id', requireAuth, async (req, res) => {
  const fb = await db.get('SELECT * FROM feedbacks WHERE id = ?', [req.params.id]);
  if (!fb) {
    setFlash(req, 'error', 'Feedback entry not found.');
    return res.redirect('/admin/feedbacks');
  }
  const { c: pendingCount } = await db.get(`SELECT COUNT(*) c FROM feedbacks WHERE status = 'Pending'`);
  const attachments = await attachmentsFor(fb.id, '/admin/attachments/');
  res.render('admin/view', { title: `Ticket ${fb.ticket_no}`, fb, pendingCount, attachments });
});

// Admin-only download of a file sent with a feedback entry
app.get('/admin/attachments/:id', requireAuth, async (req, res) => {
  const a = await db.get('SELECT * FROM feedback_attachments WHERE id = ?', [req.params.id]);
  if (!a) return res.status(404).send('File not found.');
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return res.status(404).send('File not found.');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const inlineOk = INLINE_EXT.test(a.stored_name);
  if (req.query.download === '1' || !inlineOk) return res.download(file, a.original_name);
  res.setHeader('Content-Disposition', 'inline; filename="' + encodeURIComponent(a.original_name) + '"');
  res.sendFile(file);
});

app.post('/admin/feedbacks/:id/status', requireAuth, async (req, res) => {
  const { status, admin_notes } = req.body;
  if (!STATUSES.includes(status)) {
    setFlash(req, 'error', 'Please choose a valid status.');
    return res.redirect(`/admin/feedbacks/${req.params.id}`);
  }
  if (String(admin_notes || '').length > 2000) {
    setFlash(req, 'error', 'The response is too long (2000 characters max).');
    return res.redirect(`/admin/feedbacks/${req.params.id}`);
  }
  const r = await db.run(
    `UPDATE feedbacks SET status = ?, admin_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [status, String(admin_notes || '').trim() || null, req.params.id]
  );
  if (r && r.affectedRows === 0) {
    setFlash(req, 'error', 'Feedback entry not found.');
    return res.redirect('/admin/feedbacks');
  }
  setFlash(req, 'success', 'Changes saved. The student can now see the updated status and response.');
  res.redirect(`/admin/feedbacks/${req.params.id}`);
});

// =====================================================
// STUDENT RECORDS — shared helpers
// =====================================================
const CSPC_EMAIL_RE = /^[A-Za-z0-9._%+-]+@my\.cspc\.edu\.ph$/i;
const STUDENT_ID_RE = /^[A-Za-z0-9-]{3,20}$/;

// Tidy what was typed without changing its meaning: Unicode-normalise, trim,
// and collapse repeated spaces. Letters/punctuation are NOT altered, so the
// Full Name must still match the official record character for character.
const normName = (v) => String(v || '').normalize('NFC').replace(/\s+/g, ' ').trim();
const normSid = (v) => String(v || '').trim();
const normEmail = (v) => String(v || '').trim().toLowerCase();

// Validates the three identity fields. Returns { values, error, field }.
function validateIdentity(body) {
  const values = {
    full_name: normName(body.full_name),
    student_id: normSid(body.student_id),
    cspc_email: normEmail(body.cspc_email)
  };
  if (!values.full_name) return { values, error: 'Please enter the Full Name.', field: 'full_name' };
  if (values.full_name.length > 150) return { values, error: 'Full Name is too long (150 characters max).', field: 'full_name' };
  if (!values.student_id) return { values, error: 'Please enter the Student ID.', field: 'student_id' };
  if (!STUDENT_ID_RE.test(values.student_id)) return { values, error: 'Student ID may only contain letters, numbers and hyphens (3-20 characters).', field: 'student_id' };
  if (!values.cspc_email) return { values, error: 'Please enter the CSPC Email.', field: 'cspc_email' };
  if (values.cspc_email.length > 255 || !CSPC_EMAIL_RE.test(values.cspc_email)) {
    return { values, error: 'CSPC Email must be a valid @my.cspc.edu.ph address.', field: 'cspc_email' };
  }
  return { values, error: null, field: null };
}

const isDupKey = (e) => e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062);

// =====================================================
// STUDENT AUTH — login / register / logout
// =====================================================
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // keeps login timing similar for unknown emails

function carryOldInput(req, res) {
  res.locals.old = req.session.old || {};
  delete req.session.old;
}

app.get('/student/login', (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  carryOldInput(req, res);
  res.render('student/login', { title: 'Student Login' });
});

// Login only checks that the email *looks* like an email. Whether the account
// exists is decided below and always reported with the same generic message.
const LOGIN_EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/student/login', async (req, res) => {
  const email = normEmail(req.body.cspc_email);
  const password = req.body.password || '';
  req.session.old = { cspc_email: email };

  if (!email || email.length > 255 || !LOGIN_EMAIL_FORMAT_RE.test(email)) {
    setFlash(req, 'error', 'Enter your email.', 'cspc_email');
    return res.redirect('/student/login');
  }
  if (!password) {
    setFlash(req, 'error', 'Please enter your password.', 'password');
    return res.redirect('/student/login');
  }

  const key = 'student|' + loginKey(req, email);
  const lockMs = loginLockLeftMs(key);
  if (lockMs > 0) {
    const mins = Math.ceil(lockMs / 60000);
    setFlash(req, 'error', `Too many failed attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`, 'password');
    return res.redirect('/student/login');
  }

  const stu = await db.get(
    `SELECT s.*, r.status AS record_status
       FROM students s JOIN student_records r ON r.id = s.record_id
      WHERE s.cspc_email = ?`,
    [email]
  );
  const ok = bcrypt.compareSync(password, stu ? stu.password_hash : DUMMY_HASH);

  if (!stu || !ok) {
    const left = recordLoginFailure(key);
    // Exact, single message for a wrong email OR a wrong password.
    let msg = 'Invalid email or password.';
    if (left === 0) msg = `Too many failed attempts. Please try again in ${Math.ceil(LOGIN_LOCK_MS / 60000)} minutes.`;
    setFlash(req, 'error', msg, 'password');
    return res.redirect('/student/login');
  }
  if (stu.record_status !== 'Active') {
    setFlash(req, 'error', 'Your student record is currently inactive. Please contact the Office of Student Affairs and Services.', 'password');
    return res.redirect('/student/login');
  }

  loginAttempts.delete(key);
  await db.run('UPDATE students SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [stu.id]);
  delete req.session.old;
  req.session.student = { id: stu.id, full_name: stu.full_name, student_id: stu.student_id, email: stu.cspc_email };
  res.redirect('/student/dashboard');
});

app.get('/student/register', (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  carryOldInput(req, res);
  res.render('student/register', { title: 'Create an Account' });
});

app.post('/student/register', async (req, res) => {
  const v = {
    full_name: normName(req.body.full_name),
    student_id: normSid(req.body.student_id),
    cspc_email: normEmail(req.body.cspc_email)
  };
  const back = (type, text, field) => {
    req.session.old = { full_name: v.full_name, student_id: v.student_id, cspc_email: v.cspc_email };
    setFlash(req, type, text, field);
    return res.redirect('/student/register');
  };
  const password = req.body.password || '';

  if (!v.full_name) return back('error', 'Please enter your full name.', 'full_name');
  if (v.full_name.length > 150) return back('error', 'Full Name is too long (150 characters max).', 'full_name');
  if (!v.student_id) return back('error', 'Please enter your student ID.', 'student_id');
  if (!STUDENT_ID_RE.test(v.student_id)) return back('error', 'Student ID may only contain letters, numbers and hyphens (3-20 characters).', 'student_id');
  if (!v.cspc_email) return back('error', 'Please enter your email address.', 'cspc_email');
  if (v.cspc_email.length > 255 || !LOGIN_EMAIL_FORMAT_RE.test(v.cspc_email)) return back('error', 'Please enter a valid email address.', 'cspc_email');
  if (!CSPC_EMAIL_RE.test(v.cspc_email)) return back('error', 'Please use your CSPC email address (@my.cspc.edu.ph).', 'cspc_email');
  if (!password) return back('error', 'Please enter your password.', 'password');
  if (password.length < 8) return back('error', 'Password must be at least 8 characters.', 'password');
  if (password.length > 72) return back('error', 'Password is too long (72 characters max).', 'password');
  // The four password rules (the page checks the same ones live): length, lower + upper case, number, symbol.
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) return back('error', 'Password must contain both a lowercase and an uppercase letter.', 'password');
  if (!/\d/.test(password)) return back('error', 'Password must contain at least 1 number.', 'password');
  if (!/[^A-Za-z0-9\s]/.test(password)) return back('error', 'Password must contain at least 1 symbol.', 'password');
  if (!req.body.confirm_password) return back('error', 'Please confirm your password.', 'confirm_password');
  if (password !== req.body.confirm_password) return back('error', 'Passwords do not match.', 'confirm_password');
  if (req.body.terms_accepted !== 'on') return back('error', 'You must agree to the Terms and Conditions to register.', 'terms');

  // Throttle repeated failed matches from one device (stops guessing at records).
  const key = 'register|' + req.ip;
  const lockMs = loginLockLeftMs(key);
  if (lockMs > 0) {
    const mins = Math.ceil(lockMs / 60000);
    return back('error', `Too many failed registration attempts. Please try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }

  // 1) Validate against the admin's official Student Records — EXACT match on all three.
  const rec = await db.get('SELECT * FROM student_records WHERE student_id = ?', [v.student_id]);
  const exact = rec &&
    rec.student_id === v.student_id &&
    rec.full_name === v.full_name &&
    rec.cspc_email.toLowerCase() === v.cspc_email; // emails are not case-sensitive
  if (!exact) {
    recordLoginFailure(key);
    return back('error',
      'Registration failed. The Full Name, Student ID, and CSPC Email you entered do not exactly match any official student record. ' +
      'Please check your details and try again, or contact the Office of Student Affairs and Services.');
  }
  if (rec.status !== 'Active') {
    return back('error', 'Your student record is currently inactive, so you cannot register yet. Please contact the Office of Student Affairs and Services.');
  }

  // 2) Prevent duplicate registrations (same Student ID or CSPC Email).
  const dup = await db.get('SELECT id FROM students WHERE student_id = ? OR cspc_email = ? OR record_id = ?', [rec.student_id, rec.cspc_email, rec.id]);
  const dupMsg = 'An account has already been registered with this Student ID or email address. Please log in instead.';
  if (dup) return back('error', dupMsg);

  try {
    await db.run(
      'INSERT INTO students (record_id, full_name, student_id, cspc_email, password_hash) VALUES (?, ?, ?, ?, ?)',
      [rec.id, rec.full_name, rec.student_id, rec.cspc_email.toLowerCase(), bcrypt.hashSync(password, 10)]
    );
  } catch (e) {
    if (isDupKey(e)) return back('error', dupMsg); // two simultaneous submissions
    throw e;
  }

  loginAttempts.delete(key);
  req.session.old = { cspc_email: rec.cspc_email.toLowerCase() };
  setFlash(req, 'success', 'Account created successfully! You can now log in with your CSPC email and password.');
  res.redirect('/student/login');
});

// =====================================================
// STUDENT — FORGOT / RESET PASSWORD
// Same recovery process as the admin side (email -> emailed code/link ->
// verify code -> new password -> success), but it only ever touches the
// `students` table and its own session keys, so the two portals stay separate.
// =====================================================
const STUDENT_CODE_MAX_TRIES = 5;      // wrong codes allowed before the code is thrown away
const STUDENT_REQUEST_GAP_S = 60;      // minimum seconds between two emails for one account

const findStudentByEmail = (email) => db.get('SELECT * FROM students WHERE cspc_email = ?', [email]);

function maskEmail(email) {
  const [user = '', domain = ''] = String(email).split('@');
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(1, Math.min(user.length - 2, 6)))}@${domain}`;
}

// Seconds the UI should wait before offering "Resend code" again.
function studentResendCooldownLeft(req) {
  const last = req.session.stuLastResendAt || 0;
  return Math.max(0, Math.ceil(RESEND_COOLDOWN_S - (Date.now() - last) / 1000));
}

// Server-side throttle (works even if the visitor drops their cookies): the
// code's expiry tells us when it was issued.
function studentIssueWaitS(stu) {
  if (!stu.reset_token_expires) return 0;
  const issuedAt = new Date(String(stu.reset_token_expires).replace(' ', 'T') + 'Z').getTime() - RESET_TOKEN_TTL_MS;
  return Math.max(0, Math.ceil(STUDENT_REQUEST_GAP_S - (Date.now() - issuedAt) / 1000));
}

// New code + link token (replaces any earlier ones), then email them.
async function issueStudentResetCode(req, stu) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const code = String(crypto.randomInt(100000, 1000000));
  const expires = db.toSqlDate(new Date(Date.now() + RESET_TOKEN_TTL_MS));

  await db.run(
    `UPDATE students SET reset_token_hash = ?, reset_token_expires = ?, reset_attempts = 0 WHERE id = ?`,
    [`${hashToken(rawToken)}:${hashToken(code)}`, expires, stu.id]
  );

  const baseUrl = PUBLIC_URL || process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  await sendStudentPasswordResetEmail({
    to: stu.cspc_email,
    resetUrl: `${baseUrl}/student/reset-password/${rawToken}`,
    code,
    fullName: stu.full_name
  });
}

// One view, four steps: 'email' | 'code' | 'reset' | 'success'.
function renderRecovery(req, res, step, extra) {
  res.render('student/forgot-password', Object.assign({
    title: step === 'success' ? 'Password Reset Successful' : 'Forgot Password',
    step, codeError: false, codeMsg: '', digits: '', token: '',
    cooldown: 0, maskedEmail: ''
  }, extra || {}));
}

function renderCodeStep(req, res, extra) {
  renderRecovery(req, res, 'code', Object.assign({
    cooldown: studentResendCooldownLeft(req),
    maskedEmail: maskEmail(req.session.stuResetEmail || '')
  }, extra || {}));
}

async function findStudentByResetToken(token) {
  return db.get(
    `SELECT * FROM students WHERE reset_token_hash LIKE ? AND reset_token_expires > ?`,
    [`${hashToken(String(token))}:%`, db.toSqlDate()]
  );
}

// ---- Step 1: enter the registered email ----
app.get('/student/forgot-password', (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  renderRecovery(req, res, 'email');
});

// Also used by the no-JavaScript "Resend code" button (resend=1).
// Order: format check -> registered-account check -> email the code -> only then the
// Verification Code page. Any failure keeps the person on this page with an error.
const stuLookupHits = new Map(); // ip -> { count, first } : slows down e-mail guessing
function stuLookupThrottled(req) {
  const key = req.ip || 'x', now = Date.now();
  let rec = stuLookupHits.get(key);
  if (!rec || now - rec.first > 10 * 60 * 1000) rec = { count: 0, first: now };
  rec.count += 1;
  stuLookupHits.set(key, rec);
  return rec.count > 20;
}

app.post('/student/forgot-password', async (req, res) => {
  const isResend = req.body.resend === '1';
  const email = normEmail(isResend ? req.session.stuResetEmail : req.body.cspc_email);
  const fail = (msg) => { setFlash(req, 'error', msg, 'cspc_email'); return res.redirect('/student/forgot-password'); };

  try {
    if (!email) {
      return fail(isResend ? 'Your session has expired. Please enter your email address again.' : 'Please enter your email address.');
    }
    // Must be a complete @my.cspc.edu.ph address (same rule as registration).
    if (email.length > 255 || !CSPC_EMAIL_RE.test(email)) return fail('Please enter a valid email address.');
    if (isResend && studentResendCooldownLeft(req) > 0) return res.redirect('/student/verify-code');
    if (stuLookupThrottled(req)) return fail('Too many attempts. Please wait a few minutes and try again.');

    const stu = await findStudentByEmail(email);
    if (!stu) return fail('No account found with this email address.');

    // A code emailed in the last minute is still valid, so don't send another one.
    if (studentIssueWaitS(stu) === 0) await issueStudentResetCode(req, stu); // throws if the email can't be sent

    req.session.stuResetEmail = email;
    req.session.stuLastResendAt = Date.now();
    req.session.stuCodeTries = 0;
    res.redirect('/student/verify-code');
  } catch (err) {
    console.error('[student forgot-password]', err && err.code ? err.code : 'error'); // never log the code or link
    setFlash(req, 'error', 'We could not send the verification code. Please try again.');
    res.redirect('/student/forgot-password');
  }
});

// ---- Resend code (AJAX) ----
app.post('/student/resend-code', async (req, res) => {
  const email = req.session.stuResetEmail;
  if (!email) {
    return res.status(401).json({ ok: false, message: 'Your session has expired. Please request a new code.' });
  }
  const wait = studentResendCooldownLeft(req);
  if (wait > 0) return res.status(429).json({ ok: false, retryAfter: wait });

  try {
    const stu = await findStudentByEmail(email);
    if (stu) {
      const gap = studentIssueWaitS(stu);
      if (gap > 0) return res.status(429).json({ ok: false, retryAfter: gap });
      await issueStudentResetCode(req, stu);
    }
    req.session.stuLastResendAt = Date.now();
    req.session.stuCodeTries = 0;
    res.json({ ok: true, cooldown: RESEND_COOLDOWN_S });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, message: 'Something went wrong. Please try again.' });
  }
});

// ---- Step 2: enter the 6-digit code ----
app.get('/student/verify-code', (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  if (!req.session.stuResetEmail) return res.redirect('/student/forgot-password');
  renderCodeStep(req, res);
});

app.post('/student/reset-password/code/verify', async (req, res) => {
  const email = req.session.stuResetEmail || '';
  const code = String(req.body.code || '').trim();

  if (!email) {
    setFlash(req, 'error', 'Your session has expired. Please request a new code.', 'cspc_email');
    return res.redirect('/student/forgot-password');
  }

  const stu = await findStudentByEmail(email);
  const live = stu && stu.reset_token_hash && stu.reset_token_hash.includes(':') &&
    stu.reset_token_expires && stu.reset_token_expires > db.toSqlDate();

  if (live && /^\d{6}$/.test(code) && stu.reset_token_hash.split(':')[1] === hashToken(code)) {
    // Correct: swap in a fresh single-use link token (the code hash stays).
    const rawToken = crypto.randomBytes(32).toString('hex');
    await db.run(
      `UPDATE students SET reset_token_hash = ?, reset_attempts = 0 WHERE id = ?`,
      [`${hashToken(rawToken)}:${stu.reset_token_hash.split(':')[1]}`, stu.id]
    );
    req.session.stuCodeTries = 0;
    return res.redirect(`/student/reset-password/${rawToken}`);
  }

  // Wrong or expired: same message either way. After too many misses the code is discarded.
  if (live) {
    await db.run(`UPDATE students SET reset_attempts = reset_attempts + 1 WHERE id = ?`, [stu.id]);
    if (stu.reset_attempts + 1 >= STUDENT_CODE_MAX_TRIES) {
      await db.run(`UPDATE students SET reset_token_hash = NULL, reset_token_expires = NULL, reset_attempts = 0 WHERE id = ?`, [stu.id]);
    }
  }
  req.session.stuCodeTries = (req.session.stuCodeTries || 0) + 1;
  if (req.session.stuCodeTries >= STUDENT_CODE_MAX_TRIES) {
    delete req.session.stuResetEmail;
    setFlash(req, 'error', 'Too many incorrect attempts. Please request a new code.', 'cspc_email');
    return res.redirect('/student/forgot-password');
  }
  renderCodeStep(req, res, {
    codeError: true,
    codeMsg: 'The verification code you entered is incorrect or has expired.',
    digits: code.replace(/\D/g, '').slice(0, 6)
  });
});

// ---- Step 3: choose a new password (reached from the code step or the emailed link) ----
app.get('/student/reset-password/:token', async (req, res) => {
  if (req.session.student) return res.redirect('/student/dashboard');
  const stu = await findStudentByResetToken(req.params.token);
  if (!stu) {
    setFlash(req, 'error', 'This password reset link is invalid or has expired. Please request a new one.');
    return res.redirect('/student/forgot-password');
  }
  renderRecovery(req, res, 'reset', { token: req.params.token });
});

app.post('/student/reset-password/:token', async (req, res) => {
  const token = req.params.token;
  const stu = await findStudentByResetToken(token);
  if (!stu) {
    setFlash(req, 'error', 'This password reset link is invalid or has expired. Please request a new one.');
    return res.redirect('/student/forgot-password');
  }

  const password = req.body.password || '';
  const back = (text, field) => {
    setFlash(req, 'error', text, field);
    return res.redirect(`/student/reset-password/${token}`);
  };
  // Same password rules as registration.
  if (password.length < 8) return back('Password must be at least 8 characters long.', 'password');
  if (password.length > 72) return back('Password is too long (72 characters max).', 'password');
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) return back('Password must contain both a lowercase and an uppercase letter.', 'password');
  if (!/\d/.test(password)) return back('Password must contain at least 1 number.', 'password');
  if (!/[^A-Za-z0-9\s]/.test(password)) return back('Password must contain at least 1 symbol.', 'password');
  if (!req.body.confirm_password) return back('Please confirm your password.', 'confirm_password');
  if (password !== req.body.confirm_password) return back('Passwords do not match.', 'confirm_password');

  await db.run(
    `UPDATE students SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL, reset_attempts = 0 WHERE id = ?`,
    [bcrypt.hashSync(password, 10), stu.id]
  );
  // They just proved they own the account: lift any login lock for it.
  loginAttempts.delete('student|' + loginKey(req, stu.cspc_email));
  delete req.session.stuResetEmail;
  delete req.session.stuLastResendAt;
  delete req.session.stuCodeTries;

  renderRecovery(req, res, 'success');
});

app.post('/student/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/student/login'));
});

// =====================================================
// STUDENT DASHBOARD (logged-in students only; every query is scoped to their own account)
// =====================================================
const requireStudent = wrap(async function requireStudent(req, res, next) {
  const sess = req.session.student;
  if (!sess) {
    setFlash(req, 'error', 'Please log in to continue.');
    return res.redirect('/student/login');
  }
  // Re-check the account on every request so a deactivated record loses access immediately.
  const row = await db.get(
    `SELECT s.id, s.full_name, s.student_id, s.cspc_email, s.avatar_file, s.profile_updated_at, r.course, r.status AS record_status
       FROM students s JOIN student_records r ON r.id = s.record_id WHERE s.id = ?`,
    [sess.id]
  );
  if (!row || row.record_status !== 'Active') {
    delete req.session.student;
    setFlash(req, 'error', 'Your student account is no longer active. Please contact the Office of Student Affairs and Services.');
    return res.redirect('/student/login');
  }
  const me = { id: row.id, full_name: row.full_name, student_id: row.student_id, email: row.cspc_email };
  req.session.student = me;
  // View-only extras for the navbar (kept out of the session): profile picture URL + program.
  res.locals.student = Object.assign({}, me, {
    avatar_url: row.avatar_file ? '/student/avatar?v=' + String(row.profile_updated_at || '1').replace(/\D/g, '') : '',
    course: row.course || ''
  });

  // Bell: the latest updates (a response or a status change) on this student's own tickets.
  const updates = await db.all(
    `SELECT id, ticket_no, subject, status, admin_notes, updated_at FROM feedbacks
      WHERE student_account_id = ? AND (status <> 'Pending' OR (admin_notes IS NOT NULL AND admin_notes <> ''))
      ORDER BY updated_at DESC, id DESC LIMIT 5`,
    [me.id]
  );
  res.locals.sdNotif = updates.map((u) => ({ id: u.id, ticket_no: u.ticket_no, subject: u.subject, text: responseView(u).label, ago: timeAgo(u.updated_at) }));
  next();
});

// Student-facing wording for a status (the admin's "In Review" reads "Under Review" here).
function statusView(st) {
  switch (st) {
    case 'In Review': return { label: 'Under Review', key: 'investigating' };
    case 'Resolved': return { label: 'Resolved', key: 'resolved' };
    case 'Closed': return { label: 'Resolved', key: 'resolved' };
    default: return { label: 'Pending', key: 'pending' };
  }
}

// Response state of a ticket: Responded (admin replied / resolved), Notified (under review), Categorized (received).
function responseView(fb) {
  const hasNote = Boolean(fb.admin_notes && String(fb.admin_notes).trim());
  if (hasNote || fb.status === 'Resolved' || fb.status === 'Closed') return { label: 'Responded', key: 'responded' };
  if (fb.status === 'In Review') return { label: 'Under Review', key: 'notified' };
  return { label: 'Pending', key: 'categorized' };
}

const MANILA_DATE = { timeZone: 'Asia/Manila' };
function sqlToDate(sqlDate) {
  const t = Date.parse(String(sqlDate).replace(' ', 'T') + 'Z');
  return isNaN(t) ? null : new Date(t);
}
const fmtLong = (d) => { const x = sqlToDate(d); return x ? x.toLocaleDateString('en-US', { ...MANILA_DATE, month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
const fmtNumeric = (d) => { const x = sqlToDate(d); return x ? x.toLocaleDateString('en-US', { ...MANILA_DATE, month: '2-digit', day: '2-digit', year: 'numeric' }) : ''; };
const fmtTime = (d) => { const x = sqlToDate(d); return x ? x.toLocaleTimeString('en-US', { ...MANILA_DATE, hour: 'numeric', minute: '2-digit', hour12: true }) : ''; };
const fmtDot = (d) => { const a = fmtLong(d), b = fmtTime(d); return a ? `${a} \u00b7 ${b}` : ''; };
const fmtDateTime = (d) => { const a = fmtLong(d), b = fmtTime(d); return a ? `${a}, ${b}` : ''; };

// Adds the display fields the student pages need (department = the college/department chosen on the form).
function decorate(fb) {
  const sv = statusView(fb.status);
  const rv = responseView(fb);
  return {
    ...fb,
    statusLabel: sv.label, statusKey: sv.key,
    respLabel: rv.label, respKey: rv.key,
    dept: fb.college,
    dateLong: fmtLong(fb.created_at),
    dateNumeric: fmtNumeric(fb.created_at),
    timeShort: fmtTime(fb.created_at),
    dateTimeLong: fmtDateTime(fb.created_at),
    dateDot: fmtDot(fb.created_at),
    updatedDot: fmtDot(fb.updated_at || fb.created_at),
    updatedDateTime: fmtDateTime(fb.updated_at || fb.created_at)
  };
}

const DASH_COLS = 'id, ticket_no, subject, college, category, feedback_type, status, admin_notes, created_at, updated_at';

// Progress of a ticket: Submitted -> Pending -> Under Review -> Resolved, driven by the status stored in the database.
// (A legacy "Closed" status is treated as Resolved.)
function buildProgress(fb) {
  const idx = ({ 'Pending': 1, 'In Review': 2, 'Resolved': 3, 'Closed': 3 })[fb.status] ?? 1;
  const finished = idx === 3;
  const base = [
    { label: 'Submitted', desc: 'Your feedback was received successfully.' },
    { label: 'Pending', desc: 'Waiting to be picked up by the department.' },
    { label: 'Under Review', desc: 'The concerned office is reviewing your submission.' },
    { label: 'Resolved', desc: 'Your concern has been resolved.' }
  ];
  const steps = base.map((s, i) => {
    const state = finished ? 'done' : (i < idx ? 'done' : (i === idx ? 'current' : 'todo'));
    let when;
    if (state === 'todo') when = 'Waiting';
    else if (state === 'current') when = 'In progress';
    else if (i === 0) when = fmtDot(fb.created_at);
    else if (i === 3) when = fmtDot(fb.updated_at || fb.created_at);
    else when = 'Completed';
    return { ...s, state, when };
  });
  const percent = ({ 'Pending': 33, 'In Review': 66, 'Resolved': 100, 'Closed': 100 })[fb.status] ?? 33;
  return { idx, percent, steps };
}

// Activity log built from what the database actually holds (submission time, latest status, admin response).
function buildTimeline(fb) {
  const ev = [{ kind: 'submitted', title: 'Ticket submitted', text: `Ticket ${fb.ticket_no} was received and sent to ${fb.college}.`, when: fmtDateTime(fb.created_at) }];
  if (fb.status !== 'Pending') {
    const text = {
      'In Review': 'The department is now reviewing your concern.',
      'Resolved': 'Your concern has been marked as resolved.',
      'Closed': 'Your concern has been marked as resolved.'
    }[fb.status] || '';
    ev.push({ kind: 'status', title: `Status updated to ${statusView(fb.status).label}`, text, when: fmtDateTime(fb.updated_at) });
  }
  if (fb.admin_notes && String(fb.admin_notes).trim()) {
    ev.push({ kind: 'response', title: 'Administrator response', text: String(fb.admin_notes).trim(), when: fmtDateTime(fb.updated_at) });
  }
  return ev.reverse(); // newest first
}

app.get('/student/home', (req, res) => res.redirect('/student/dashboard'));

// ---------- File-type previews on the dashboard cards ----------
// The type comes from the real file extension first, then the MIME type saved with the upload.
const PREVIEW_ORDER = ['image', 'video', 'pdf', 'word', 'other'];
const PREVIEW_LABEL = { image: ['image', 'images'], video: ['video', 'videos'], pdf: ['PDF', 'PDFs'], word: ['Word document', 'Word documents'], other: ['file', 'files'] };
function previewKindOf(name, mime) {
  const ext = path.extname(String(name || '')).toLowerCase().replace('.', '');
  const m = String(mime || '').toLowerCase();
  if (BROWSER_IMAGE_EXTS.includes(ext)) return 'image';
  if (BROWSER_VIDEO_EXTS.includes(ext)) return 'video';
  if (ext === 'pdf' || (!ext && m === 'application/pdf')) return 'pdf';
  if (['doc', 'docx', 'dot', 'dotx', 'docm'].includes(ext) || (!ext && /msword|wordprocessingml/.test(m))) return 'word';
  return 'other';
}
function previewFile(f) {
  const kind = previewKindOf(f.original_name, f.mime_type);
  const ext = (path.extname(f.original_name || '').replace('.', '') || (kind === 'other' ? 'file' : kind)).toUpperCase().slice(0, 5);
  return { id: f.id, kind, name: f.original_name, ext, size: fmtBytes(f.size_bytes), url: '/student/attachments/' + f.id };
}
function previewSummary(list) {
  if (!list.length) return '';
  const kinds = [...new Set(list.map((p) => p.kind))];
  if (kinds.length === 1) {
    const [one, many] = PREVIEW_LABEL[kinds[0]];
    return list.length === 1 ? `${list[0].ext} \u00b7 ${list[0].size}` : `${list.length} ${many}`;
  }
  return `${list.length} attachments`;
}

app.get('/student/dashboard', requireStudent, async (req, res) => {
  const me = res.locals.student;
  const recent = (await db.all(
    `SELECT ${DASH_COLS} FROM feedbacks WHERE student_account_id = ? ORDER BY created_at DESC, id DESC LIMIT 10`, [me.id]
  )).map(decorate);
  const cards = recent.slice(0, 3);
  if (cards.length) {
    const files = await db.all(
      `SELECT id, feedback_id, original_name, mime_type, size_bytes FROM feedback_attachments WHERE feedback_id IN (${cards.map(() => '?').join(',')}) ORDER BY id`,
      cards.map((c) => c.id)
    );
    cards.forEach((c) => {
      const previews = files
        .filter((f) => f.feedback_id === c.id)
        .map(previewFile)
        .sort((a, b) => a.id - b.id);               // upload order: first inserted file first
      c.previewTotal = previews.length;
      c.previews = previews.slice(0, 1);          // card shows only the first uploaded file
      c.previewMore = Math.max(0, previews.length - 1);
      c.previewSummary = previewSummary(previews);
    });
  }
  const activeRow = await db.get(
    "SELECT COUNT(*) AS n FROM feedbacks WHERE student_account_id = ? AND status NOT IN ('Resolved','Closed')", [me.id]
  );
  const activeCount = Number(activeRow && activeRow.n) || 0;
  res.render('student/dashboard', {
    title: 'Dashboard',
    sdActive: 'dashboard',
    firstName: me.full_name.split(' ')[0],
    activeCount,
    cards,
    recent
  });
});

const SUB_PAGE_SIZE = 10;
// Shared WHERE builder for the submissions list and the tracker (always scoped to the student's own account).
function studentFilter(me, query) {
  const tab = ['pending', 'investigating', 'resolved'].includes(query.status) ? query.status : 'all';
  const q = String(query.q || '').trim().slice(0, 100);
  let where = 'WHERE student_account_id = ?';
  const params = [me.id];
  if (tab === 'pending') where += " AND status = 'Pending'";
  if (tab === 'investigating') where += " AND status = 'In Review'";
  if (tab === 'resolved') where += " AND status IN ('Resolved','Closed')";
  if (q) {
    where += ' AND (ticket_no LIKE ? OR subject LIKE ? OR category LIKE ? OR college LIKE ?)';
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like, like, like);
  }
  return { tab, q, where, params };
}

app.get('/student/submissions', requireStudent, async (req, res) => {
  const me = res.locals.student;
  const { tab, q, where, params } = studentFilter(me, req.query);
  const { c: total } = await db.get(`SELECT COUNT(*) c FROM feedbacks ${where}`, params);
  const pages = Math.max(1, Math.ceil(total / SUB_PAGE_SIZE));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
  const rows = (await db.all(
    `SELECT ${DASH_COLS} FROM feedbacks ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, SUB_PAGE_SIZE, (page - 1) * SUB_PAGE_SIZE]
  )).map(decorate);

  res.render('student/submissions', {
    title: 'My Submissions', sdActive: 'submissions',
    rows, total, page, pages, pageSize: SUB_PAGE_SIZE, tab, q
  });
});

// Old ticket-detail address: the tracker now shows the full ticket.
app.get('/student/submissions/:id', requireStudent, (req, res) => {
  res.redirect('/student/track?ticket=' + encodeURIComponent(parseInt(req.params.id, 10) || 0));
});


// ---------- Attachments shown on Track Status ----------
function attKind(name) {
  const ext = path.extname(String(name || '')).slice(1).toLowerCase();
  if (BROWSER_IMAGE_EXTS.includes(ext)) return 'image';
  if (BROWSER_VIDEO_EXTS.includes(ext)) return 'video';
  if (ext === 'pdf') return 'pdf';
  return 'doc'; // Word files and formats a browser cannot preview: shown as a file card with Download
}
function attTypeLabel(name) {
  const ext = path.extname(String(name || '')).slice(1).toLowerCase();
  if (IMAGE_EXTS.includes(ext)) return 'Image';
  if (VIDEO_EXTS.includes(ext)) return 'Video';
  if (DOC_EXTS.includes(ext)) return 'Document';
  return 'File';
}
function fmtBytes(b) {
  b = Number(b) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
  return (b / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB';
}
async function attachmentsFor(feedbackId, base) {
  base = base || '/student/attachments/';
  const rows = await db.all('SELECT id, original_name, size_bytes FROM feedback_attachments WHERE feedback_id = ? ORDER BY id', [feedbackId]);
  return rows.map((a) => {
    const kind = attKind(a.original_name);
    return {
      id: a.id,
      name: a.original_name,
      kind,
      typeLabel: attTypeLabel(a.original_name),
      ext: (path.extname(a.original_name).replace('.', '') || 'file').toUpperCase().slice(0, 5),
      sizeLabel: fmtBytes(a.size_bytes),
      url: base + a.id
    };
  });
}

// A student can only open files that belong to their own tickets.
app.get('/student/attachments/:id', requireStudent, async (req, res) => {
  const a = await db.get(
    `SELECT a.* FROM feedback_attachments a
       JOIN feedbacks f ON f.id = a.feedback_id
      WHERE a.id = ? AND f.student_account_id = ?`, [parseInt(req.params.id, 10) || 0, res.locals.student.id]
  );
  if (!a) return res.status(404).send('File not found.');
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) return res.status(404).send('File not found.');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const inlineOk = INLINE_EXT.test(a.stored_name);
  if (req.query.download === '1' || !inlineOk) return res.download(file, a.original_name);
  res.setHeader('Content-Disposition', 'inline; filename="' + encodeURIComponent(a.original_name) + '"');
  res.sendFile(file); // supports Range requests, so videos can seek
});

// Confirmation page shown right after a feedback is saved.
app.get('/student/success/:ticket', requireStudent, async (req, res) => {
  const me = res.locals.student;
  const fb = await db.get('SELECT * FROM feedbacks WHERE ticket_no = ?', [req.params.ticket]);
  // Only the owner (or the session that just submitted it, for anonymous tickets) may see it.
  const allowed = fb && (fb.student_account_id === me.id || req.session.lastTicket === fb.ticket_no);
  if (!allowed) return res.redirect('/student/dashboard');
  const v = decorate(fb);
  res.render('success', { title: 'Submitted', sdActive: 'submit', fb, submittedAt: v.dateDot });
});

// Track Status: the student's own tickets, their progress, and administrator updates.
app.get('/student/track', requireStudent, async (req, res) => {
  const me = res.locals.student;
  const { tab, q, where, params } = studentFilter(me, req.query);

  const c = await db.get(
    `SELECT COUNT(*) AS total,
            SUM(status = 'Pending') AS pending,
            SUM(status = 'In Review') AS investigating,
            SUM(status IN ('Resolved','Closed')) AS resolved
       FROM feedbacks WHERE student_account_id = ?`, [me.id]
  );
  const counts = { total: Number(c.total) || 0, pending: Number(c.pending) || 0, investigating: Number(c.investigating) || 0, resolved: Number(c.resolved) || 0 };

  const list = (await db.all(
    `SELECT ${DASH_COLS} FROM feedbacks ${where} ORDER BY updated_at DESC, id DESC LIMIT 50`, params
  )).map((f) => ({ ...decorate(f), progress: buildProgress(f) }));

  const want = String(req.query.ticket || '').trim().slice(0, 60);
  let selRow = null;
  if (want) selRow = await db.get('SELECT * FROM feedbacks WHERE student_account_id = ? AND (id = ? OR ticket_no = ?)', [me.id, parseInt(want, 10) || 0, want]);
  const notFound = Boolean(want && !selRow);
  if (!selRow && list.length) selRow = await db.get('SELECT * FROM feedbacks WHERE id = ? AND student_account_id = ?', [list[0].id, me.id]);

  let sel = null;
  if (selRow) {
    sel = { ...decorate(selRow), progress: buildProgress(selRow), timeline: buildTimeline(selRow) };
  }
  const attachments = sel ? await attachmentsFor(sel.id) : [];
  res.render('student/track', {
    title: 'Track Status', sdActive: 'track',
    counts, list, sel, tab, q, notFound, want, attachments
  });
});

// The existing feedback form, opened inside the student portal (identity pre-filled).
app.get('/student/submit', requireStudent, async (req, res) => {
  let recent = [];
  try {
    recent = (await db.all(`SELECT feedback_type, status, created_at FROM feedbacks ORDER BY created_at DESC, id DESC LIMIT 3`))
      .map((r) => {
        const v = STATUS_VIEW[r.status] || STATUS_VIEW['Pending'];
        return { title: `${r.feedback_type} submitted`, kind: v.kind, label: v.label, ago: timeAgo(r.created_at) };
      });
  } catch (err) { console.error(err); }
  const college = COLLEGES.includes(req.query.college) ? req.query.college : '';
  const submitToken = crypto.randomBytes(16).toString('hex');
  req.session.submitTokens = (req.session.submitTokens || []).slice(-9).concat(submitToken);
  res.render('index', { title: 'Submit Feedback', recent, studentMode: true, sdActive: 'submit', presetCollege: college, submitToken });
});

// =====================================================
// STUDENT — MY PROFILE
// Always read/written by the logged-in student's own id (taken from the session, never from the
// request). Name, ID, course, year, section and email are school-verified and read-only here;
// only the contact number can be changed.
// =====================================================

// "+63 917 123 4567" / "09171234567" / "0917-123-4567"  ->  "0917 123 4567". Returns null if invalid.
function formatPhMobile(raw) {
  let d = String(raw || '').replace(/[\s\-().]/g, '');
  if (d.startsWith('+63')) d = '0' + d.slice(3);
  else if (d.startsWith('63') && d.length === 12) d = '0' + d.slice(2);
  if (!/^09\d{9}$/.test(d)) return null;
  return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
}

// Splits a stored full name into first / middle / last. "Maria Vera Mae O. Satuito" -> first "Maria Vera Mae",
// middle "O.", last "Satuito". Without a middle initial the middle name stays blank for the student to add.
function splitName(full) {
  const t = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (t.length <= 1) return { first: t[0] || '', middle: '', last: '' };
  const last = t.pop();
  let middle = '';
  if (t.length > 1 && /^[A-Za-z]\.?$/.test(t[t.length - 1])) middle = t.pop();
  return { first: t.join(' '), middle, last };
}
const initialsOf = (first, last, full) => {
  const f = (first || String(full || 'S').trim().split(/\s+/)[0] || 'S')[0];
  const l = last ? last[0] : '';
  return (f + l).toUpperCase();
};

async function loadProfile(studentId) {
  const r = await db.get(
    `SELECT s.id, s.full_name, s.first_name, s.middle_name, s.last_name, s.avatar_file, s.profile_updated_at,
            s.student_id, s.cspc_email, s.contact_number, r.course, r.year_level, r.section
       FROM students s JOIN student_records r ON r.id = s.record_id WHERE s.id = ?`,
    [studentId]
  );
  if (!r) return null;
  const parts = (r.first_name || r.last_name)
    ? { first: r.first_name || '', middle: r.middle_name || '', last: r.last_name || '' }
    : splitName(r.full_name);
  return {
    fullName: r.full_name,
    firstName: parts.first, middleName: parts.middle, lastName: parts.last,
    initials: initialsOf(parts.first, parts.last, r.full_name),
    avatarUrl: r.avatar_file ? '/student/avatar?v=' + String(r.profile_updated_at || '1').replace(/\D/g, '') : '',
    studentId: r.student_id,
    email: r.cspc_email,
    course: r.course || '',
    yearLevel: r.year_level || '',
    section: r.section || '',
    contact: r.contact_number || ''
  };
}

app.get('/student/profile', requireStudent, async (req, res) => {
  const profile = await loadProfile(res.locals.student.id);
  if (!profile) return res.redirect('/student/dashboard');
  res.render('student/profile', {
    title: 'My Profile', sdActive: 'profile',
    profile
  });
});

// ---------- Profile picture ----------
// Stored privately under /uploads/avatars and served only through the logged-in student's own session.
const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const MAX_AVATAR_MB = 10;
const AVATAR_EXT = new RegExp('\\.(' + BROWSER_IMAGE_EXTS.join('|') + ')$', 'i');   // any image a browser can display
const avatarUploader = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, AVATAR_DIR),
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(file.originalname || '').toLowerCase())
  }),
  limits: { files: 1, fields: 10, fileSize: MAX_AVATAR_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!AVATAR_EXT.test(file.originalname || '')) { req.badAvatar = true; return cb(null, false); }
    cb(null, true);
  }
}).single('avatar');

app.get('/student/avatar', requireStudent, async (req, res) => {
  const row = await db.get('SELECT avatar_file FROM students WHERE id = ?', [res.locals.student.id]);
  if (!row || !row.avatar_file) return res.status(404).end();
  const file = path.join(AVATAR_DIR, path.basename(row.avatar_file));
  if (!fs.existsSync(file)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=31536000, immutable');   // the ?v= in the URL changes on every new upload
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(path.extname(file));
  res.sendFile(file);
});

// Accepts multipart/form-data (profile fields + optional "avatar" file). The student id always comes from the session.
app.post('/student/profile', requireStudent, (req, res, next) => {
  if (!req.is('multipart/form-data')) return res.status(415).json({ ok: false, error: 'Unsupported request.' });
  avatarUploader(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'Profile picture must be ' + MAX_AVATAR_MB + ' MB or smaller.' : 'Your photo could not be uploaded.';
      return res.status(400).json({ ok: false, field: 'avatar', error: msg });
    }
    next();
  });
}, async (req, res) => {
  const me = res.locals.student;
  const body = req.body || {};
  const cleanup = () => { if (req.file) fs.unlink(req.file.path, () => {}); };
  const fail = (field, error) => { cleanup(); return res.status(400).json({ ok: false, field, error }); };

  // Anything else in the body (ID, course, year, section, email...) is ignored on purpose.
  // Names come from the school record and are locked: only the photo and contact number can be changed here.
  const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim();
  if (req.badAvatar) return fail('avatar', 'Please choose a valid image file.');

  const rawContact = clean(body.contact);
  if (!rawContact) return fail('contact', 'Contact number is required.');
  if (rawContact.length > 30) return fail('contact', 'Contact number is too long.');
  const contact = formatPhMobile(rawContact);
  if (!contact) return fail('contact', 'Enter a valid mobile number, e.g. 0917 123 4567.');

  // Confirm the file's real contents match its image extension (a renamed file is rejected).
  if (req.file && !sniffOk(req.file.path, req.file.filename)) return fail('avatar', 'That file is not a valid image.');

  const old = await db.get('SELECT avatar_file FROM students WHERE id = ?', [me.id]);
  await db.run(
    `UPDATE students SET contact_number = ?,
            avatar_file = COALESCE(?, avatar_file), profile_updated_at = UTC_TIMESTAMP() WHERE id = ?`,
    [contact, req.file ? req.file.filename : null, me.id]
  );
  if (req.file && old && old.avatar_file) fs.unlink(path.join(AVATAR_DIR, path.basename(old.avatar_file)), () => {});

  req.session.student = Object.assign({}, req.session.student, { full_name: me.full_name });
  const profile = await loadProfile(me.id);
  res.json({ ok: true, message: 'Your profile was updated successfully.', profile });
});

app.post('/student/profile/password', requireStudent, async (req, res) => {
  if (!req.is('application/json')) return res.status(415).json({ ok: false, error: 'Unsupported request.' });
  const me = res.locals.student;
  const { current_password = '', password = '', confirm_password = '' } = req.body || {};
  const fail = (field, error, code = 400) => res.status(code).json({ ok: false, field, error });

  const key = 'pwchange|' + me.id;
  const lockMs = loginLockLeftMs(key);
  if (lockMs > 0) return fail('current_password', `Too many failed attempts. Please try again in ${Math.ceil(lockMs / 60000)} minute${Math.ceil(lockMs / 60000) === 1 ? '' : 's'}.`, 429);

  if (!current_password) return fail('current_password', 'Please enter your current password.');
  const row = await db.get('SELECT password_hash FROM students WHERE id = ?', [me.id]);
  if (!row || !bcrypt.compareSync(String(current_password), row.password_hash)) {
    const left = recordLoginFailure(key);
    return fail('current_password', left === 0 ? `Too many failed attempts. Please try again in ${Math.ceil(LOGIN_LOCK_MS / 60000)} minutes.` : 'Your current password is incorrect.');
  }
  // Same password rules as registration / reset.
  const pw = String(password);
  if (pw.length < 8) return fail('password', 'Password must be at least 8 characters long.');
  if (pw.length > 72) return fail('password', 'Password is too long (72 characters max).');
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw)) return fail('password', 'Password must contain both a lowercase and an uppercase letter.');
  if (!/\d/.test(pw)) return fail('password', 'Password must contain at least 1 number.');
  if (!/[^A-Za-z0-9\s]/.test(pw)) return fail('password', 'Password must contain at least 1 symbol.');
  if (pw === String(current_password)) return fail('password', 'Your new password must be different from the current one.');
  if (!confirm_password) return fail('confirm_password', 'Please confirm your new password.');
  if (pw !== String(confirm_password)) return fail('confirm_password', 'Passwords do not match.');

  await db.run(
    'UPDATE students SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL, reset_attempts = 0 WHERE id = ?',
    [bcrypt.hashSync(pw, 10), me.id]
  );
  loginAttempts.delete(key);
  res.json({ ok: true, message: 'Your password was changed successfully.' });
});

// =====================================================
// ADMIN — STUDENT RECORDS MANAGEMENT
// =====================================================
const STUDENT_PAGE_SIZE = 25;

app.get('/admin/students', requireAuth, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const status = ['Active', 'Inactive'].includes(req.query.status) ? req.query.status : '';
  const reg = ['yes', 'no'].includes(req.query.reg) ? req.query.reg : '';

  let where = 'WHERE 1=1';
  const params = [];
  if (q) {
    where += ' AND (r.full_name LIKE ? OR r.student_id LIKE ? OR r.cspc_email LIKE ?)';
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like, like);
  }
  if (status) { where += ' AND r.status = ?'; params.push(status); }
  if (reg === 'yes') where += ' AND s.id IS NOT NULL';
  if (reg === 'no') where += ' AND s.id IS NULL';

  const from = 'FROM student_records r LEFT JOIN students s ON s.record_id = r.id';
  const { c: total } = await db.get(`SELECT COUNT(*) c ${from} ${where}`, params);
  const pages = Math.max(1, Math.ceil(total / STUDENT_PAGE_SIZE));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);

  const records = await db.all(
    `SELECT r.*, s.id AS account_id, s.created_at AS registered_at
       ${from} ${where}
      ORDER BY r.full_name ASC, r.id ASC
      LIMIT ? OFFSET ?`,
    [...params, STUDENT_PAGE_SIZE, (page - 1) * STUDENT_PAGE_SIZE]
  );

  const stats = await db.get(
    `SELECT COUNT(*) AS total,
            SUM(r.status = 'Active') AS active,
            SUM(s.id IS NOT NULL) AS registered
       ${from}`
  );

  const form = req.session.studentForm || null; // re-open the dialog after a validation error
  delete req.session.studentForm;

  res.render('admin/students', {
    title: 'Student Records',
    records, total, page, pages,
    pageSize: STUDENT_PAGE_SIZE,
    filters: { q, status, reg },
    stats: { total: Number(stats.total) || 0, active: Number(stats.active) || 0, registered: Number(stats.registered) || 0 },
    form,
    fmtDate: (d) => (d ? fmtManila(d) : '')
  });
});

// Course / year level / section (shown read-only on the student's My Profile). All optional.
function validateAcademic(body) {
  const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max + 1);
  const values = { course: clean(body.course, 150), year_level: clean(body.year_level, 30), section: clean(body.section, 30) };
  if (values.course.length > 150) return { values, error: 'Course / Program is too long (150 characters max).', field: 'course' };
  if (values.section.length > 30) return { values, error: 'Section is too long (30 characters max).', field: 'section' };
  if (values.year_level) {
    // Accept "3", "3rd", "3rd year", "3RD YEAR" ... and store it as "3rd Year".
    const m = values.year_level.match(/^([1-6])\s*(?:st|nd|rd|th)?\s*(?:year)?$/i);
    if (!m) return { values, error: 'Year Level must be 1st to 6th Year (e.g. 3rd Year).', field: 'year_level' };
    const n = Number(m[1]);
    values.year_level = `${n}${['th', 'st', 'nd', 'rd'][n] || 'th'} Year`;
  }
  return { values, error: null, field: null };
}

function studentFormFail(req, res, mode, id, values, text, field) {
  req.session.studentForm = { mode, id: id || null, values, field: field || null };
  setFlash(req, 'error', text);
  return res.redirect('/admin/students');
}

app.post('/admin/students', requireAuth, async (req, res) => {
  const { values: v, error, field } = validateIdentity(req.body);
  const acad = validateAcademic(req.body);
  Object.assign(v, acad.values);
  if (error) return studentFormFail(req, res, 'add', null, v, error, field);
  if (acad.error) return studentFormFail(req, res, 'add', null, v, acad.error, acad.field);

  const dup = await db.get('SELECT student_id, cspc_email FROM student_records WHERE student_id = ? OR cspc_email = ?', [v.student_id, v.cspc_email]);
  if (dup) {
    const what = dup.student_id === v.student_id ? `Student ID ${v.student_id}` : `CSPC Email ${v.cspc_email}`;
    return studentFormFail(req, res, 'add', null, v, `A student record with ${what} already exists.`);
  }
  try {
    await db.run('INSERT INTO student_records (full_name, student_id, cspc_email, status, course, year_level, section) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [v.full_name, v.student_id, v.cspc_email, 'Active', v.course || null, v.year_level || null, v.section || null]);
  } catch (e) {
    if (isDupKey(e)) return studentFormFail(req, res, 'add', null, v, 'A student record with that Student ID or CSPC Email already exists.');
    throw e;
  }
  setFlash(req, 'success', `Student record added: ${v.full_name} (${v.student_id}).`);
  res.redirect('/admin/students');
});

app.post('/admin/students/:id/edit', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = await db.get('SELECT * FROM student_records WHERE id = ?', [id]);
  if (!rec) { setFlash(req, 'error', 'Student record not found.'); return res.redirect('/admin/students'); }

  const { values: v, error, field } = validateIdentity(req.body);
  const acad = validateAcademic(req.body);
  Object.assign(v, acad.values);
  if (error) return studentFormFail(req, res, 'edit', id, v, error, field);
  if (acad.error) return studentFormFail(req, res, 'edit', id, v, acad.error, acad.field);

  const dup = await db.get('SELECT student_id, cspc_email FROM student_records WHERE (student_id = ? OR cspc_email = ?) AND id <> ?', [v.student_id, v.cspc_email, id]);
  if (dup) {
    const what = dup.student_id === v.student_id ? `Student ID ${v.student_id}` : `CSPC Email ${v.cspc_email}`;
    return studentFormFail(req, res, 'edit', id, v, `Another student record already uses ${what}.`);
  }

  // Keep the record and any registered account in step, all or nothing.
  const conn = await db.pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('UPDATE student_records SET full_name = ?, student_id = ?, cspc_email = ?, course = ?, year_level = ?, section = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?',
      [v.full_name, v.student_id, v.cspc_email, v.course || null, v.year_level || null, v.section || null, id]);
    await conn.query('UPDATE students SET full_name = ?, first_name = NULL, middle_name = NULL, last_name = NULL, student_id = ?, cspc_email = ? WHERE record_id = ?',
      [v.full_name, v.student_id, v.cspc_email, id]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    if (isDupKey(e)) return studentFormFail(req, res, 'edit', id, v, 'That Student ID or CSPC Email is already in use.');
    throw e;
  } finally {
    conn.release();
  }
  setFlash(req, 'success', 'Student record updated.');
  res.redirect('/admin/students');
});

app.post('/admin/students/:id/status', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const rec = await db.get('SELECT * FROM student_records WHERE id = ?', [id]);
  if (!rec) { setFlash(req, 'error', 'Student record not found.'); return res.redirect('/admin/students'); }
  const next = rec.status === 'Active' ? 'Inactive' : 'Active';
  await db.run('UPDATE student_records SET status = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?', [next, id]);
  setFlash(req, 'success', `${rec.full_name} is now ${next}.${next === 'Inactive' ? ' They can no longer register or log in.' : ''}`);
  res.redirect('/admin/students');
});

// =====================================================
// 404
// =====================================================
app.use((req, res) => {
  res.status(404).render('404', { title: 'Not Found' });
});

// Any error thrown in a route ends up here instead of hanging the request.
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).send('Something went wrong. Please try again.');
});

initDb().then(() => {
  const server = app.listen(PORT, () => {
    console.log(`CSPC Feedback System listening on port ${PORT}`);
  });
  // Allow slow connections to finish uploading up to 5 x 30 MB.
  server.requestTimeout = 0;
  server.headersTimeout = 65 * 1000;
  server.timeout = 0;
}).catch((err) => {
  console.error('Startup failed:', err.message);
  process.exit(1);
});
