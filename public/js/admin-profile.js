// Admin Profile: Edit Profile modal (photo upload/preview/remove + display name) and Change Password modal.
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var cur = window.__APF || {};
  var toast = $('#pfToast'), toastTimer;

  function notify(type, text) {
    toast.textContent = text;
    toast.className = 'pf-toast ' + (type === 'error' ? 'is-error' : 'is-ok');
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 6000);
  }
  function handle(r) {
    if (r.redirected || r.status === 401) { window.location.href = '/admin/login'; return new Promise(function () {}); }
    return r.json().catch(function () { return { ok: false, error: 'Something went wrong. Please try again.' }; });
  }
  function paintAvatar(el, url, initials) {
    var keep = el.querySelector('i');                     // the green dot in the top bar
    el.textContent = '';
    if (url) { var img = document.createElement('img'); img.alt = ''; img.src = url; el.appendChild(img); }
    else el.appendChild(document.createTextNode(initials));
    if (keep) el.appendChild(keep);
  }
  function fieldError(form, name, msg) {
    var el = $('#err-' + name); if (el) { el.textContent = msg || ''; el.hidden = !msg; }
    var i = form.elements[name]; if (i) i.classList.toggle('has-error', Boolean(msg));
  }

  // ---------- shared modal open/close ----------
  function Modal(overlay, opener, onOpen, onClose) {
    var closeTimer, down = false;
    function open() {
      onOpen();
      clearTimeout(closeTimer);
      overlay.hidden = false;
      document.body.classList.add('pf-lock');
      void overlay.offsetWidth;
      overlay.classList.add('is-open');
    }
    function close() {
      if (overlay.hidden) return;
      overlay.classList.remove('is-open');
      document.body.classList.remove('pf-lock');
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      closeTimer = setTimeout(function () { overlay.hidden = true; onClose(); }, reduce ? 0 : 240);
      if (opener) opener.focus();
    }
    overlay.addEventListener('mousedown', function (e) { down = e.target === overlay; });
    overlay.addEventListener('click', function (e) { if (e.target === overlay && down) close(); down = false; });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !overlay.hidden) close(); });
    overlay.addEventListener('keydown', function (e) {       // keep Tab inside the dialog
      if (e.key !== 'Tab') return;
      var f = overlay.querySelectorAll('button:not([disabled]):not([hidden]), input:not([readonly]):not([disabled]):not([hidden]):not([type=file])');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    return { open: open, close: close };
  }

  // ---------- Edit Profile ----------
  var editOverlay = $('#pfEditModal'), form = $('#pfEditForm'), saveBtn = $('#pfEditSave');
  var inName = $('#e-name'), fileInput = $('#pfAvatarInput'), uploadBtn = $('#pfUploadBtn'), removeBtn = $('#pfRemoveBtn'), editAvatar = $('#pfEditAvatar');
  var pendingFile = null, previewUrl = null, removeFlag = false, saving = false;
  var MAX_BYTES = 10 * 1024 * 1024;

  function dropPreview() {
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    pendingFile = null; fileInput.value = '';
  }
  function updatePhotoButtons() { removeBtn.hidden = !(pendingFile || (cur.avatarUrl && !removeFlag)); }
  function resetForm() {
    dropPreview(); removeFlag = false;
    fieldError(form, 'display_name', ''); fieldError(form, 'avatar', '');
    inName.value = cur.displayName || '';
    paintAvatar(editAvatar, cur.avatarUrl, cur.initials);
    updatePhotoButtons();
  }
  var editModal = Modal(editOverlay, $('#pfEdit'), function () { if (!saving) resetForm(); }, resetForm);
  var origClose = editModal.close;
  editModal.close = function () { if (!saving) origClose(); };
  $('#pfEdit').addEventListener('click', function () { editModal.open(); uploadBtn.focus(); });
  $('#pfCam').addEventListener('click', function () { editModal.open(); uploadBtn.focus(); });
  $('#pfEditX').addEventListener('click', editModal.close);
  $('#pfEditCancel').addEventListener('click', editModal.close);

  uploadBtn.addEventListener('click', function () { fileInput.click(); });
  editAvatar.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    fieldError(form, 'avatar', '');
    if (!f) return;
    if (!/^image\//.test(f.type)) { dropPreview(); fieldError(form, 'avatar', 'Please choose a valid image file.'); return; }
    if (f.size > MAX_BYTES) { dropPreview(); fieldError(form, 'avatar', 'That photo is too large. The maximum size is 10 MB.'); return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    pendingFile = f; previewUrl = URL.createObjectURL(f); removeFlag = false;
    paintAvatar(editAvatar, previewUrl, '');            // preview before saving
    updatePhotoButtons();
  });
  removeBtn.addEventListener('click', function () {
    dropPreview(); fieldError(form, 'avatar', '');
    removeFlag = Boolean(cur.avatarUrl);
    paintAvatar(editAvatar, '', cur.initials);
    updatePhotoButtons();
  });
  inName.addEventListener('input', function () { fieldError(form, 'display_name', ''); });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (saving) return;
    var name = inName.value.replace(/\s+/g, ' ').trim();
    if (!name) { fieldError(form, 'display_name', 'Please enter a display name.'); inName.focus(); return; }
    saving = true; saveBtn.disabled = true; saveBtn.textContent = 'Saving…';
    var fd = new FormData();
    fd.append('display_name', name);
    if (pendingFile) fd.append('avatar', pendingFile);
    else if (removeFlag) fd.append('remove_avatar', '1');
    fetch('/admin/profile', { method: 'POST', credentials: 'same-origin', headers: { 'Accept': 'application/json' }, body: fd })
      .then(handle)
      .then(function (res) {
        saving = false;
        if (res.ok) {
          var p = res.profile;
          cur = { displayName: p.displayName, avatarUrl: p.avatarUrl, initials: p.initials };
          $('#pfIdName').textContent = p.displayName;
          paintAvatar($('#pfIdAvatar'), p.avatarUrl, p.initials);
          paintAvatar($('#dashAvatar'), p.avatarUrl, p.initials);      // Admin Portal navigation bar
          var nm = $('#dashAdminName'); if (nm) nm.textContent = p.displayName;
          editModal.close();
          notify('ok', res.message);
        } else if (res.field && form.elements[res.field] || res.field === 'avatar') {
          fieldError(form, res.field, res.error);
        } else notify('error', res.error || 'Your changes could not be saved.');
      })
      .catch(function () { saving = false; notify('error', 'Network problem. Your changes were not saved.'); })
      .then(function () { saving = false; saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; });
  });

  // ---------- Change Password ----------
  var pwOverlay = $('#pfPwModal'), pwForm = $('#pfPwForm'), pwSave = $('#pfPwSave'), pwDone = $('#pfPwDone');
  var pwFields = ['current_password', 'password', 'confirm_password'];
  function setEye(btn, on) {
    var inp = document.getElementById(btn.getAttribute('data-target'));
    inp.type = on ? 'text' : 'password';
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
  }
  function setShow(on) { Array.prototype.forEach.call(pwForm.querySelectorAll('.apf-eye'), function (b) { setEye(b, on); }); }
  Array.prototype.forEach.call(pwForm.querySelectorAll('.apf-eye'), function (b) {
    b.addEventListener('click', function () { setEye(b, b.getAttribute('aria-pressed') !== 'true'); });
  });
  function resetPw() {
    pwForm.reset(); setShow(false); pwForm.hidden = false; pwDone.hidden = true;
    pwFields.forEach(function (f) { fieldError(pwForm, f, ''); });
    if (typeof updateMeter === 'function') { updateMeter(); updateMatch(); }
  }
  var pwModal = Modal(pwOverlay, $('#pfPwOpen'), resetPw, resetPw);
  $('#pfPwOpen').addEventListener('click', function () { pwModal.open(); $('#pw-current').focus(); });
  $('#pfPwX').addEventListener('click', pwModal.close);
  $('#pfPwCancel').addEventListener('click', pwModal.close);
  $('#pfPwDoneBtn').addEventListener('click', pwModal.close);
  // Live password rules (same four rules the server enforces, same as Forgot password)
  var pwNew = $('#pw-new'), pwConfirm = $('#pw-confirm'), meter = $('#pfPwMeter'), mFill = $('#pfPwFill'), mLabel = $('#pfPwLabel'), mBar = $('#pfPwBar'), mMatch = $('#pfPwMatch');
  var LEVELS = [null, { name: 'Weak', pct: 25 }, { name: 'Fair', pct: 50 }, { name: 'Good', pct: 75 }, { name: 'Strong', pct: 100 }];
  function updateMeter() {
    var pw = pwNew.value, c = { len: pw.length >= 8, 'case': /[a-z]/.test(pw) && /[A-Z]/.test(pw), num: /\d/.test(pw), sym: /[^A-Za-z0-9\s]/.test(pw) };
    var n = (c.len ? 1 : 0) + (c['case'] ? 1 : 0) + (c.num ? 1 : 0) + (c.sym ? 1 : 0);
    var lv = pw ? Math.max(1, n) : 0, L = LEVELS[lv];
    meter.setAttribute('data-level', lv);
    mFill.style.width = (L ? L.pct : 0) + '%'; mLabel.textContent = L ? L.name : ''; mBar.setAttribute('aria-valuenow', L ? L.pct : 0);
    Array.prototype.forEach.call(meter.querySelectorAll('[data-req]'), function (li) { li.classList.toggle('is-met', Boolean(c[li.getAttribute('data-req')])); });
  }
  function updateMatch() {
    var b = pwConfirm.value;
    if (!b) { mMatch.hidden = true; return; }
    var ok = pwNew.value === b;
    mMatch.hidden = false; mMatch.className = 'pf-match ' + (ok ? 'is-ok' : 'is-bad'); mMatch.textContent = ok ? 'Passwords match' : 'Passwords do not match';
  }
  pwNew.addEventListener('input', function () { updateMeter(); updateMatch(); });
  pwConfirm.addEventListener('input', updateMatch);

  pwFields.forEach(function (f) { pwForm.elements[f].addEventListener('input', function () { fieldError(pwForm, f, ''); }); });

  pwForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = {}; pwFields.forEach(function (f) { d[f] = pwForm.elements[f].value; fieldError(pwForm, f, ''); });
    // Quick checks in the browser; the server repeats them and is the one that decides.
    var bad = null;
    function err(f, m) { fieldError(pwForm, f, m); if (!bad) bad = f; }
    if (!d.current_password) err('current_password', 'Please enter your current password.');
    if (!d.password) err('password', 'Please enter a new password.');
    else if (d.password.length < 8) err('password', 'Password must be at least 8 characters long.');
    else if (d.password === d.current_password) err('password', 'Your new password must be different from the current one.');
    if (!d.confirm_password) err('confirm_password', 'Please confirm your new password.');
    else if (d.password !== d.confirm_password) err('confirm_password', 'Passwords do not match.');
    if (bad) { pwForm.elements[bad].focus(); return; }

    pwSave.disabled = true;
    fetch('/admin/profile/password', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(d)
    }).then(handle).then(function (res) {
      if (res.ok) { pwForm.reset(); setShow(false); pwForm.hidden = true; pwDone.hidden = false; $('#pfPwDoneBtn').focus(); }
      else if (res.field) { fieldError(pwForm, res.field, res.error); pwForm.elements[res.field].focus(); }
      else notify('error', res.error || 'Your password could not be changed.');
    }).catch(function () { notify('error', 'Network problem. Your password was not changed.'); })
      .then(function () { pwSave.disabled = false; });
  });
})();
