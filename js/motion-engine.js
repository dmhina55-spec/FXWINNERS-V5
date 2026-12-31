/* ==========================================================================
   FXWINNERS v3.1 — Intentional Motion Engine
   1. Scroll Progress Laser + Header State
   2. Controlled Scroll-Triggered Lightning Flashes & Side Bolts (up & down)
   3. Clean One-Shot Scroll Reveals (no idle shaking/pinching/oscillation!)
   STRICTLY never touches any live chart canvas or respects reduced motion.
   ========================================================================== */

(function () {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.site-header');
  let lastY = window.scrollY || 0;
  let lastBoltAt = 0;
  let flashEl = null;
  let boltLayer = null;
  let boltLeft = null;
  let boltRight = null;

  function setupLightningOverlay() {
    if (prefersReduced || document.querySelector('.scroll-lightning-layer')) return;

    flashEl = document.createElement('div');
    flashEl.className = 'scroll-lightning-flash';
    flashEl.setAttribute('aria-hidden', 'true');

    boltLayer = document.createElement('div');
    boltLayer.className = 'scroll-lightning-layer';
    boltLayer.setAttribute('aria-hidden', 'true');

    const boltPath =
      '<svg viewBox="0 0 100 220" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M58 2L28 96H52L22 218L78 104H52L76 2H58Z" stroke="#4DD9FF" stroke-width="2.2" fill="rgba(0,191,255,0.16)" stroke-linejoin="round"/>' +
      '</svg>';

    boltLeft = document.createElement('div');
    boltLeft.className = 'scroll-bolt-svg left';
    boltLeft.innerHTML = boltPath;

    boltRight = document.createElement('div');
    boltRight.className = 'scroll-bolt-svg right';
    boltRight.innerHTML = boltPath;

    boltLayer.append(boltLeft, boltRight);
    document.body.append(flashEl, boltLayer);
  }

  function triggerScrollLightning(scrollDir, scrollDelta) {
    if (prefersReduced || !flashEl || !boltLeft || !boltRight) return;
    // Do not flash over the live charts tab while studying candles
    const chartsPage = document.getElementById('charts');
    if (chartsPage && chartsPage.classList.contains('on')) return;
    if (Math.abs(scrollDelta) < 28) return;

    const now = performance.now();
    if (now - lastBoltAt < 520) return;
    lastBoltAt = now;

    // Subtle flash pulse
    flashEl.classList.remove('pulse');
    void flashEl.offsetWidth;
    flashEl.classList.add('pulse');

    // Position bolts cleanly near top/mid/lower viewport according to scroll direction
    const vh = window.innerHeight || 720;
    const topPx = scrollDir > 0 ? Math.round(vh * 0.16) : Math.round(vh * 0.44);
    const activeBolt = scrollDir > 0 ? boltRight : boltLeft;
    activeBolt.style.top = topPx + 'px';
    activeBolt.classList.remove('fire');
    void activeBolt.offsetWidth;
    activeBolt.classList.add('fire');
  }

  function updateScroll() {
    const y = window.scrollY || 0;
    const delta = y - lastY;
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.min(1, Math.max(0, y / max));
    const dir = delta >= 0 ? 1 : -1;

    document.documentElement.style.setProperty('--scroll-p', p.toFixed(4));
    document.documentElement.style.setProperty('--scroll-dir', String(dir));
    if (header) header.classList.toggle('scrolled', y > 18);

    if (Math.abs(delta) > 0) {
      triggerScrollLightning(dir, delta);
    }

    lastY = y;
  }

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          updateScroll();
          ticking = false;
        });
      }
    },
    { passive: true }
  );

  /* ---------- Clean Scroll-Triggered Reveals (Settle Once Visible) ---------- */
  let observer = null;

  function revealVisibleNow() {
    const vh = window.innerHeight || 800;
    document.querySelectorAll('[data-reveal]:not(.in-view)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return; // hidden tab
      if (r.top < vh - 20 && r.bottom > 0) {
        el.classList.add('in-view');
        if (observer) observer.unobserve(el);
      }
    });
  }

  function initReveals() {
    const items = document.querySelectorAll('[data-reveal]');
    if (prefersReduced || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('in-view'));
      window.__fxwRefreshReveals = () => {};
      return;
    }

    observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
            // Unobserve once revealed so elements NEVER oscillate, shrink, or twitch at viewport edges!
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );

    items.forEach((el) => observer.observe(el));

    window.__fxwRefreshReveals = () => {
      // Re-observe hidden-tab elements cleanly when their tab becomes active
      document.querySelectorAll('.page.on [data-reveal]:not(.in-view)').forEach((el) => {
        observer.observe(el);
      });
      revealVisibleNow();
    };

    revealVisibleNow();
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupLightningOverlay();
    initReveals();
    updateScroll();
  });
})();
