// My Profile: Edit Profile modal (with profile picture upload) and the Change Password dialog.
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };

  var editBtn = $('#pfEdit'), pwOpen = $('#pfPwOpen');
  var toast = $('#pfToast'), toastTimer;

  function notify(type, text) {
    toast.textContent = text;
    toast.className = 'pf-toast ' + (type === 'error' ? 'is-error' : 'is-ok');
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 6000);
  }

  function post(url, data) {
    return fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(data)
    }).then(handle);
  }
  function handle(r) {
    if (r.redirected || r.status === 401) { window.location.href = '/student/login'; return new Promise(function () {}); }
    return r.json().catch(function () { return { ok: false, error: 'Something went wrong. Please try again.' }; });
  }

  // ---------- Edit Profile modal ----------
  var overlay = $('#pfEditModal'), form = $('#pfEditForm'), saveBtn = $('#pfEditSave');
  var inFirst = $('#e-first'), inMiddle = $('#e-middle'), inLast = $('#e-last'), inContact = $('#e-contact');
  var fileInput = $('#pfAvatarInput'), uploadBtn = $('#pfUploadBtn'), editAvatar = $('#pfEditAvatar');
  var cur = window.__PF || {};          // what is saved right now (first/middle/last, contact, avatar, initials)
  var pendingFile = null, previewUrl = null, saving = false, closeTimer;
  var MAX_BYTES = 10 * 1024 * 1024;
  var fields = ['first_name', 'middle_name', 'last_name', 'contact', 'avatar'];
  var inputs = { first_name: inFirst, middle_name: inMiddle, last_name: inLast, contact: inContact };

  function fieldError(name, msg) {
    var el = $('#err-' + name);
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
    if (inputs[name]) inputs[name].classList.toggle('has-error', Boolean(msg));
  }
  function clearErrors() { fields.forEach(function (f) { fieldError(f, ''); }); }

  function paintAvatar(el, url, initials) {
    el.textContent = '';
    if (url) { var img = document.createElement('img'); img.alt = ''; img.src = url; el.appendChild(img); }
    else el.textContent = initials;
  }
  function liveInitials() {
    var f = (inFirst.value.trim()[0] || cur.initials[0] || 'S'), l = (inLast.value.trim()[0] || '');
    return (f + l).toUpperCase();
  }
  function dropPreview() {
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    pendingFile = null; fileInput.value = '';
  }
  // Fill the modal from the saved values and discard any unsaved photo.
  // The red * next to a required label shows only while that field is empty.
  function syncReq() {
    [inContact].forEach(function (i) {
      var f = i.closest('.pf-field');
      if (f) f.classList.toggle('has-value', i.value.trim() !== '');
    });
  }
  inContact.addEventListener('input', syncReq);

  function resetForm() {
    dropPreview(); clearErrors();
    inFirst.value = cur.firstName || ''; inMiddle.value = cur.middleName || ''; inLast.value = cur.lastName || ''; inContact.value = cur.contact || '';
    syncReq();
    paintAvatar(editAvatar, cur.avatarUrl, cur.initials);
  }

  function openModal() {
    resetForm();
    clearTimeout(closeTimer);
    overlay.hidden = false;
    document.body.classList.add('pf-lock');
    void overlay.offsetWidth;                       // let the browser paint the closed state first
    overlay.classList.add('is-open');
    inContact.focus();
  }
  function closeModal() {
    if (saving) return;
    overlay.classList.remove('is-open');
    document.body.classList.remove('pf-lock');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimer = setTimeout(function () { overlay.hidden = true; resetForm(); }, reduce ? 0 : 240);
    editBtn.focus();
  }

  editBtn.addEventListener('click', openModal);
  $('#pfEditX').addEventListener('click', closeModal);
  $('#pfEditCancel').addEventListener('click', closeModal);
  // Backdrop click closes only when the press AND the release both happened on the backdrop.
  var downOnOverlay = false;
  overlay.addEventListener('mousedown', function (e) { downOnOverlay = e.target === overlay; });
  overlay.addEventListener('touchstart', function (e) { downOnOverlay = e.target === overlay; }, { passive: true });
  overlay.addEventListener('click', function (e) { if (e.target === overlay && downOnOverlay) closeModal(); downOnOverlay = false; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !overlay.hidden) closeModal(); });

  // Keep focus inside the modal.
  overlay.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab') return;
    var f = overlay.querySelectorAll('button:not([disabled]), input:not([readonly]):not([hidden]):not([type=file])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // Until a photo exists, the avatar shows initials that follow the name being typed.
  [inFirst, inLast].forEach(function (i) {
    i.addEventListener('input', function () { if (!pendingFile && !cur.avatarUrl) paintAvatar(editAvatar, '', liveInitials()); });
  });

  // ---------- Photo picker ----------
  uploadBtn.addEventListener('click', function () { fileInput.click(); });
  editAvatar.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var f = fileInput.files && fileInput.files[0];
    fieldError('avatar', '');
    if (!f) return;
    if (!/\.(jpe?g|jfif|pjpeg|pjp|apng|png|gif|webp|bmp|avif|ico)$/i.test(f.name) || !/^image\//.test(f.type)) { dropPreview(); fieldError('avatar', 'Please choose a valid image file.'); return; }
    if (f.size > MAX_BYTES) { dropPreview(); fieldError('avatar', 'That photo is too large. The maximum size is 10 MB.'); return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    pendingFile = f; previewUrl = URL.createObjectURL(f);
    paintAvatar(editAvatar, previewUrl, '');
  });

  // ---------- Save ----------
  function validate() {
    clearErrors();
    var bad = null;
    function err(f, m) { fieldError(f, m); if (!bad) bad = inputs[f]; }
    var ct = inContact.value.trim();
    var d = ct.replace(/[\s\-().]/g, '');
    if (d.indexOf('+63') === 0) d = '0' + d.slice(3); else if (/^63\d{10}$/.test(d)) d = '0' + d.slice(2);
    if (!ct) err('contact', 'Contact number is required.'); else if (!/^09\d{9}$/.test(d)) err('contact', 'Enter a valid mobile number, e.g. 0917 123 4567.');
    if (bad) bad.focus();
    return !bad;
  }

  function applyProfile(p) {
    cur = { firstName: p.firstName, middleName: p.middleName, lastName: p.lastName, contact: p.contact, initials: p.initials, avatarUrl: p.avatarUrl };
    // My Profile page
    $('#pfIdName').textContent = p.fullName;
    $('#f-name').value = p.fullName;
    $('#f-contact').value = p.contact;
    paintAvatar($('#pfIdAvatar'), p.avatarUrl, p.initials);
    // Navbar (same avatar + name on every student page)
    var hdrAv = document.getElementById('sdHdrAvatar'), hdrName = document.getElementById('sdHdrName');
    if (hdrAv) paintAvatar(hdrAv, p.avatarUrl, p.initials);
    if (hdrName) hdrName.textContent = p.fullName;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (saving || !validate()) return;
    saving = true; saveBtn.disabled = true; saveBtn.textContent = 'Saving\u2026';
    var fd = new FormData();
    fd.append('contact', inContact.value);
    if (pendingFile) fd.append('avatar', pendingFile);
    fetch('/student/profile', { method: 'POST', credentials: 'same-origin', headers: { 'Accept': 'application/json' }, body: fd })
      .then(handle)
      .then(function (res) {
        saving = false;
        if (res.ok) {
          applyProfile(res.profile);
          closeModal();
          notify('ok', res.message);
        } else {
          if (res.field && fields.indexOf(res.field) > -1) { fieldError(res.field, res.error); if (inputs[res.field]) inputs[res.field].focus(); }
          else notify('error', res.error || 'Your changes could not be saved.');
        }
      })
      .catch(function () { saving = false; notify('error', 'Network problem. Your changes were not saved.'); })
      .then(function () { saving = false; saveBtn.disabled = false; saveBtn.textContent = 'Save Changes'; });
  });

  // ---------- Change password dialog ----------
  var modal = $('#pfPwModal'), pwForm = $('#pfPwForm'), pwCancel = $('#pfPwCancel'), pwSave = $('#pfPwSave');
  var pwFields = ['current_password', 'password', 'confirm_password'];
  function pwErr(name, msg) {
    var el = $('#err-' + name); if (el) { el.textContent = msg || ''; el.hidden = !msg; }
    var input = pwForm.elements[name]; if (input) input.classList.toggle('has-error', Boolean(msg));
  }
  function showPw(show) {
    modal.hidden = !show;
    if (show) {
      pwForm.reset(); pwForm.hidden = false; $('#pfPwIntro').hidden = false; $('#pfPwTitle').hidden = false; $('#pfPwDone').hidden = true;
      pwFields.forEach(function (f) { pwErr(f, ''); }); $('#pw-current').focus();
    }
    else pwOpen.focus();
  }
  $('#pfPwDoneBtn').addEventListener('click', function () { showPw(false); });
  pwOpen.addEventListener('click', function () { showPw(true); });
  pwCancel.addEventListener('click', function () { showPw(false); });
  // Close on a backdrop click only when the press AND the release both happened on the backdrop,
  // so dragging/selecting text inside an input and letting go outside the card never closes it.
  var downOnBackdrop = false;
  modal.addEventListener('mousedown', function (e) { downOnBackdrop = e.target === modal; });
  modal.addEventListener('touchstart', function (e) { downOnBackdrop = e.target === modal; }, { passive: true });
  modal.addEventListener('click', function (e) { if (e.target === modal && downOnBackdrop) showPw(false); downOnBackdrop = false; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) showPw(false); });

  pwForm.addEventListener('submit', function (e) {
    e.preventDefault();
    pwFields.forEach(function (f) { pwErr(f, ''); });
    pwSave.disabled = true;
    var data = {};
    pwFields.forEach(function (f) { data[f] = pwForm.elements[f].value; });
    post('/student/profile/password', data)
      .then(function (res) {
        if (res.ok) { pwForm.reset(); pwForm.hidden = true; $('#pfPwIntro').hidden = true; $('#pfPwTitle').hidden = true; $('#pfPwDone').hidden = false; $('#pfPwDoneBtn').focus(); }
        else { if (res.field) pwErr(res.field, res.error); else notify('error', res.error); }
      })
      .catch(function () { notify('error', 'Network problem. Your password was not changed.'); })
      .then(function () { pwSave.disabled = false; });
  });
})();
