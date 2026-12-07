// Registration OTP page: six code boxes (auto-advance, paste, backspace) and "Resend code" with a cooldown.
// The form itself is a normal POST to /student/register/verify, so the server always does the real check.
(function () {
  function $(id) { return document.getElementById(id); }
  function show(el, msg) { if (!el) return; if (msg != null) el.textContent = msg; el.hidden = false; }
  function hide(el) { if (el) el.hidden = true; }

  var group = $('otpGroup');
  if (!group) return;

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

  // Don't send an incomplete code to the server.
  $('otpForm').addEventListener('submit', function (e) {
    sync();
    if (hidden.value.length !== 6) {
      e.preventDefault();
      group.classList.add('has-error');
      show(otpErr, 'Please enter the 6-digit verification code.');
      return;
    }
    var btn = $('otpForm').querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Verifying\u2026';
  });

  // ---------- resend with cooldown ----------
  var resendForm = $('resendForm');
  var btnR = $('resendBtn'), label = $('resendLabel'), timer = null;
  var stop = function () { clearInterval(timer); btnR.disabled = false; label.textContent = 'Resend code'; };
  var countdown = function (secs) {
    clearInterval(timer);
    btnR.disabled = true;
    var left = secs;
    label.textContent = 'Resend in ' + left + 's';
    timer = setInterval(function () {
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
    fetch('/student/register/resend', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } })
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
        } else if (r.status === 401) {
          window.location.href = '/student/register';
        } else {
          stop(); hide(otpOk);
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
})();
