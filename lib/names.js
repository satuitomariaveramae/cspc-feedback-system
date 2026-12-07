// Name normalising + matching used by registration and the Student Database import.
// "Dela Cruz, Juan A." and "Juan A. Dela Cruz" are treated as the same person.
// Case, accents/ñ, extra spaces, punctuation, Jr./III are ignored; the ONLY thing
// allowed to be missing is the middle name / initial.
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[.,]/g, ' ').replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();

function parseName(raw) {
  let s = String(raw || '').trim();
  let last = '', rest = s;
  if (s.includes(',')) { const i = s.indexOf(','); last = s.slice(0, i); rest = s.slice(i + 1); }
  const lastTok = fold(last).split(' ').filter(Boolean);
  let toks = fold(rest).split(' ').filter(Boolean);
  const suffix = [];
  toks = toks.filter((t) => (SUFFIXES.has(t) ? (suffix.push(t), false) : true));
  const lastClean = lastTok.filter((t) => !SUFFIXES.has(t));
  lastTok.forEach((t) => SUFFIXES.has(t) && suffix.push(t));
  if (lastClean.length) {            // "Last, First Middle"
    return { given: toks, last: lastClean, suffix: suffix.join('') };
  }
  // "First Middle Last": last word is the surname
  const l = toks.pop();
  return { given: toks, last: l ? [l] : [], suffix: suffix.join('') };
}

function namesMatch(a, b) {
  const x = parseName(a), y = parseName(b);
  if (!x.last.length || !y.last.length || !x.given.length || !y.given.length) return false;
  if (x.suffix && y.suffix && x.suffix !== y.suffix) return false;
  // Multi-word surnames ("De La Cruz") may be split differently, so compare the whole
  // token list once the middle name is set aside.
  const tokens = (p) => p.given.concat(p.last);
  if (tokens(x).join(' ') === tokens(y).join(' ')) return true;
  if (x.given[0] !== y.given[0] || x.last.join(' ') !== y.last.join(' ')) return false;
  const mx = x.given.slice(1), my = y.given.slice(1);
  if (!mx.length || !my.length) return true;          // middle name may be missing
  const [s, l] = mx.length <= my.length ? [mx, my] : [my, mx];
  return s.every((t, i) => l[i] && (t === l[i] || (t[0] === l[i][0] && (t.length === 1 || l[i].length === 1))));
}

module.exports = { namesMatch, parseName };
