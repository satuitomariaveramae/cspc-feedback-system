// Persistent authentication shell for Login, Registration and Terms and Conditions.
//
// WHY: every Login <-> Register <-> Terms click used to be a full page load, so the browser tore
// down and rebuilt the header, the gradient background and the whole hero illustration each time
// (that is the flicker). The server pages are unchanged and still work on their own (direct links,
// refresh, no JavaScript); this script just stops the browser from throwing the shared layout away:
//
//   Login <-> Register : only the right-hand panel (.lg-side) is replaced.
//   Register -> Terms  : only <main> changes; the header and background stay. The Registration
//                        content is kept (detached, not destroyed), so every typed value is still
//                        there when the student comes back.
//   Register (submit)  : sent with fetch(); the loading state and any server message appear inside
//                        the panel. On success the Login panel is shown. No reload.
(function () {
  var ROUTES = { '/student/login': 'login', '/student/register': 'register', '/terms': 'terms' };
  var mainEl = document.querySelector('main.lg-main, main#main');
  if (!mainEl || !window.fetch || !window.DOMParser || !window.history.pushState) return;

  var stash = null;          // detached <main> children of the Registration view while Terms is open
  var busy = false;

  function viewOf(url) {
    var u = new URL(url, location.href);
    if (u.origin !== location.origin) return null;
    return ROUTES[u.pathname.replace(/\/+$/, '') || '/'] || null;
  }
  function currentView() { return document.body.getAttribute('data-auth-view'); }

  function afterSwap(view) {
    if (window.CSPCStudent) window.CSPCStudent.initFlash();
    if (view === 'register') {
      if (window.CSPCRegister) window.CSPCRegister.init();
      else loadRegisterScript();
    }
  }

  // The Login page does not include student-register.js, so when Register is swapped in from
  // Login the script is loaded on demand (it binds the password meter + validation by itself).
  var registerScriptLoading = false;
  function loadRegisterScript() {
    if (registerScriptLoading) return;
    registerScriptLoading = true;
    var sc = document.createElement('script');
    sc.src = '/js/student-register.js';
    sc.onload = function () { registerScriptLoading = false; if (window.CSPCRegister) window.CSPCRegister.init(); };
    sc.onerror = function () { registerScriptLoading = false; };
    document.body.appendChild(sc);
  }

  // The header itself never changes; only its single button follows the page:
  // Terms -> "Back to Registration", every other page -> "Back to Home".
  function syncHeaderButton(doc) {
    var mine = document.querySelector('.lp-nav .lg-back'), theirs = doc.querySelector('.lp-nav .lg-back');
    if (!mine || !theirs) return;
    if (mine.getAttribute('href') !== theirs.getAttribute('href')) mine.setAttribute('href', theirs.getAttribute('href'));
    if (mine.innerHTML !== theirs.innerHTML) mine.innerHTML = theirs.innerHTML;
    if (theirs.hasAttribute('data-auth-nav')) mine.setAttribute('data-auth-nav', ''); else mine.removeAttribute('data-auth-nav');
  }
  function setHeaderHome() {
    var b = document.querySelector('.lp-nav .lg-back');
    if (!b) return;
    b.setAttribute('href', '/'); b.innerHTML = '&larr; Back to Home'; b.removeAttribute('data-auth-nav');
  }

  function applyBody(doc) {
    syncHeaderButton(doc);
    document.body.className = doc.body.className;
    document.body.setAttribute('data-auth-view', doc.body.getAttribute('data-auth-view') || '');
    if (doc.title) document.title = doc.title;
  }

  function fetchDoc(url, options) {
    options = options || {};
    options.credentials = 'same-origin';
    options.headers = Object.assign({ 'X-Requested-With': 'auth-shell' }, options.headers || {});
    return fetch(url, options).then(function (res) {
      return res.text().then(function (html) {
        return { res: res, doc: new DOMParser().parseFromString(html, 'text/html'), url: res.url };
      });
    });
  }

  // Put a fetched page into the live document, touching as little as possible.
  function render(doc, from, to) {
    if ((from === 'login' || from === 'register') && (to === 'login' || to === 'register')) {
      // same header + same hero: replace the right-hand panel only
      var oldSide = mainEl.querySelector('.lg-side'), newSide = doc.querySelector('.lg-side');
      if (!oldSide || !newSide) return false;
      oldSide.replaceWith(document.importNode(newSide, true));
    } else {
      var next = doc.querySelector('main');
      if (!next) return false;
      mainEl.replaceChildren.apply(mainEl, Array.prototype.map.call(next.childNodes, function (n) { return document.importNode(n, true); }));
      mainEl.className = next.className;
    }
    applyBody(doc);
    return true;
  }

  function goto(url, opts) {
    opts = opts || {};
    var to = viewOf(url), from = currentView();
    if (!to || !from || busy) { location.href = url; return; }
    busy = true;

    // Registration content parked while the Terms page was open: put it straight back.
    if (to === 'register' && stash && from === 'terms') {
      mainEl.replaceChildren.apply(mainEl, stash);
      mainEl.className = stash.mainClass || 'lg-main';
      document.body.className = stash.bodyClass || 'lp lg lg-fp lg-reg';
      document.body.setAttribute('data-auth-view', 'register');
      setHeaderHome();
      document.title = stash.title || document.title;
      stash = null;
      if (opts.push !== false) history.pushState({ v: 'register' }, '', url);
      window.scrollTo(0, 0);
      busy = false;
      return;
    }

    fetchDoc(url).then(function (r) {
      var finalView = viewOf(r.url);
      if (!finalView || r.res.status >= 500) { location.href = url; return; }   // e.g. redirected to the dashboard
      if (from === 'register' && to === 'terms') {
        stash = Array.prototype.slice.call(mainEl.childNodes);
        stash.title = document.title;
        stash.mainClass = mainEl.className;          // the <main> layout class (grid, width, centering) is part of the view
        stash.bodyClass = document.body.className;
        mainEl.replaceChildren();          // detach (keeps the nodes and their typed values alive)
      } else if (from === 'register') {
        stash = null;
      }
      if (!render(r.doc, from, finalView)) { location.href = url; return; }
      if (opts.push !== false) history.pushState({ v: finalView }, '', r.url);
      else if (r.url !== location.href) history.replaceState({ v: finalView }, '', r.url);
      if (finalView === 'terms') window.scrollTo(0, 0);
      afterSwap(finalView);
    }).catch(function () { location.href = url; })
      .then(function () { busy = false; });
  }

  // ---- links marked data-auth-nav ----
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[data-auth-nav]');
    if (!a || a.target === '_blank') return;
    e.preventDefault();
    goto(a.href);
  });

  // ---- browser Back / Forward ----
  window.addEventListener('popstate', function () {
    var to = viewOf(location.href);
    if (!to) { location.reload(); return; }
    if (to === currentView()) return;
    goto(location.href, { push: false });
  });
  history.replaceState({ v: currentView() }, '', location.href);

  // ---- in-panel form submission (Register and Login) ----
  function setLoading(form, on) {
    var btn = form.querySelector('button[type="submit"]');
    if (!btn) return;
    if (!btn.getAttribute('data-label')) btn.setAttribute('data-label', btn.textContent.trim());
    form.setAttribute('data-submitting', on ? '1' : '');
    if (!on) form.removeAttribute('data-submitting');
    btn.disabled = on;
    if (on) { btn.setAttribute('aria-busy', 'true'); btn.textContent = form.id === 'studentRegForm' ? 'Sending code\u2026' : 'Logging in\u2026'; }
    else { btn.removeAttribute('aria-busy'); btn.textContent = btn.getAttribute('data-label'); }
  }

  function showFlash(form, type, text) {
    var panel = form.closest('.lg-card');
    var old = panel.querySelector('.flash'); if (old) old.remove();
    var box = document.createElement('div');
    box.className = 'flash flash-' + type + ' glass'; box.id = 'flashMessage';
    var span = document.createElement('span'); span.textContent = text;
    var x = document.createElement('button'); x.type = 'button'; x.className = 'flash-close'; x.setAttribute('aria-label', 'Dismiss'); x.innerHTML = '&times;';
    box.appendChild(span); box.appendChild(x);
    form.parentNode.insertBefore(box, form);
    return box;
  }

  // Copy the server's messages (general flash + per-field errors) into the panel that is already
  // on screen, so typed values - including the passwords - are not thrown away.
  function applyServerErrors(form, doc) {
    var panel = form.closest('.lg-card');
    var oldFlash = panel.querySelector('.flash'); if (oldFlash) oldFlash.remove();
    var newFlash = doc.querySelector('.lg-card .flash');
    if (newFlash) form.parentNode.insertBefore(document.importNode(newFlash, true), form);
    var firstField = null;
    Array.prototype.forEach.call(doc.querySelectorAll('.lg-card .fx-error'), function (n) {
      var mine = document.getElementById(n.id);
      if (!mine) return;
      if (n.hidden) return;
      mine.textContent = n.textContent; mine.hidden = false;
      if (!firstField) firstField = mine;
    });
    var target = firstField || panel.querySelector('.flash');
    if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (window.CSPCStudent) window.CSPCStudent.initFlash();
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || !form || (form.id !== 'studentRegForm' && form.id !== 'studentLoginForm')) return;
    if (form.getAttribute('data-submitting') === '1') { e.preventDefault(); return; }
    e.preventDefault();
    var from = currentView();
    setLoading(form, true);

    var body = new URLSearchParams(new FormData(form));
    fetchDoc(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function (r) {
      var finalView = viewOf(r.url);
      if (!finalView) { location.href = r.url; return; }           // logged in -> dashboard (full page, other layout)
      if (finalView !== from) {
        // Registered: show the Login panel (with its success message) in place
        if (render(r.doc, from, finalView)) {
          if (from === 'register' && window.CSPCRegister) window.CSPCRegister.clearDraft();
          stash = null;
          history.pushState({ v: finalView }, '', r.url);
          afterSwap(finalView);
          return;
        }
        location.href = r.url; return;
      }
      applyServerErrors(form, r.doc);
      setLoading(form, false);
    }).catch(function () {
      setLoading(form, false);
      showFlash(form, 'error', 'We could not reach the server. Please check your connection and try again.');
    });
  });
})();
