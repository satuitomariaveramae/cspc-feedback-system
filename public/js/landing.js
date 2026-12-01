// Landing page behaviour: mobile menu, active nav link, load + scroll animations (Motion).
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- mobile menu ---- */
  var burger = document.getElementById('lpBurger');
  var menu = document.getElementById('lpMenu');
  if (burger && menu) {
    burger.addEventListener('click', function () {
      var open = menu.classList.toggle('is-open');
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) {
        menu.classList.remove('is-open');
        burger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ---- active nav link: follows the section in view / the clicked link ---- */
  var center = document.querySelector('.lp-links-center');
  var links = center ? Array.prototype.slice.call(center.querySelectorAll('a')) : [];
  var map = {};      // section id -> link
  links.forEach(function (a) {
    var href = a.getAttribute('href') || '';
    if (href.charAt(0) === '#') map[href.slice(1)] = a;
  });
  var current = null, ready = false, lockUntil = 0;

  // slide the single light-blue pill behind the active link (desktop only; CSS hides it on mobile)
  function placePill() {
    if (!center || !current) return;
    var w = current.offsetWidth;
    if (!w) return;
    center.style.setProperty('--pill-x', current.offsetLeft + 'px');
    center.style.setProperty('--pill-w', w + 'px');
    if (!ready) {
      center.classList.add('has-pill');
      ready = true;
      // enable the slide transition only after the first placement, so it doesn't fly in from 0
      requestAnimationFrame(function () { requestAnimationFrame(function () { center.classList.add('is-animated'); }); });
    }
  }
  function setActive(a) {
    if (!a) return;
    if (a !== current) {
      links.forEach(function (l) { l.classList.remove('is-active'); l.removeAttribute('aria-current'); });
      a.classList.add('is-active');
      a.setAttribute('aria-current', 'page');
      current = a;
    }
    placePill();
  }
  function lock() {
    lockUntil = Date.now() + 1200;               // ignore scroll-spy while a click scrolls the page
    if ('onscrollend' in window) {
      window.addEventListener('scrollend', function () { lockUntil = 0; }, { once: true });
    }
  }
  function atBottom() {
    return window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 4;
  }

  if (links.length) {
    // initial state from the URL (hash) – otherwise Home
    var h = (location.hash || '').slice(1);
    setActive(map[h] || map.home || links[0]);

    links.forEach(function (a) {
      a.addEventListener('click', function () {
        setActive(a);
        if ((a.getAttribute('href') || '').charAt(0) === '#') lock();
      });
    });

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        if (Date.now() < lockUntil) return;
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          if (map[en.target.id]) setActive(map[en.target.id]);
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      ['home', 'about', 'how'].forEach(function (id) {
        var sec = document.getElementById(id);
        if (sec && map[id]) io.observe(sec);
      });
      window.addEventListener('scroll', function () {
        if (Date.now() < lockUntil) return;
        if (atBottom() && map.contact) setActive(map.contact);
      }, { passive: true });
    }

    window.addEventListener('resize', placePill);
    window.addEventListener('load', placePill);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(placePill);
  }

  /* ---- arriving from another page via /#contact: land at top, then smooth-scroll to the footer ---- */
  if (location.hash === '#contact') {
    var target = document.getElementById('contact');
    if (target) {
      if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
      window.scrollTo(0, 0);
      window.addEventListener('load', function () {
        setTimeout(function () {
          target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }, 150);
      });
    }
  }

  /* ---- animations ---- */
  var hero = document.querySelectorAll('[data-hero]');
  var reveal = document.querySelectorAll('[data-reveal]');
  function showAll() {
    hero.forEach(function (el) { el.style.opacity = 1; });
    reveal.forEach(function (el) { el.style.opacity = 1; });
  }
  var M = window.Motion;
  if (reduce || !M || !M.animate) { showAll(); return; }

  var animate = M.animate, inView = M.inView, stagger = M.stagger;
  var ease = [0.22, 1, 0.36, 1];

  // One orchestrated moment on load: hero copy settles in, then the art pops.
  animate(hero, { opacity: [0, 1], transform: ['translateY(18px)', 'translateY(0)'] },
    { duration: 0.8, delay: stagger(0.09), ease: ease });
  var art = document.querySelector('.lp-hero-art');
  if (art) {
    animate(art, { opacity: [0, 1], transform: ['scale(.96)', 'scale(1)'] }, { duration: 1, delay: 0.25, ease: ease });
  }
  var bar = document.querySelector('[data-progress]');
  if (bar) {
    animate(bar, { width: ['0%', bar.getAttribute('data-progress') + '%'] }, { duration: 1.4, delay: 0.9, ease: ease });
  }

  // Section content fades in once as it scrolls into view.
  reveal.forEach(function (el) {
    inView(el, function () {
      animate(el, { opacity: [0, 1], transform: ['translateY(22px)', 'translateY(0)'] }, { duration: 0.7, ease: ease });
    }, { amount: 0.2 });
  });
})();
