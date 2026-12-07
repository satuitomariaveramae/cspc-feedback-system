// Student login / register pages: shared helpers (password show-hide, inline error clearing,
// login validation, flash messages).
// Everything is bound by event delegation on `document`, so it keeps working after the
// authentication panel is swapped in place by auth-shell.js (no page reload, no re-binding).
(function () {
  // Login only checks that the value looks like an email address.
  var LOGIN_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function err(id, msg) {
    var el = document.getElementById('err-' + id);
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  }
  function clearErr(id) {
    var el = document.getElementById('err-' + id);
    if (el) el.hidden = true;
  }
  function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }

  // Show / hide password buttons
  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('.fx-eye-toggle[data-toggle]');
    if (btn) {
      var input = document.getElementById(btn.getAttribute('data-toggle'));
      if (!input) return;
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.classList.toggle('is-visible', show);
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      return;
    }
    // Flash message dismiss button
    var close = e.target.closest && e.target.closest('.flash-close');
    if (close) {
      var box = close.closest('.flash');
      if (box) box.hidden = true;
    }
  });

  // Clear a field's error as soon as the person edits it
  document.addEventListener('input', function (e) {
    var inp = e.target;
    if (inp && inp.id && inp.closest && inp.closest('.login-fx-form')) clearErr(inp.id);
  });

  // Login form validation (the server re-checks everything)
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.id !== 'studentLoginForm') return;
    var bad = false, email = val('cspc_email').trim();
    if (!email || !LOGIN_EMAIL_RE.test(email)) { err('cspc_email', 'Enter your email.'); bad = true; }
    if (!val('password')) { err('password', 'Please enter your password.'); bad = true; }
    if (bad) e.preventDefault();
  });

  // Flash messages auto-hide after a few seconds. Called on load and after every panel swap.
  var flashTimer = null;
  function initFlash() {
    clearTimeout(flashTimer);
    var box = document.getElementById('flashMessage');
    if (box) flashTimer = setTimeout(function () { box.hidden = true; }, 5000);
  }
  window.CSPCStudent = { initFlash: initFlash };
  initFlash();
})();
