// Student Login + Forgot Password.
// Login and the four recovery steps (email -> code -> new password -> success) are swapped inside
// the right-hand panel (.lg-side) with fetch(), so the header, background and hero stay mounted
// and never reload.
// Every step is still a real server round-trip: the panel only changes after the server has
// answered, and without JavaScript the forms fall back to normal page loads.
(function () {
  var CSPC_EMAIL_RE = /^[A-Za-z0-9._%+-]+@my\.cspc\.edu\.ph$/i;
  var PANEL = '.lg-side';

  function $(id) { return document.getElementById(id); }
  function show(el, msg) { if (!el) return; if (msg != null) el.textContent = msg; el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }

  var resendTimer = null;

  // ---------- swapping the panel ----------
  var busy = false;

  function setLoading(btn, on, text) {
    if (!btn) return;
    if (on) {
      btn.dataset.label = btn.textContent;
      btn.disabled = true; btn.setAttribute('aria-busy', 'true');
      if (text) btn.textContent = text;
    } else {
      btn.disabled = false; btn.removeAttribute('aria-busy');
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
    }
  }

  // Fetches a recovery page and puts its panel content in place. Resolves true on success.
  function load(url, opts, push) {
    return fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } }, opts || {}))
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        var finalUrl = res.url;
        return res.text().then(function (html) { return { html: html, url: finalUrl, redirected: res.redirected }; });
      })
      .then(function (r) {
        var doc = new DOMParser().parseFromString(r.html, 'text/html');
        var next = doc.querySelector(PANEL), cur = document.querySelector(PANEL);
        if (!next || !cur) { window.location.href = r.url; return false; } // not a recovery page (e.g. already logged in)
        var keepEmail = $('recoveryEmailForm') ? ($('cspc_email') || {}).value : '';
        cur.innerHTML = next.innerHTML;
        document.body.className = doc.body.className;
        document.title = doc.title;
        if (push && r.redirected) history.pushState({ fp: 1 }, '', r.url);
        init(true);
        var email = $('cspc_email');
        if (email && keepEmail && $('recoveryEmailForm')) email.value = keepEmail; // keep what was typed when the server says no
        var af = cur.querySelector('[autofocus]'); if (af) af.focus();
        return true;
      });
  }

  function failMessage(el, msg) {
    if (el) show(el, msg);
  }

  // ---------- helpers for swapped-in content (student.js only binds what existed on load) ----------
  function bindCommon(root) {
    root.querySelectorAll('.fx-eye-toggle[data-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var input = $(btn.getAttribute('data-toggle'));
        if (!input) return;
        var on = input.type === 'password';
        input.type = on ? 'text' : 'password';
        btn.classList.toggle('is-visible', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
      });
    });
    root.querySelectorAll('.login-fx-form input').forEach(function (inp) {
      inp.addEventListener('input', function () { hide($('err-' + inp.id)); });
    });
    root.querySelectorAll('.flash-close').forEach(function (b) {
      b.addEventListener('click', function () { var f = b.closest('.flash'); if (f) f.hidden = true; });
    });
  }

  function init(swapped) {
    var panel = document.querySelector(PANEL);
    if (!panel) return;
    if (swapped) bindCommon(panel);
    clearInterval(resendTimer);

    // ---------- Login ----------
    var loginForm = $('studentLoginForm');
    if (loginForm) {
      var LOGIN_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      loginForm.addEventListener('submit', function (e) {
        if (e.defaultPrevented) return; // student.js already rejected it (first page load)
        var email = $('cspc_email').value.trim(), bad = false;
        if (!email || !LOGIN_EMAIL_RE.test(email)) { show($('err-cspc_email'), 'Enter your email.'); bad = true; }
        if (!$('password').value) { show($('err-password'), 'Please enter your password.'); bad = true; }
        e.preventDefault();
        if (bad || busy) return;
        busy = true;
        var btn = loginForm.querySelector('button[type="submit"]');
        setLoading(btn, true);
        var body = new URLSearchParams(new FormData(loginForm)).toString();
        load('/student/login', {
          method: 'POST',
          headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body
        }, true).catch(function () {
          show($('err-password'), 'Something went wrong. Please try again.');
        }).then(function () {
          busy = false;
          setLoading($('studentLoginForm') && $('studentLoginForm').querySelector('button[type="submit"]'), false);
        });
      });
    }

    // ---------- Step 1: email ----------
    var emailForm = $('recoveryEmailForm');
    if (emailForm) {
      var emailInput = $('cspc_email'), emailErr = $('err-cspc_email');
      emailInput.addEventListener('input', function () { hide(emailErr); });
      emailForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy) return;
        var v = emailInput.value.trim();
        if (!v) { show(emailErr, 'Please enter your email address.'); return; }
        if (v.length > 255 || !CSPC_EMAIL_RE.test(v)) { show(emailErr, 'Please enter a valid email address.'); return; }
        hide(emailErr);
        busy = true;
        var btn = emailForm.querySelector('button[type="submit"]');
        setLoading(btn, true, 'Sending\u2026');
        load('/student/forgot-password', {
          method: 'POST',
          headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'cspc_email=' + encodeURIComponent(v)
        }, true).catch(function () {
          failMessage(emailErr, 'Something went wrong. Please try again.');
        }).then(function () {
          busy = false;
          setLoading($('recoveryEmailForm') && $('recoveryEmailForm').querySelector('button[type="submit"]'), false);
        });
      });
    }

    // ---------- Step 2: code boxes ----------
    var group = $('otpGroup');
    if (group) {
      var boxes = Array.prototype.slice.call(group.querySelectorAll('input'));
      var hidden = $('code'), otpErr = $('otpError'), otpOk = $('otpSuccess');
      var sync = function () { hidden.value = boxes.map(function (b) { return b.value; }).join(''); };
      var clearErr = function () { group.classList.remove('has-error'); hide(otpErr); };
      var fill = function (start, digits) {
        digits.split('').forEach(function (d, k) { if (boxes[start + k]) boxes[start + k].value = d; });
        boxes[Math.min(start + digits.length, boxes.length - 1)].focus();
        sync();
      };

      if (group.classList.contains('has-error')) boxes[boxes.length - 1].focus();

      boxes.forEach(function (box, i) {
        box.addEventListener('input', function () {
          var d = box.value.replace(/\D/g, '');
          if (d.length > 1) { box.value = ''; fill(i, d.slice(0, boxes.length - i)); }
          else { box.value = d; if (d && i < boxes.length - 1) boxes[i + 1].focus(); sync(); }
          clearErr(); hide(otpOk);
        });
        box.addEventListener('keydown', function (e) {
          if (e.key === 'Backspace') {
            clearErr();
            if (!box.value && i > 0) { boxes[i - 1].value = ''; boxes[i - 1].focus(); sync(); e.preventDefault(); }
          } else if (e.key === 'ArrowLeft' && i > 0) { boxes[i - 1].focus(); }
          else if (e.key === 'ArrowRight' && i < boxes.length - 1) { boxes[i + 1].focus(); }
        });
        box.addEventListener('focus', function () { box.select(); });
        box.addEventListener('paste', function (e) {
          var text = ((e.clipboardData || window.clipboardData).getData('text') || '').replace(/\D/g, '');
          if (!text) return;
          e.preventDefault();
          fill(i, text.slice(0, boxes.length - i));
          clearErr();
        });
      });

      $('otpForm').addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy) return;
        sync();
        if (hidden.value.length !== 6) {
          group.classList.add('has-error');
          show(otpErr, 'Please enter the 6-digit verification code.');
          return;
        }
        busy = true;
        var btn = $('otpForm').querySelector('button[type="submit"]');
        setLoading(btn, true, 'Verifying\u2026');
        load('/student/reset-password/code/verify', {
          method: 'POST',
          headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'code=' + encodeURIComponent(hidden.value)
        }, true).catch(function () {
          group.classList.add('has-error');
          show(otpErr, 'Something went wrong. Please try again.');
        }).then(function () {
          busy = false;
          setLoading($('otpForm') && $('otpForm').querySelector('button[type="submit"]'), false);
        });
      });
    }

    // ---------- Step 2: resend with cooldown ----------
    var resendForm = $('resendForm');
    if (resendForm) {
      var btnR = $('resendBtn'), label = $('resendLabel');
      var stop = function () { clearInterval(resendTimer); btnR.disabled = false; label.textContent = 'Resend code'; };
      var countdown = function (secs) {
        clearInterval(resendTimer);
        btnR.disabled = true;
        var left = secs;
        label.textContent = 'Resend in ' + left + 's';
        resendTimer = setInterval(function () {
          left -= 1;
          if (left <= 0) stop(); else label.textContent = 'Resend in ' + left + 's';
        }, 1000);
      };
      var initial = parseInt(resendForm.getAttribute('data-cooldown'), 10) || 0;
      if (initial > 0) countdown(initial);

      resendForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (btnR.disabled) return;
        btnR.disabled = true;
        label.textContent = 'Sending\u2026';
        fetch('/student/resend-code', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } })
          .then(function (res) { return res.json().then(function (j) { return { status: res.status, body: j }; }); })
          .then(function (r) {
            if (r.body && r.body.ok) {
              boxes.forEach(function (b) { b.value = ''; });
              hidden.value = '';
              clearErr();
              boxes[0].focus();
              show(otpOk, 'A new verification code has been sent to your email address.');
              countdown(r.body.cooldown || 60);
            } else if (r.status === 429) {
              countdown((r.body && r.body.retryAfter) || 60);
            } else {
              stop();
              hide(otpOk);
              group.classList.add('has-error');
              show(otpErr, (r.body && r.body.message) || 'Something went wrong. Please try again.');
            }
          })
          .catch(function () {
            stop();
            group.classList.add('has-error');
            show(otpErr, 'Something went wrong. Please try again.');
          });
      });
    }

    // ---------- Step 3: new password (same four rules + meter as Registration) ----------
    var resetForm = $('resetForm');
    if (resetForm) {
      var meter = $('pwMeter'), fill = $('pwFill'), pwLabel = $('pwLabel'), pwBar = $('pwBar'), matchMsg = $('matchMsg');
      var LEVELS = [null, { name: 'Weak', pct: 25 }, { name: 'Fair', pct: 50 }, { name: 'Good', pct: 75 }, { name: 'Strong', pct: 100 }];
      var checks = function (pw) {
        return {
          len: pw.length >= 8,
          case: /[a-z]/.test(pw) && /[A-Z]/.test(pw),
          num: /\d/.test(pw),
          sym: /[^A-Za-z0-9\s]/.test(pw)
        };
      };
      var metCount = function (c) { return (c.len ? 1 : 0) + (c.case ? 1 : 0) + (c.num ? 1 : 0) + (c.sym ? 1 : 0); };
      var updateMeter = function () {
        var pw = $('password').value, c = checks(pw);
        var lv = pw ? Math.max(1, metCount(c)) : 0, L = LEVELS[lv];
        meter.setAttribute('data-level', lv);
        fill.style.width = (L ? L.pct : 0) + '%';
        pwLabel.textContent = L ? L.name : '';
        pwBar.setAttribute('aria-valuenow', L ? L.pct : 0);
        Array.prototype.forEach.call(meter.querySelectorAll('[data-req]'), function (li) {
          li.classList.toggle('is-met', !!c[li.getAttribute('data-req')]);
        });
      };
      var updateMatch = function () {
        var a = $('password').value, b = $('confirm_password').value;
        if (!b) { matchMsg.hidden = true; return; }
        var ok = a === b;
        matchMsg.hidden = false;
        matchMsg.className = 'lg-match ' + (ok ? 'is-ok' : 'is-bad');
        matchMsg.textContent = ok ? 'Passwords match' : 'Passwords do not match';
      };
      $('password').addEventListener('input', function () { updateMeter(); updateMatch(); });
      $('confirm_password').addEventListener('input', updateMatch);
      updateMeter(); updateMatch();

      resetForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (busy) return;
        var pw = $('password').value, pw2 = $('confirm_password').value, bad = false;
        if (!pw) { show($('err-password'), 'Please enter your new password.'); bad = true; }
        else if (metCount(checks(pw)) < 4) { show($('err-password'), 'Please meet all four password requirements.'); bad = true; }
        if (!pw2) { show($('err-confirm_password'), 'Please confirm your password.'); bad = true; }
        else if (pw !== pw2) { show($('err-confirm_password'), 'Passwords do not match.'); matchMsg.hidden = true; bad = true; }
        if (bad) return;
        busy = true;
        var btn = resetForm.querySelector('button[type="submit"]');
        setLoading(btn, true, 'Resetting\u2026');
        var action = resetForm.getAttribute('action');
        load(action, {
          method: 'POST',
          headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'password=' + encodeURIComponent(pw) + '&confirm_password=' + encodeURIComponent(pw2)
        }, true).catch(function () {
          show($('err-confirm_password'), 'Something went wrong. Please try again.');
        }).then(function () {
          busy = false;
          setLoading($('resetForm') && $('resetForm').querySelector('button[type="submit"]'), false);
        });
      });
    }
  }

  // Links between Login and the recovery steps swap the panel instead of loading a new page.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest(PANEL + ' a[href="/student/forgot-password"], ' + PANEL + ' a[href="/student/login"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (busy) return;
    var href = a.getAttribute('href');
    load(href, {}, false).then(function (ok) {
      if (ok && location.pathname !== href) history.pushState({ fp: 1 }, '', href);
    }).catch(function () { window.location.href = href; });
  });

  // Browser back / forward re-fetches the matching step into the panel.
  window.addEventListener('popstate', function () {
    load(location.pathname, {}, false).catch(function () { window.location.reload(); });
  });

  init(false);
})();
