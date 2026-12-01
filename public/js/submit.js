(function () {
  'use strict';
  var form = document.getElementById('feedbackForm');
  if (!form) return;

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var DRAFT_KEY = 'cspc_feedback_draft_v1';

  // ---------- Toast ----------
  var toast = $('#toast'), toastTimer;
  function showToast(msg) {
    toast.textContent = msg; toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 2600);
  }

  // ---------- Anonymous toggle ----------
  var anon = $('#is_anonymous'), identity = $('#identityFields');
  function syncAnon() {
    var on = anon.checked;
    identity.hidden = on;
    $$('input', identity).forEach(function (i) { i.disabled = on; if (on) clearError(i); });
  }
  anon.addEventListener('change', syncAnon);

  // ---------- Character counter ----------
  var msg = $('#message'), count = $('#charCount');
  function syncCount() { count.textContent = msg.value.length; }
  msg.addEventListener('input', syncCount);

  // ---------- Star rating ----------
  var LABELS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  var starInputs = $$('#stars input'), starLabels = $$('#stars .star'), hint = $('#starHint');
  function paintStars(n) { starLabels.forEach(function (l, i) { l.classList.toggle('on', i < n); }); }
  function checkedStar() { var c = $('#stars input:checked'); return c ? parseInt(c.value, 10) : 0; }
  function syncStars() {
    var n = checkedStar();
    paintStars(n);
    hint.textContent = n ? n + ' out of 5 \u2014 ' + LABELS[n] : 'Click a star to rate';
  }
  starLabels.forEach(function (label, i) {
    label.addEventListener('mouseenter', function () { paintStars(i + 1); });
    label.addEventListener('click', function (e) {
      var input = starInputs[i];
      if (input.checked) { e.preventDefault(); input.checked = false; syncStars(); } // click again to clear
    });
  });
  $('#stars').addEventListener('mouseleave', function () { paintStars(checkedStar()); });
  starInputs.forEach(function (i) { i.addEventListener('change', syncStars); });

  // ---------- Send Files ----------
  var MAX_FILES = 5, MAX_MB = 30, MAX_BYTES = MAX_MB * 1024 * 1024;
  var OK_EXT = /\.(jpe?g|jfif|pjpeg|pjp|apng|png|gif|webp|bmp|dib|heic|heif|avif|tiff?|ico|jp2|jxl|mp4|m4v|mov|avi|webm|mkv|wmv|3gp|mpe?g|pdf|docx?|dotx?|docm|rtf|odt)$/i;
  var IMG_EXT = /\.(jpe?g|jfif|pjpeg|pjp|apng|png|gif|webp|bmp|avif|ico)$/i, VID_EXT = /\.(mp4|m4v|mov|webm)$/i;
  var fileInput = $('#attachments'), fileList = $('#sfList'), fileErr = $('#sfError'), drop = $('#sfDrop');
  var picked = [], previewUrls = [];
  function fmtSize(b) {
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
    return (b / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB';
  }
  function fileErrMsg(t) { if (t) { fileErr.textContent = t; fileErr.hidden = false; } else { fileErr.hidden = true; } }
  function syncInput() {
    try {
      var dt = new DataTransfer();
      picked.forEach(function (f) { dt.items.add(f); });
      fileInput.files = dt.files;
    } catch (_) { /* very old browsers: selection still works via the native input */ }
  }
  function kindOf(f) {
    if (IMG_EXT.test(f.name)) return 'image';
    if (VID_EXT.test(f.name)) return 'video';
    return 'doc';
  }
  function renderFiles() {
    previewUrls.forEach(function (u) { URL.revokeObjectURL(u); });
    previewUrls = [];
    fileList.innerHTML = '';
    picked.forEach(function (f, idx) {
      var li = document.createElement('li'); li.className = 'sf-item';
      var thumb = document.createElement('span'); thumb.className = 'sf-thumb';
      var k = kindOf(f);
      if (k === 'image' || k === 'video') {
        var url = URL.createObjectURL(f); previewUrls.push(url);
        var el = document.createElement(k === 'image' ? 'img' : 'video');
        el.src = url; el.alt = '';
        if (k === 'video') { el.muted = true; el.preload = 'metadata'; el.setAttribute('playsinline', ''); }
        thumb.appendChild(el);
      } else {
        var ext = (f.name.split('.').pop() || 'file').slice(0, 4).toUpperCase();
        var span = document.createElement('span'); span.className = 'sf-ext'; span.textContent = ext;
        thumb.appendChild(span);
      }
      var meta = document.createElement('span'); meta.className = 'sf-meta';
      var nm = document.createElement('span'); nm.className = 'sf-name'; nm.textContent = f.name; nm.title = f.name;
      var sz = document.createElement('span'); sz.className = 'sf-size'; sz.textContent = (f.name.split('.').pop() || '').toUpperCase() + ' \u00b7 ' + fmtSize(f.size);
      meta.appendChild(nm); meta.appendChild(sz);
      var rm = document.createElement('button');
      rm.type = 'button'; rm.className = 'sf-remove'; rm.setAttribute('aria-label', 'Remove ' + f.name);
      rm.innerHTML = '<svg class="icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      rm.addEventListener('click', function () { picked.splice(idx, 1); fileErrMsg(''); syncInput(); renderFiles(); });
      li.appendChild(thumb); li.appendChild(meta); li.appendChild(rm);
      fileList.appendChild(li);
    });
    var badge = $('#sfCount');
    if (badge) { badge.textContent = picked.length + (picked.length === 1 ? ' file' : ' files'); badge.hidden = !picked.length; }
  }
  function addFiles(list) {
    var problems = [];
    Array.prototype.slice.call(list).forEach(function (f) {
      var dup = picked.some(function (p) { return p.name === f.name && p.size === f.size && p.lastModified === f.lastModified; });
      if (dup) return;
      if (!OK_EXT.test(f.name)) { problems.push(f.name + ' is not a supported file type. Please attach an image, video, or PDF/Word document.'); return; }
      if (f.size > MAX_BYTES) { problems.push(f.name + ' is larger than ' + MAX_MB + ' MB (' + fmtSize(f.size) + ').'); return; }
      if (f.size === 0) { problems.push(f.name + ' is empty.'); return; }
      if (picked.length >= MAX_FILES) { problems.length || problems.push('You can attach up to ' + MAX_FILES + ' files.'); return; }
      picked.push(f);
    });
    fileErrMsg(problems.join(' '));
    syncInput(); renderFiles();
  }
  fileInput.addEventListener('change', function () { addFiles(fileInput.files); });
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('is-over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('is-over'); });
  });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
  function clearFiles() { picked = []; fileErrMsg(''); syncInput(); renderFiles(); }

  // ---------- Inline validation ----------
  function errEl(input) {
    var field = input.closest('.field');
    return field ? $('.field-error', field) : null;
  }
  function setError(input, text) {
    input.classList.add('is-invalid');
    input.setAttribute('aria-invalid', 'true');
    var e = errEl(input);
    if (e) { e.textContent = text; e.hidden = false; }
  }
  function clearError(input) {
    input.classList.remove('is-invalid');
    input.removeAttribute('aria-invalid');
    var e = errEl(input);
    if (e) e.hidden = true;
  }
  $$('input, select, textarea', form).forEach(function (el) {
    var ev = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, function () { clearError(el); });
  });

  var RULES = [
    ['full_name', 'Please enter your full name.', true],
    ['email', 'Please enter your email address.', true],
    ['college', 'Please select your college or department.', false],
    ['category', 'Please choose a category.', false],
    ['subject', 'Please add a short subject.', false],
    ['message', 'Please write your feedback.', false]
  ];
  var sending = false;
  form.addEventListener('submit', function (e) {
    var firstBad = null;
    RULES.forEach(function (r) {
      var el = document.getElementById(r[0]);
      if (r[2] && anon.checked) return;
      var v = (el.value || '').trim();
      var text = null;
      if (!v) text = r[1];
      else if (r[0] === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) text = 'Please enter a valid email address.';
      if (text) { setError(el, text); if (!firstBad) firstBad = el; }
    });
    if (firstBad) {
      e.preventDefault();
      firstBad.focus({ preventScroll: true });
      firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    e.preventDefault();
    if (sending) return; // duplicate-click guard
    sending = true;
    var btn = $('.btn-primary', form), label = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'Submitting\u2026';
    var bar = $('#sfProgress'), fill = $('#sfProgressFill'), txt = $('#sfProgressText');
    function done(errText) {
      sending = false; btn.disabled = false; btn.innerHTML = label; bar.hidden = true;
      if (errText) { showToast(errText); fileErrMsg(errText); fileErr.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }
    var xhr = new XMLHttpRequest();
    xhr.open('POST', form.getAttribute('action'));
    xhr.setRequestHeader('X-Requested-With', 'fetch');
    xhr.responseType = 'json';
    if (picked.length) {
      bar.hidden = false; fill.style.width = '0%';
      xhr.upload.onprogress = function (ev) {
        if (!ev.lengthComputable) return;
        var pct = Math.round(ev.loaded / ev.total * 100);
        fill.style.width = pct + '%'; txt.textContent = 'Uploading\u2026 ' + pct + '%';
      };
    }
    xhr.onload = function () {
      var r = xhr.response || {};
      if (xhr.status >= 200 && xhr.status < 300 && r.ok && r.redirect) {
        try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
        txt.textContent = 'Submitted! Redirecting\u2026'; fill.style.width = '100%';
        window.location.href = r.redirect;
      } else {
        done(r.error || 'Your feedback could not be submitted. Please try again.');
        if (/expired/i.test(r.error || '')) setTimeout(function () { window.location.reload(); }, 1500);
      }
    };
    xhr.onerror = function () { done('Network error \u2014 your feedback was not sent. Please check your connection and try again.'); };
    xhr.send(new FormData(form));
  });

  // ---------- Save / restore draft (stored only in this browser) ----------
  var FIELDS = ['full_name', 'student_id', 'email', 'college', 'category', 'subject', 'message'];
  function collect() {
    var d = { is_anonymous: anon.checked, feedback_type: ($('input[name="feedback_type"]:checked') || {}).value, rating: checkedStar() };
    FIELDS.forEach(function (f) { d[f] = document.getElementById(f).value; });
    return d;
  }
  function apply(d) {
    FIELDS.forEach(function (f) {
      var el = document.getElementById(f);
      if (d[f] == null || el.readOnly || (f === 'college' && el.getAttribute('data-preset'))) return; // keep account details / chosen department
      el.value = d[f];
    });
    anon.checked = !!d.is_anonymous;
    if (d.feedback_type) { var t = $('input[name="feedback_type"][value="' + d.feedback_type + '"]'); if (t) t.checked = true; }
    if (d.rating) { var s = document.getElementById('star_' + d.rating); if (s) s.checked = true; }
    syncAnon(); syncCount(); syncStars();
  }
  $('#saveDraft').addEventListener('click', function () {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(collect())); showToast(picked.length ? 'Draft saved. Attached files are not saved in drafts.' : 'Draft saved on this device'); }
    catch (_) { showToast('Could not save draft in this browser'); }
  });
  var notice = $('#draftNotice');
  try {
    var saved = localStorage.getItem(DRAFT_KEY);
    if (saved) { apply(JSON.parse(saved)); notice.hidden = false; }
  } catch (_) {}
  $('#discardDraft').addEventListener('click', function () {
    try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
    form.reset(); clearFiles(); syncAnon(); syncCount(); syncStars();
    notice.hidden = true;
    showToast('Draft discarded');
  });

  syncAnon(); syncCount(); syncStars();
})();
