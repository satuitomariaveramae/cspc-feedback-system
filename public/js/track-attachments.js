// Track Status: preview uploaded images and videos in a lightbox (documents open in a new tab).
(function () {
  'use strict';
  var grid = document.querySelector('.tk-attach-grid');
  if (!grid) return;

  var lb = document.createElement('div');
  lb.className = 'tk-lb'; lb.hidden = true;
  lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'File preview');
  lb.innerHTML = '<button type="button" class="tk-lb-close" aria-label="Close preview">' +
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>' +
    '<div class="tk-lb-stage"></div><div class="tk-lb-bar"><span class="tk-lb-name"></span><a class="tk-lb-dl">Download</a></div>';
  document.body.appendChild(lb);
  var stage = lb.querySelector('.tk-lb-stage'), nameEl = lb.querySelector('.tk-lb-name'), dl = lb.querySelector('.tk-lb-dl');
  var lastFocus = null;

  function open(a) {
    var kind = a.getAttribute('data-kind'), src = a.getAttribute('data-src');
    var el = document.createElement(kind === 'video' ? 'video' : kind === 'pdf' ? 'iframe' : 'img');
    el.src = src;
    if (kind === 'video') { el.controls = true; el.autoplay = true; el.setAttribute('playsinline', ''); }
    else if (kind === 'pdf') { el.title = a.getAttribute('data-name') || 'PDF'; el.style.cssText = 'width:min(1000px,92vw);height:calc(100vh - 120px);border:0;border-radius:12px;background:#fff'; }
    else el.alt = a.getAttribute('data-name') || '';
    stage.innerHTML = ''; stage.appendChild(el);
    nameEl.textContent = a.getAttribute('data-name') || '';
    dl.href = a.getAttribute('data-download');
    lastFocus = a; lb.hidden = false;
    lb.querySelector('.tk-lb-close').focus();
  }
  function close() {
    var v = stage.querySelector('video'); if (v) v.pause();
    stage.innerHTML = ''; lb.hidden = true;
    if (lastFocus) lastFocus.focus();
  }

  grid.addEventListener('click', function (e) {
    var a = e.target.closest('.tk-file');
    if (!a) return;
    var kind = a.getAttribute('data-kind');
    if (kind === 'image' || kind === 'video' || kind === 'pdf') { e.preventDefault(); open(a); }
    // documents fall through to the link (PDF opens in a new tab, DOCX downloads)
  });
  lb.addEventListener('click', function (e) { if (e.target === lb || e.target.closest('.tk-lb-close')) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !lb.hidden) close(); });
})();
