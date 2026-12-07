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
      var li = a.closest('li'); if (li) { li.classList.remove('is-unread'); li.classList.add('is-read'); }
      var badge = $('#sdBadge');
      if (badge) { var left = panel.querySelectorAll('li.is-unread').length; if (left > 0) badge.textContent = left; else badge.remove(); }
      var go = function () { window.location.href = a.getAttribute('href'); }, done = false;
      var once = function () { if (!done) { done = true; go(); } };
      setTimeout(once, 1500);
      fetch('/student/notifications/' + encodeURIComponent(a.getAttribute('data-notif')) + '/read', { method: 'POST', credentials: 'same-origin' }).then(once, once);
    });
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
