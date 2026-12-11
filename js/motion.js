/* ============================================================
 * motion.js — calm motion layer for the portfolio.
 *
 * Vanilla JS + GSAP + ScrollTrigger + Lenis (all loaded before
 * this file). Nothing here changes copy, layout or colours:
 *   · Lenis smooth scroll, driven by the GSAP ticker
 *   · hero headline blurs in, word by word
 *   · soft light rays behind the hero, in the site's own palette
 *   · numbers count up when they scroll into view
 *   · a slow star border on the primary button
 *
 * Everything is skipped when the visitor prefers reduced motion,
 * and every block is defensive: if a library or an element is
 * missing, the page simply behaves as it did before.
 * ============================================================ */
(function () {
  'use strict';

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gsap = window.gsap;
  var ScrollTrigger = window.ScrollTrigger;
  var Lenis = window.Lenis;

  if (reduced || !gsap) return;

  try {
    if (ScrollTrigger) gsap.registerPlugin(ScrollTrigger);
  } catch (e) { /* keep going without scroll triggers */ }

  /* ---------- 1. smooth scroll, wired into the GSAP ticker ---------- */
  try {
    if (Lenis) {
      var lenis = new Lenis({ duration: 1.05, smoothWheel: true, wheelMultiplier: 0.9 });
      lenis.on('scroll', function () { if (ScrollTrigger) ScrollTrigger.update(); });
      gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
      gsap.ticker.lagSmoothing(0);
      /* anchor links keep working */
      document.addEventListener('click', function (ev) {
        var a = ev.target.closest && ev.target.closest('a[href^="#"]');
        if (!a) return;
        var id = a.getAttribute('href');
        if (!id || id === '#') return;
        var el = document.querySelector(id);
        if (!el) return;
        ev.preventDefault();
        lenis.scrollTo(el, { offset: -70 });
      });
    }
  } catch (e) { /* no smooth scroll, page still scrolls */ }

  /* ---------- 2. hero headline: blur in, word by word ---------- */
  try {
    var lines = document.querySelectorAll('.hero__name-line');
    Array.prototype.forEach.call(lines, function (line, lineIndex) {
      if (!line.textContent.trim()) return;
      if (line.dataset.blurDone === '1') return;
      line.dataset.blurDone = '1';
      var words = line.textContent.trim().split(/\s+/);
      line.textContent = '';
      words.forEach(function (word, i) {
        var span = document.createElement('span');
        span.textContent = word;
        span.style.display = 'inline-block';
        span.style.willChange = 'filter, opacity, transform';
        line.appendChild(span);
        if (i < words.length - 1) line.appendChild(document.createTextNode(' '));
      });
      gsap.fromTo(line.children,
        { opacity: 0, filter: 'blur(14px)', y: 18 },
        {
          opacity: 1, filter: 'blur(0px)', y: 0,
          duration: 1.1,
          ease: 'power3.out',
          stagger: 0.09,
          delay: 0.15 + lineIndex * 0.12,
          clearProps: 'filter,willChange'
        });
    });
  } catch (e) { /* headline stays as it is */ }

  /* ---------- 3. soft light rays behind the hero ---------- */
  try {
    var heroBg = document.querySelector('.hero__bg');
    if (heroBg && !heroBg.querySelector('.hero__rays')) {
      var rays = document.createElement('div');
      rays.className = 'hero__rays';
      rays.setAttribute('aria-hidden', 'true');
      rays.style.cssText = [
        'position:absolute', 'inset:-10% -20%', 'pointer-events:none',
        'background:conic-gradient(from 210deg at 50% 0%,' +
          'transparent 0deg,' +
          'rgba(167,139,250,0.16) 32deg,' +
          'transparent 64deg,' +
          'rgba(244,241,255,0.07) 96deg,' +
          'transparent 130deg,' +
          'rgba(167,139,250,0.11) 168deg,' +
          'transparent 210deg,' +
          'rgba(12,18,48,0.0) 360deg)',
        'filter:blur(18px)',
        'opacity:0',
        'mix-blend-mode:screen',
        'will-change:transform,opacity'
      ].join(';');
      heroBg.appendChild(rays);
      gsap.to(rays, { opacity: 1, duration: 2.4, ease: 'power2.out' });
      gsap.to(rays, {
        rotate: 6,
        scale: 1.06,
        duration: 22,
        ease: 'sine.inOut',
        repeat: -1,
        yoyo: true
      });
    }
  } catch (e) { /* no rays */ }

  /* ---------- 4. numbers count up ---------- */
  try {
    if (ScrollTrigger) {
      var counters = document.querySelectorAll('[data-count], .section__num, .hero__stat-num, .projects__count');
      Array.prototype.forEach.call(counters, function (el) {
        var raw = (el.textContent || '').trim();
        var match = raw.match(/(\d+)/);
        if (!match || el.dataset.counted === '1') return;
        var target = parseInt(match[1], 10);
        if (!target || target > 999) return;
        el.dataset.counted = '1';
        var state = { v: 0 };
        ScrollTrigger.create({
          trigger: el,
          start: 'top 92%',
          once: true,
          onEnter: function () {
            gsap.to(state, {
              v: target,
              duration: 1.2,
              ease: 'power2.out',
              onUpdate: function () {
                var n = Math.round(state.v);
                el.textContent = raw.replace(/\d+/, String(n).padStart(match[1].length, '0'));
              }
            });
          }
        });
      });
    }
  } catch (e) { /* numbers stay as they are */ }

  /* ---------- 5. star border on the primary button ---------- */
  try {
    var primary = document.querySelector('.btn--primary, .hero__cta--primary, .cta--primary');
    if (primary && !primary.querySelector('.star-border')) {
      if (getComputedStyle(primary).position === 'static') primary.style.position = 'relative';
      primary.style.overflow = 'hidden';
      var star = document.createElement('span');
      star.className = 'star-border';
      star.setAttribute('aria-hidden', 'true');
      star.style.cssText = [
        'position:absolute', 'inset:-2px', 'border-radius:inherit', 'pointer-events:none',
        'background:conic-gradient(from 0deg,' +
          'rgba(167,139,250,0) 0deg,' +
          'rgba(167,139,250,0.85) 40deg,' +
          'rgba(244,241,255,0.9) 55deg,' +
          'rgba(167,139,250,0) 90deg,' +
          'rgba(167,139,250,0) 360deg)',
        'mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
        'mask-composite:exclude',
        '-webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
        '-webkit-mask-composite:xor',
        'padding:1.5px',
        'opacity:0.9'
      ].join(';');
      primary.appendChild(star);
      gsap.to(star, { rotate: 360, duration: 9, ease: 'none', repeat: -1 });
    }
  } catch (e) { /* button stays flat */ }
})();
