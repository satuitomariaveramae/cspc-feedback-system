// Student portal: header search/bell, department picker, recent-submissions filter.
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };

  // Expandable search in the header
  var search = $('#sdSearch'), sBtn = $('#sdSearchBtn'), sInput = $('#sdSearchInput');
  if (search && sBtn && sInput) {
    sBtn.addEventListener('click', function () {
      if (!search.classList.contains('open')) {
        search.classList.add('open');
        sInput.focus();
      } else if (sInput.value.trim()) {
        search.submit();
      } else {
        search.classList.remove('open');
      }
    });
    sInput.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { search.classList.remove('open'); sInput.blur(); }
    });
  }

  // Video thumbnails on dashboard cards: if the browser can't decode the file (e.g. some .mov),
  // drop the <video> and keep the play-icon tile.
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('sd-ft-vid')) t.remove();
  }, true);

  // Notification dropdown
  var bell = $('#sdBell'), panel = $('#sdNotifPanel');
  if (bell && panel) {
    var close = function () { panel.hidden = true; bell.setAttribute('aria-expanded', 'false'); };
    bell.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = panel.hidden;
      if (open) document.dispatchEvent(new CustomEvent('sd:menu-open', { detail: 'notif' }));
      panel.hidden = !open;
      bell.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('sd:menu-open', function (e) { if (e.detail !== 'notif') close(); });   // opening the profile menu closes the bell
    // Clicking a notification marks it as read (it stays in the list but turns white and the badge count drops), then opens the ticket.
    panel.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[data-notif]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      // Mark it read right away (gray -> white) and lower the badge count.
      var li = a.closest('li'), was = !!(li && li.classList.contains('is-unread'));
      if (li) { li.classList.remove('is-unread'); li.classList.add('is-read'); }
      var badge = $('#sdBadge');
      if (badge && was) { var left = (parseInt(badge.textContent, 10) || 1) - 1; if (left > 0) badge.textContent = left; else badge.remove(); setCount(Math.max(0, left)); }
      var go = function () { window.location.href = a.getAttribute('href'); }, done = false;
      var once = function () { if (!done) { done = true; go(); } };
      setTimeout(once, 1500);
      fetch('/student/notifications/' + encodeURIComponent(a.getAttribute('data-notif')) + '/read', { method: 'POST', credentials: 'same-origin' }).then(once, once);
    });
    // Automatic updates: poll the student's own notifications and redraw the list + badge when something changes.
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var setCount = function (n) {
      var pill = $('#sdNotifCount');
      if (!pill) return;
      pill.hidden = !(n > 0);
      pill.textContent = n + ' unread';
    };
    var lastSig = null;
    var render = function (items, total) {
      var unread = typeof total === 'number' ? total : items.filter(function (n) { return n.unread; }).length;
      var sig = JSON.stringify([unread, items.map(function (n) { return [n.nid, n.unread ? 1 : 0, n.ago, n.text]; })]);
      if (sig === lastSig) return;
      lastSig = sig;
      var badge = $('#sdBadge');
      if (unread > 0) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'sd-badge'; badge.id = 'sdBadge'; bell.appendChild(badge); }
        badge.textContent = unread;
      } else if (badge) badge.remove();
      setCount(unread);
      var ul = panel.querySelector('ul'), empty = panel.querySelector('.sd-notif-empty');
      if (!items.length) return;
      if (!ul) {
        ul = document.createElement('ul');
        var head = panel.querySelector('.sd-notif-head');
        head.parentNode.insertBefore(ul, empty || head.nextSibling);
        if (empty) empty.remove();
      }
      ul.innerHTML = items.map(function (n) {
        return '<li class="' + (n.unread ? 'is-unread' : 'is-read') + '"><a href="/student/track?ticket=' + encodeURIComponent(n.id) + '" data-notif="' + esc(n.nid) + '">' +
          '<span class="sd-notif-top"><b>' + esc(n.ticket_no) + '</b><em>' + esc(n.text) + '</em></span>' +
          '<span class="sd-notif-sub">' + esc(n.message) + '</span>' +
          '<span class="sd-notif-time">' + esc(n.when) + ' &middot; ' + esc(n.ago) + '</span></a></li>';
      }).join('');
    };
    var poll = function () {
      if (document.hidden) return;
      fetch('/student/notifications.json', { credentials: 'same-origin', cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && d.items) render(d.items, d.unread); })
        .catch(function () {});
    };
    setInterval(poll, 8000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) window.location.reload(); });   // Back button: show the fresh bell
    document.addEventListener('click', function (e) { if (!panel.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  }

  // "Select Department" pre-selects the college on the Submit Feedback form
  var dept = $('#sdDept'), submitBtn = $('#sdSubmitBtn');
  if (dept && submitBtn) {
    dept.addEventListener('change', function () {
      submitBtn.setAttribute('href', '/student/submit' + (dept.value ? '?college=' + encodeURIComponent(dept.value) : ''));
    });
  }

  // Recent Submissions tabs (All / Pending / In Progress / Resolved / Closed)
  var table = $('#sdRecentTable');
  if (table) {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.sd-tabs button[data-filter]'));
    var rows = Array.prototype.slice.call(table.querySelectorAll('tbody tr[data-group]'));
    var empty = $('#sdEmptyRow');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var f = tab.getAttribute('data-filter'), shown = 0;
        tabs.forEach(function (t) {
          var on = t === tab;
          t.classList.toggle('active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        rows.forEach(function (r) {
          var show = f === 'all' || r.getAttribute('data-group') === f;
          r.hidden = !show;
          if (show) shown++;
        });
        if (empty && rows.length) {
          empty.hidden = shown > 0;
          empty.firstElementChild.textContent = 'No submissions match this filter.';
        }
      });
    });
  }
})();
