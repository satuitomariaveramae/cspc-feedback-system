// Admin All Feedback: open uploaded images, videos and PDFs in a viewer (every file also has a Download button).
(function () {
  'use strict';
  var root = document.getElementById('admAttach');
  if (!root) return;
  var lb = document.createElement('div');
  lb.className = 'adm-lb'; lb.hidden = true;
  lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'File preview');
  lb.innerHTML = '<button type="button" class="adm-lb-close" aria-label="Close preview">&times;</button><div class="adm-lb-stage"></div>' +
    '<div class="adm-lb-bar"><span class="adm-lb-name"></span><a class="adm-lb-dl">Download</a></div>';
  document.body.appendChild(lb);
  var stage = lb.querySelector('.adm-lb-stage'), nameEl = lb.querySelector('.adm-lb-name'), dl = lb.querySelector('.adm-lb-dl'), last = null;
  function open(a) {
    var kind = a.getAttribute('data-kind'), src = a.getAttribute('data-src');
    var el = document.createElement(kind === 'video' ? 'video' : kind === 'pdf' ? 'iframe' : 'img');
    el.src = src;
    if (kind === 'video') { el.controls = true; el.autoplay = true; el.setAttribute('playsinline', ''); el.style.maxWidth = '92vw'; el.style.maxHeight = 'calc(100vh - 120px)'; el.style.borderRadius = '12px'; }
    if (kind === 'pdf') el.title = a.getAttribute('data-name'); else el.alt = a.getAttribute('data-name') || '';
    stage.innerHTML = ''; stage.className = 'adm-lb-stage adm-lb-' + kind; stage.appendChild(el);
    nameEl.textContent = a.getAttribute('data-name') || ''; dl.href = a.getAttribute('data-download');
    last = a; lb.hidden = false; lb.querySelector('.adm-lb-close').focus();
  }
  function close() { var v = stage.querySelector('video'); if (v) v.pause(); stage.innerHTML = ''; lb.hidden = true; if (last) last.focus(); }
  root.addEventListener('click', function (e) {
    var a = e.target.closest('.adm-thumb'); if (!a) return;
    var k = a.getAttribute('data-kind');
    if (k === 'image' || k === 'pdf' || k === 'video') { e.preventDefault(); open(a); }
  });
  lb.addEventListener('click', function (e) { if (e.target === lb || e.target.closest('.adm-lb-close')) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !lb.hidden) close(); });
})();
