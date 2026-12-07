// Student registration: live password rules, inline validation, Terms agreement check.
// The form is still a real POST to /student/register: the server re-checks everything and emails the
// 6-digit verification code; the account is created only after that code is entered.
//
// Submission itself (loading state inside the panel, no page reload) is handled by auth-shell.js,
// which listens for the "submit" event after the checks below have passed. This file only decides
// whether the form is allowed to be submitted.
(function () {
  var CSPC_EMAIL_RE = /^[A-Za-z0-9._%+-]+@my\.cspc\.edu\.ph$/i;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var STUDENT_ID_RE = /^[A-Za-z0-9-]{3,20}$/;
  var DRAFT_KEY = 'cspc_reg_draft';

  function $(id) { return document.getElementById(id); }
  function show(field, msg) { var el = $('err-' + field); if (el) { el.textContent = msg; el.hidden = false; } return field; }
  function hide(field) { var el = $('err-' + field); if (el) el.hidden = true; }

  // ---------- the four password rules (same rules the server enforces) ----------
  function checks(pw) {
    return {
      len: pw.length >= 8,
      case: /[a-z]/.test(pw) && /[A-Z]/.test(pw),
      num: /\d/.test(pw),
      sym: /[^A-Za-z0-9\s]/.test(pw)
    };
  }
  function metCount(c) { return (c.len ? 1 : 0) + (c.case ? 1 : 0) + (c.num ? 1 : 0) + (c.sym ? 1 : 0); }
  var LEVELS = [null, { name: 'Weak', pct: 25 }, { name: 'Fair', pct: 50 }, { name: 'Good', pct: 75 }, { name: 'Strong', pct: 100 }];
  function level(pw) {
    if (!pw) return 0;
    return Math.max(1, metCount(checks(pw)));        // Strong only when all four rules are met
  }
  window.CSPCPassword = { checks: checks, level: level };

  // ---------- draft of the non-secret fields (survives a reload while reading the Terms) ----------
  function saveDraft() {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        full_name: $('full_name').value, student_id: $('student_id').value,
        cspc_email: $('cspc_email').value, terms: $('terms_accepted').checked
      }));
    } catch (e) { /* storage unavailable: nothing to do */ }
  }
  function restoreDraft() {
    try {
      var d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (!d) return;
      ['full_name', 'student_id', 'cspc_email'].forEach(function (f) { if (!$(f).value && d[f]) $(f).value = d[f]; });
      if (d.terms) $('terms_accepted').checked = true;
    } catch (e) { /* ignore a corrupt draft */ }
  }
  function clearDraft() { try { sessionStorage.removeItem(DRAFT_KEY); } catch (e) {} }

  function init() {
    var form = $('studentRegForm');
    if (!form || form.getAttribute('data-bound') === '1') return;
    form.setAttribute('data-bound', '1');

    restoreDraft();

    ['full_name', 'student_id', 'cspc_email', 'password', 'confirm_password'].forEach(function (f) {
      $(f).addEventListener('input', function () { hide(f); });
    });
    ['full_name', 'student_id', 'cspc_email'].forEach(function (f) { $(f).addEventListener('input', saveDraft); });

    // ---------- live password strength ----------
    var meter = $('pwMeter'), fill = $('pwFill'), pwLabel = $('pwLabel'), pwBar = $('pwBar');
    function updateMeter() {
      var pw = $('password').value, c = checks(pw), lv = level(pw), L = LEVELS[lv];
      meter.setAttribute('data-level', lv);
      fill.style.width = (L ? L.pct : 0) + '%';
      pwLabel.textContent = L ? L.name : '';
      pwBar.setAttribute('aria-valuenow', L ? L.pct : 0);
      Array.prototype.forEach.call(meter.querySelectorAll('[data-req]'), function (li) {
        li.classList.toggle('is-met', !!c[li.getAttribute('data-req')]);
      });
    }

    // ---------- live password match ----------
    var matchMsg = $('matchMsg');
    function updateMatch() {
      var a = $('password').value, b = $('confirm_password').value;
      if (!b) { matchMsg.hidden = true; return; }
      var ok = a === b;
      matchMsg.hidden = false;
      matchMsg.className = 'lg-match ' + (ok ? 'is-ok' : 'is-bad');
      matchMsg.textContent = ok ? 'Passwords match' : 'Passwords do not match';
    }
    $('password').addEventListener('input', function () { updateMeter(); updateMatch(); if ($('confirm_password').value) hide('confirm_password'); });
    $('confirm_password').addEventListener('input', function () { hide('confirm_password'); updateMatch(); });
    updateMeter(); updateMatch();
    $('terms_accepted').addEventListener('change', function () { hide('terms'); saveDraft(); });

    // ---------- validation: runs first, and blocks the submit if anything is wrong ----------
    form.addEventListener('submit', function (e) {
      if (form.getAttribute('data-submitting') === '1') { e.preventDefault(); return; }

      var name = $('full_name').value.replace(/\s+/g, ' ').trim();
      var sid = $('student_id').value.trim();
      var email = $('cspc_email').value.trim();
      var pw = $('password').value, pw2 = $('confirm_password').value;
      var first = null;
      function bad(field, msg) { show(field, msg); if (!first) first = field; }

      if (!name) bad('full_name', 'Please enter your full name.');
      if (!sid) bad('student_id', 'Please enter your student ID.');
      else if (!STUDENT_ID_RE.test(sid)) bad('student_id', 'Student ID may only contain letters, numbers and hyphens (3-20 characters).');
      if (!email) bad('cspc_email', 'Please enter your email address.');
      else if (email.length > 255 || !EMAIL_RE.test(email)) bad('cspc_email', 'Please enter a valid email address.');
      else if (!CSPC_EMAIL_RE.test(email)) bad('cspc_email', 'Please use your official CSPC email address.');
      if (!pw) bad('password', 'Please enter your password.');
      else if (metCount(checks(pw)) < 4) bad('password', 'Please meet all four password requirements.');
      if (!pw2) bad('confirm_password', 'Please confirm your password.');
      else if (pw !== pw2) { bad('confirm_password', 'Passwords do not match.'); matchMsg.hidden = true; }
      if (!$('terms_accepted').checked) bad('terms', 'You must agree to the Terms and Conditions to register.');

      if (first) {
        e.preventDefault();
        e.stopImmediatePropagation();
        var target = first === 'terms' ? $('terms_accepted') : $(first);
        // scroll the panel (not the page) to the first problem
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (first !== 'terms') target.focus({ preventScroll: true });
      }
    });
  }

  window.CSPCRegister = { init: init, clearDraft: clearDraft };
  init();

  // Coming back with the browser's Back button must not leave the button stuck.
  window.addEventListener('pageshow', function () {
    var form = $('studentRegForm'), btn = $('regSubmit');
    if (!form || !btn) return;
    form.removeAttribute('data-submitting');
    btn.disabled = false; btn.removeAttribute('aria-busy');
    btn.textContent = btn.getAttribute('data-label') || 'Register';
  });
})();
