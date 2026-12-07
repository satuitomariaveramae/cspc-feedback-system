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
  var inFirst = $('#e-first'), inMiddle = $('#e-middle'), inLast = $('#e-last'), inContact = $('#e-contact'), inSid = $('#e-sid');
  var inYear = $('#e-year'), inSection = $('#e-section');
  var fileInput = $('#pfAvatarInput'), uploadBtn = $('#pfUploadBtn'), removeBtn = $('#pfRemoveBtn'), editAvatar = $('#pfEditAvatar');
  var cur = window.__PF || {};          // what is saved right now
  var DATA = window.__PROGRAMS || { colleges: [], yearLevels: [] };
  var pendingFile = null, previewUrl = null, removeFlag = false, saving = false, closeTimer;
  var MAX_BYTES = 10 * 1024 * 1024;
  var fields = ['first_name', 'middle_name', 'last_name', 'student_id', 'college', 'course', 'year_level', 'section', 'contact', 'avatar'];
  var inputs = { first_name: inFirst, middle_name: inMiddle, last_name: inLast, student_id: inSid, section: inSection, contact: inContact };

  function fieldError(name, msg) {
    var el = $('#err-' + name);
    if (el) { el.textContent = msg || ''; el.hidden = !msg; }
    var i = inputs[name]; if (i) i.classList.toggle('has-error', Boolean(msg));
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
  // ---------- Searchable dropdowns (College / Department -> Course / Program) ----------
  function Combo(root, getItems, onPick) {
    var input = root.querySelector('input'), list = root.querySelector('.pf-cb-list');
    var items = [], active = -1, picked = null;      // picked = the item currently chosen
    input.readOnly = true; input.classList.add('pf-cb-input');   // pick from the list only: nothing can be typed
    function render(filter) {
      var q = (filter || '').trim().toLowerCase();
      items = getItems().filter(function (it) { return !q || it.search.indexOf(q) > -1; });
      list.textContent = '';
      if (!items.length) { var e = document.createElement('li'); e.className = 'pf-cb-empty'; e.textContent = 'No match found'; list.appendChild(e); active = -1; return; }
      items.forEach(function (it, i) {
        var li = document.createElement('li');
        li.className = 'pf-cb-opt'; li.setAttribute('role', 'option'); li.id = list.id + '-' + i;
        li.setAttribute('aria-selected', picked && picked.value === it.value ? 'true' : 'false');
        var t = document.createElement('span'); t.textContent = it.label; li.appendChild(t);
        if (it.tag) { var g = document.createElement('small'); g.textContent = it.tag; li.appendChild(g); }
        li.addEventListener('mousedown', function (e) { e.preventDefault(); choose(it); });
        list.appendChild(li);
      });
      setActive(picked ? items.findIndex(function (x) { return x.value === picked.value; }) : 0);
    }
    function setActive(i) {
      var opts = list.querySelectorAll('.pf-cb-opt');
      opts.forEach(function (o) { o.classList.remove('is-active'); });
      active = i;
      if (i >= 0 && opts[i]) { opts[i].classList.add('is-active'); opts[i].scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', opts[i].id); }
    }
    // The list floats (position: fixed) so the modal body can't clip it or stretch; it scrolls inside its own box.
    function place() {
      var r = input.getBoundingClientRect(), gap = 6, pad = 10;
      // Stay inside the modal (and the screen): never spill past its edges.
      var modal = root.closest('.pf-modal'), mr = modal ? modal.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      var lo = Math.max(0, mr.top), hi = Math.min(window.innerHeight, mr.bottom);
      var below = hi - r.bottom - gap - pad, above = r.top - lo - gap - pad;
      // Show exactly four options, then scroll for the rest.
      var opts = list.querySelectorAll('.pf-cb-opt'), want = 0;
      for (var n = 0; n < Math.min(4, opts.length); n++) want += opts[n].offsetHeight;
      want = want ? want + 14 : 56;                                // + list padding/border
      var up = below < want && above > below;                      // flip upward when there is little room below
      var h = Math.max(60, Math.min(want, up ? above : below));
      list.style.left = r.left + 'px'; list.style.width = r.width + 'px';
      list.style.maxHeight = h + 'px';
      if (up) { list.style.top = 'auto'; list.style.bottom = (window.innerHeight - r.top + gap) + 'px'; }
      else { list.style.bottom = 'auto'; list.style.top = (r.bottom + gap) + 'px'; }
    }
    var body = root.closest('.pf-m-body');
    function onMove() { if (!list.hidden) place(); }
    function open() {
      if (input.disabled) return;
      render(''); list.hidden = false; place();
      root.classList.add('is-open'); input.setAttribute('aria-expanded', 'true');
      window.addEventListener('resize', onMove);
      if (body) body.addEventListener('scroll', onMove);
    }
    function close() {
      list.hidden = true; root.classList.remove('is-open'); input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.value = picked ? picked.label : '';
      window.removeEventListener('resize', onMove);
      if (body) body.removeEventListener('scroll', onMove);
    }
    function choose(it) { var changed = !picked || picked.value !== it.value; picked = it; close(); onPick(it, changed); }
    input.addEventListener('focus', function () { open(); });
    // Click toggles: a click while the list is open closes it again (focus alone already opens it).
    var wasOpen = false;
    input.addEventListener('mousedown', function () { wasOpen = !list.hidden; });
    input.addEventListener('click', function () { if (wasOpen) close(); else if (list.hidden) open(); wasOpen = false; });
    input.addEventListener('input', function () { if (list.hidden) open(); render(input.value); place(); });
    input.addEventListener('blur', function () { close(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) open(); else setActive(Math.min(active + 1, items.length - 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (!list.hidden) setActive(Math.max(active - 1, 0)); }
      else if (e.key === 'Enter') { if (!list.hidden) { e.preventDefault(); if (items[active]) choose(items[active]); } }
      else if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); close(); }
    });
    return {
      input: input,
      get: function () { return picked; },
      set: function (it) { picked = it || null; input.value = picked ? picked.label : ''; },
      setDisabled: function (d, ph) { input.disabled = d; if (ph) input.placeholder = ph; }
    };
  }

  var collegeItems = DATA.colleges.map(function (c) {
    return { value: c.name, label: c.label, tag: '', search: (c.name + ' ' + c.code).toLowerCase(), data: c };
  });
  function courseItemsFor(college) {
    if (!college) return [];
    return college.data.programs.map(function (p) {
      return { value: p.name, label: p.name, tag: '', search: p.name.toLowerCase(), abbr: p.abbr };
    });
  }
  var collegeCb = Combo($('#cb-college'), function () { return collegeItems; }, function (it, changed) {
    if (changed) { courseCb.set(null); fieldError('course', ''); }      // a different college clears the course
    fieldError('college', '');
    courseCb.setDisabled(false, 'Select your course');
    syncReq();
  });
  var courseCb = Combo($('#cb-course'), function () { return courseItemsFor(collegeCb.get()); }, function () { fieldError('course', ''); syncReq(); });
  var yearItems = DATA.yearLevels.map(function (y) { return { value: y, label: y, tag: '', search: y.toLowerCase() }; });
  var yearCb = Combo($('#cb-year'), function () { return yearItems; }, function () { fieldError('year_level', ''); syncReq(); });
  inputs.year_level = yearCb.input;
  inputs.college = collegeCb.input; inputs.course = courseCb.input;
  collegeCb.input.addEventListener('input', function () { fieldError('college', ''); });
  courseCb.input.addEventListener('input', function () { fieldError('course', ''); });
  inSection.addEventListener('input', function () { fieldError('section', ''); });

  // The red * next to a required label shows only while that field is empty.
  function syncReq() {
    var state = [
      [collegeCb.input, Boolean(collegeCb.get())],
      [courseCb.input, Boolean(courseCb.get())],
      [yearCb.input, Boolean(yearCb.get())],
      [inContact, inContact.value.trim() !== '']
    ];
    state.forEach(function (x) {
      var f = x[0].closest('.pf-field');
      if (f) f.classList.toggle('has-value', x[1]);
    });
  }
  inContact.addEventListener('input', syncReq);

  function updatePhotoButtons() {
    var hasPhoto = Boolean(pendingFile) || (Boolean(cur.avatarUrl) && !removeFlag);
    removeBtn.hidden = !hasPhoto;
  }

  // Fill the modal from the saved values and discard any unsaved changes.
  function resetForm() {
    dropPreview(); clearErrors(); removeFlag = false;
    inFirst.value = cur.firstName || ''; inMiddle.value = cur.middleName || ''; inLast.value = cur.lastName || '';
    inContact.value = cur.contact || ''; inSid.value = cur.studentId || '';
    yearCb.set(yearItems.filter(function (y) { return y.value === cur.yearLevel; })[0] || null); inSection.value = cur.section || '';
    var col = collegeItems.filter(function (c) { return c.value === cur.college; })[0] || null;
    collegeCb.set(col);
    var crs = courseItemsFor(col).filter(function (c) { return c.value === cur.course; })[0] || null;
    courseCb.set(crs);
    courseCb.setDisabled(!col, col ? 'Select your course' : 'Select a college first');
    syncReq();
    paintAvatar(editAvatar, cur.avatarUrl, cur.initials);
    updatePhotoButtons();
  }

  function openModal() {
    resetForm();
    clearTimeout(closeTimer);
    overlay.hidden = false;
    document.body.classList.add('pf-lock');
    void overlay.offsetWidth;                       // let the browser paint the closed state first
    overlay.classList.add('is-open');
    uploadBtn.focus();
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
    var f = overlay.querySelectorAll('button:not([disabled]):not([hidden]), input:not([readonly]):not([disabled]):not([hidden]):not([type=file]), select:not([disabled])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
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
    pendingFile = f; previewUrl = URL.createObjectURL(f); removeFlag = false;
    paintAvatar(editAvatar, previewUrl, '');     // preview before saving
    updatePhotoButtons();
  });
  removeBtn.addEventListener('click', function () {
    dropPreview(); fieldError('avatar', '');
    removeFlag = Boolean(cur.avatarUrl);          // only needs to tell the server when a saved photo exists
    paintAvatar(editAvatar, '', cur.initials);    // default avatar
    updatePhotoButtons();
  });

  // ---------- Save ----------
  function validate() {
    clearErrors();
    var bad = null;
    function err(f, m) { fieldError(f, m); if (!bad) bad = inputs[f]; }
    if (!inFirst.value.trim()) err('first_name', 'Please enter your first name.');
    if (!inLast.value.trim()) err('last_name', 'Please enter your last name.');
    if (!/^[A-Za-z0-9-]{3,20}$/.test(inSid.value.trim())) err('student_id', 'Student ID may only contain letters, numbers and hyphens (3-20 characters).');
    var col = collegeCb.get(), crs = courseCb.get();
    if (!col) err('college', 'Please select your College / Department from the list.');
    if (!crs) err('course', col ? 'Please select your Course / Program from the list.' : 'Select a college first, then your course.');
    else if (col && !courseItemsFor(col).some(function (c) { return c.value === crs.value; })) err('course', 'That course does not belong to the selected college.');
    if (!yearCb.get()) err('year_level', 'Please select your Year Level.');
    var sec = inSection.value.trim();
    if (sec && !/^[A-Za-z0-9][A-Za-z0-9 .\-\/]*$/.test(sec)) err('section', 'Block may only contain letters, numbers, spaces, dots, dashes and slashes.');
    var ct = inContact.value.trim();
    var d = ct.replace(/[\s\-().]/g, '');
    if (d.indexOf('+63') === 0) d = '0' + d.slice(3); else if (/^63\d{10}$/.test(d)) d = '0' + d.slice(2);
    if (!ct) err('contact', 'Contact number is required.'); else if (!/^09\d{9}$/.test(d)) err('contact', 'Enter a valid mobile number, e.g. 0917 123 4567.');
    if (bad) bad.focus();
    return !bad;
  }

  function applyProfile(p) {
    cur = { studentId: p.studentId, firstName: p.firstName, middleName: p.middleName, lastName: p.lastName, contact: p.contact, initials: p.initials, avatarUrl: p.avatarUrl,
            college: p.college, collegeLabel: p.collegeLabel, course: p.course, courseAbbr: p.courseAbbr, yearLevel: p.yearLevel, section: p.section };
    // My Profile page: summary card + Student Information
    $('#pfIdName').textContent = p.fullName;
    $('#pfIdSub').textContent = ['Student', p.courseAbbr, p.yearLevel].filter(Boolean).join(' \u00b7 ');
    $('#f-name').value = p.fullName;
    $('#f-sid').value = p.studentId;
    $('#f-college').value = p.collegeLabel; $('#f-college').title = p.collegeLabel;
    $('#f-course').value = p.course; $('#f-course').title = p.course;
    $('#f-year').value = p.yearLevel;
    $('#f-section').value = p.section;
    $('#f-contact').value = p.contact;
    paintAvatar($('#pfIdAvatar'), p.avatarUrl, p.initials);
    // Navbar (same avatar, name and program on every student page)
    var hdrAv = document.getElementById('sdHdrAvatar'), hdrName = document.getElementById('sdHdrName');
    var hdrProg = document.getElementById('sdHdrProg'), hdrProgWrap = document.getElementById('sdHdrProgWrap');
    if (hdrAv) paintAvatar(hdrAv, p.avatarUrl, p.initials);
    if (hdrName) hdrName.textContent = p.fullName;
    if (hdrProg) { hdrProg.textContent = p.courseAbbr || ''; if (hdrProgWrap) hdrProgWrap.hidden = !p.courseAbbr; }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (saving || !validate()) return;
    saving = true; saveBtn.disabled = true; saveBtn.textContent = 'Saving\u2026';
    var fd = new FormData();
    fd.append('first_name', inFirst.value.trim()); fd.append('middle_name', inMiddle.value.trim()); fd.append('last_name', inLast.value.trim());
    fd.append('student_id', inSid.value.trim());
    fd.append('contact', inContact.value);
    fd.append('college', collegeCb.get().value);
    fd.append('course', courseCb.get().value);
    fd.append('year_level', yearCb.get().value);
    fd.append('section', inSection.value.trim());
    if (pendingFile) fd.append('avatar', pendingFile);
    else if (removeFlag) fd.append('remove_avatar', '1');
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
  // Live password rules (same four rules the server enforces, same as Register / Forgot password)
  var pwNew = $('#pw-new'), pwConfirm = $('#pw-confirm'), meter = $('#pfPwMeter'), mFill = $('#pfPwFill'), mLabel = $('#pfPwLabel'), mBar = $('#pfPwBar'), mMatch = $('#pfPwMatch');
  var LEVELS = [null, { name: 'Weak', pct: 25 }, { name: 'Fair', pct: 50 }, { name: 'Good', pct: 75 }, { name: 'Strong', pct: 100 }];
  function pwChecks(pw) { return { len: pw.length >= 8, 'case': /[a-z]/.test(pw) && /[A-Z]/.test(pw), num: /\d/.test(pw), sym: /[^A-Za-z0-9\s]/.test(pw) }; }
  function updatePwMeter() {
    var pw = pwNew.value, c = pwChecks(pw), n = (c.len ? 1 : 0) + (c['case'] ? 1 : 0) + (c.num ? 1 : 0) + (c.sym ? 1 : 0);
    var lv = pw ? Math.max(1, n) : 0, L = LEVELS[lv];
    meter.setAttribute('data-level', lv);
    mFill.style.width = (L ? L.pct : 0) + '%'; mLabel.textContent = L ? L.name : ''; mBar.setAttribute('aria-valuenow', L ? L.pct : 0);
    Array.prototype.forEach.call(meter.querySelectorAll('[data-req]'), function (li) { li.classList.toggle('is-met', Boolean(c[li.getAttribute('data-req')])); });
  }
  function updatePwMatch() {
    var b = pwConfirm.value;
    if (!b) { mMatch.hidden = true; return; }
    var ok = pwNew.value === b;
    mMatch.hidden = false; mMatch.className = 'pf-match ' + (ok ? 'is-ok' : 'is-bad'); mMatch.textContent = ok ? 'Passwords match' : 'Passwords do not match';
  }
  pwNew.addEventListener('input', function () { updatePwMeter(); updatePwMatch(); });
  pwConfirm.addEventListener('input', updatePwMatch);

  function showPw(show) {
    modal.hidden = !show;
    if (show) {
      pwForm.reset(); pwForm.hidden = false; $('#pfPwIntro').hidden = false; $('#pfPwTitle').hidden = false; $('#pfPwDone').hidden = true;
      pwFields.forEach(function (f) { pwErr(f, ''); }); updatePwMeter(); updatePwMatch(); $('#pw-current').focus();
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
