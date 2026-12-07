// Reads an .xlsx or .csv Student Database export into clean rows.
const ExcelJS = require('exceljs');

const ALIASES = {
  student_id: ['student id', 'studentid', 'id number', 'id no', 'student no', 'student number', 'id'],
  full_name: ['full name', 'name', 'student name', 'fullname'],
  last_name: ['last name', 'surname', 'lastname'],
  first_name: ['first name', 'given name', 'firstname'],
  middle_name: ['middle name', 'middle initial', 'middlename', 'mi', 'm i'],
  department: ['department', 'college', 'dept'],
  course: ['course', 'program', 'degree'],
  year_level: ['year level', 'year', 'yr level', 'yearlevel'],
  block: ['block', 'section', 'block/section'],
  academic_year: ['academic year', 'school year', 'ay', 'sy'],
  cspc_email: ['cspc email', 'email', 'email address', 'school email']
};
const key = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9/ ]/g, ' ').replace(/\s+/g, ' ').trim();
const lookup = {};
for (const [f, list] of Object.entries(ALIASES)) list.concat(f.replace('_', ' ')).forEach((a) => { lookup[a] = f; });

// Cells that start with = + - @ could run as formulas if someone re-exports the data to Excel.
const flat = (v) => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== 'object') return v;
  if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');   // formatted text
  if (v.result != null) return flat(v.result);                                      // formula
  if (v.text != null) return flat(v.text);                                          // hyperlink / email link
  if (v.error) return '';
  return '';
};
const safe = (v) => {
  let s = flat(v);
  s = String(s).normalize('NFC').replace(/\s+/g, ' ').trim();
  return /^[=+\-@]/.test(s) && !/^[-+]?\d/.test(s) ? "'" + s : s;
};

function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

async function readRows(buffer, filename) {
  if (/\.csv$/i.test(filename)) return parseCsv(buffer.toString('utf8'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  // Use the first sheet that actually has a Student ID column (skips cover / instruction sheets).
  let first = null;
  for (const ws of wb.worksheets) {
    const out = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = [];
      for (let i = 1; i <= r.cellCount; i++) vals.push(flat(r.getCell(i).value));
      out.push(vals);
    });
    if (!out.length) continue;
    if (!first) first = out;
    if (findHeader(out) >= 0) return out;
  }
  return first || [];
}

// Header row = first of the top 20 rows that has a Student ID column. Lets files with a title row on top still work.
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    if (rows[i].some((h) => lookup[key(h)] === 'student_id')) return i;
  }
  return -1;
}

// Returns { rows: [{line, student_id, full_name, department, course, year_level, block, academic_year, cspc_email}], errors: [{line, msg}] }
async function parseStudentFile(buffer, filename, maxRows = 20000) {
  const raw = await readRows(buffer, filename);
  if (!raw.length) return { rows: [], errors: [{ line: 1, msg: 'The file is empty.' }] };
  const hi = Math.max(findHeader(raw), 0);
  raw.splice(0, hi);                       // drop any title rows above the header
  const lineOffset = hi;
  const map = {};
  raw[0].forEach((h, i) => { const f = lookup[key(h)]; if (f && map[f] === undefined) map[f] = i; });
  const hasName = map.full_name !== undefined || (map.last_name !== undefined && map.first_name !== undefined);
  if (map.student_id === undefined || !hasName) {
    return { rows: [], errors: [{ line: 1, msg: 'Missing required columns. The first row must include Student ID and Name (or Last Name + First Name).' }] };
  }
  if (raw.length - 1 > maxRows) return { rows: [], errors: [{ line: 1, msg: `Too many rows (max ${maxRows}).` }] };
  const rows = [], errors = [], seen = new Map();
  for (let i = 1; i < raw.length; i++) {
    const c = raw[i], get = (f) => (map[f] === undefined ? '' : safe(c[map[f]]));
    if (c.every((x) => !String(x == null ? '' : x).trim())) continue;
    const line = i + 1 + lineOffset;
    let full = get('full_name');
    if (!full) full = [get('first_name'), get('middle_name'), get('last_name')].filter(Boolean).join(' ');
    const r = { line, student_id: get('student_id'), full_name: full, department: get('department'), course: get('course'),
      year_level: get('year_level'), block: get('block'), academic_year: get('academic_year'), cspc_email: get('cspc_email').toLowerCase() };
    r.student_id = r.student_id.replace(/\.0+$/, '').replace(/\s+/g, '');   // 2412860.0 -> 2412860
    if (!/^[A-Za-z0-9-]{3,20}$/.test(r.student_id)) { errors.push({ line, msg: `Invalid Student ID "${r.student_id}" (letters, numbers and hyphens only, 3-20 characters).` }); continue; }
    if (!r.full_name || r.full_name.length > 150) { errors.push({ line, msg: 'Missing or too long name.' }); continue; }
    if (r.cspc_email && !/^[a-z0-9._%+-]+@my\.cspc\.edu\.ph$/.test(r.cspc_email)) r.cspc_email = '';   // email is optional: ignore anything that is not a CSPC address
    if (seen.has(r.student_id)) { errors.push({ line, msg: `Duplicate Student ID (also on line ${seen.get(r.student_id)}).` }); continue; }
    seen.set(r.student_id, line);
    rows.push(r);
  }
  return { rows, errors };
}
module.exports = { parseStudentFile };
