// Confirmation page: copy the ticket number.
(function () {
  'use strict';
  var btn = document.getElementById('copyTicket');
  if (!btn) return;
  var label = btn.querySelector('span');
  function done(ok) {
    label.textContent = ok ? 'Copied!' : 'Press Ctrl+C';
    setTimeout(function () { label.textContent = 'Copy'; }, 1800);
  }
  btn.addEventListener('click', function () {
    var text = btn.getAttribute('data-ticket');
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      return;
    }
    var t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(t); done(ok);
  });
})();
