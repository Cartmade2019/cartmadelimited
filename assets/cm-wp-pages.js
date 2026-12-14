/**
 * Behaviours for the pages ported from WordPress by setup/port-wp-pages.py (service pages, products,
 * about, contact ...). Plain-JS ports of the WordPress theme's js/thescripts.js and the inline scripts of
 * its page templates, working on the unchanged WordPress markup:
 *
 * - accordions: button[data-toggle="custom-collapse" | "custom-expertise-collapse" | "common-custom-collapse"]
 * - FAQ "Load More": #faqToggleBtn shows/hides .faq-extra-item
 * - Bootstrap-style modals: [data-bs-toggle="modal"] / [data-bs-dismiss="modal"] (testimonial video)
 * - contact page hero video pause/play (#heroMotionEngine / #heroMotionTrigger)
 * - image loading states (#bentoGrid, .masonry-image)
 * - pricing cards tabs (#pricing-slider + .tab-btn) and the mobile comparison table (.seo-comparison-table)
 * - product pages: .op-page .reveal gets .in when scrolled into view
 * Sliders use cm-wp.js ([data-cm-slider], added by the converter).
 */
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function slideDown(element) {
    element.classList.add('show');
    element.style.display = '';
    if (reduceMotion) return;
    const height = element.scrollHeight;
    element.style.overflow = 'hidden';
    element.animate([{ height: '0px' }, { height: `${height}px` }], { duration: 300, easing: 'ease' }).onfinish =
      () => (element.style.overflow = '');
  }

  function slideUp(element) {
    if (!element.classList.contains('show')) return;
    if (reduceMotion) {
      element.classList.remove('show');
      return;
    }
    const height = element.scrollHeight;
    element.style.overflow = 'hidden';
    element.animate([{ height: `${height}px` }, { height: '0px' }], { duration: 300, easing: 'ease' }).onfinish =
      () => {
        element.classList.remove('show');
        element.style.overflow = '';
      };
  }

  const targetOf = (button) =>
    document.querySelector(button.getAttribute('data-bs-target') || button.getAttribute('data-target') || '#none');

  function setOpen(button, open) {
    button.classList.toggle('collapsed', !open);
    button.setAttribute('aria-expanded', String(open));
  }

  /* Accordions */
  function initAccordions(root) {
    root.querySelectorAll('button[data-toggle$="collapse"]').forEach((button) => {
      if (button.dataset.cmReady) return;
      button.dataset.cmReady = 'true';
      const type = button.getAttribute('data-toggle');

      button.addEventListener('click', (event) => {
        event.preventDefault();
        const target = targetOf(button);
        if (!target) return;
        const container =
          type === 'common-custom-collapse'
            ? button.closest('.custom-accordion')
            : type === 'custom-expertise-collapse'
              ? document.getElementById('ExpertiseAccordion')
              : button.closest('.accordion')?.parentElement?.closest('.accordion') || button.closest('.accordion');

        if (type === 'common-custom-collapse' && window.innerWidth > 575 && container?.classList.contains('has-desktop-cards')) return;

        const isOpen = !button.classList.contains('collapsed');
        if (isOpen) {
          slideUp(target);
          setOpen(button, false);
          return;
        }
        const closeOthers = type !== 'common-custom-collapse' || (container?.getAttribute('data-behavior') || 'all_closed') !== 'all_open';
        if (closeOthers && container) {
          container.querySelectorAll(`button[data-toggle="${type}"]`).forEach((other) => {
            if (other === button) return;
            setOpen(other, false);
            const otherTarget = targetOf(other);
            if (otherTarget && otherTarget !== target) slideUp(otherTarget);
          });
        }
        slideDown(target);
        setOpen(button, true);
      });
    });
  }

  /* FAQ Load More / Load Less */
  function initFaqMore(root) {
    const toggle = root.querySelector('#faqToggleBtn');
    if (!toggle || toggle.dataset.cmReady) return;
    toggle.dataset.cmReady = 'true';
    const label = toggle.querySelector('.btn-text');
    const icon = root.querySelector('#faqBtnIcon');
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      const extras = document.querySelectorAll('.faq-extra-item');
      if (toggle.getAttribute('data-state') === 'less') {
        extras.forEach((item) => item.classList.remove('d-none'));
        if (label) label.textContent = 'Load Less';
        toggle.setAttribute('data-state', 'more');
        if (icon) icon.style.transform = 'rotate(180deg)';
      } else {
        extras.forEach((item) => {
          item.querySelectorAll('.accordion-collapse.show').forEach(slideUp);
          item.querySelectorAll('button[data-toggle$="collapse"]').forEach((button) => setOpen(button, false));
        });
        setTimeout(() => extras.forEach((item) => item.classList.add('d-none')), 200);
        if (label) label.textContent = 'Load More';
        toggle.setAttribute('data-state', 'less');
        if (icon) icon.style.transform = 'rotate(0deg)';
        document.querySelector('.faq-section')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    });
  }

  /* Bootstrap-style modals */
  let backdrop;
  function closeModal(modal) {
    modal.classList.remove('show');
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    backdrop?.remove();
    modal.querySelectorAll('video').forEach((video) => {
      video.pause();
      video.currentTime = 0;
    });
  }

  function openModal(modal) {
    modal.style.display = 'block';
    modal.removeAttribute('aria-hidden');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('role', 'dialog');
    backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop fade show';
    document.body.append(backdrop);
    document.body.classList.add('modal-open');
    requestAnimationFrame(() => modal.classList.add('show'));
    modal.querySelector('video')?.play().catch(() => {});
    modal.querySelector('[data-bs-dismiss="modal"]')?.focus();
  }

  function initModals(root) {
    root.querySelectorAll('[data-bs-toggle="modal"]').forEach((trigger) => {
      if (trigger.dataset.cmReady) return;
      trigger.dataset.cmReady = 'true';
      trigger.addEventListener('click', (event) => {
        event.preventDefault();
        const modal = document.querySelector(trigger.getAttribute('data-bs-target'));
        if (modal) openModal(modal);
      });
    });
    root.querySelectorAll('.modal').forEach((modal) => {
      if (modal.dataset.cmReady) return;
      modal.dataset.cmReady = 'true';
      modal.querySelectorAll('[data-bs-dismiss="modal"]').forEach((close) =>
        close.addEventListener('click', () => closeModal(modal))
      );
      modal.addEventListener('click', (event) => {
        if (event.target === modal && modal.getAttribute('data-bs-backdrop') !== 'static') closeModal(modal);
      });
    });
  }
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.modal.show').forEach(closeModal);
  });

  /* Contact page hero video */
  function initHeroVideo(root) {
    const engine = root.querySelector('#heroMotionEngine');
    const trigger = root.querySelector('#heroMotionTrigger');
    if (!engine || !trigger || trigger.dataset.cmReady) return;
    trigger.dataset.cmReady = 'true';
    if (reduceMotion) {
      engine.pause();
      trigger.classList.add('state-frozen');
    }
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!engine.paused) {
        engine.pause();
        trigger.classList.add('state-frozen');
      } else {
        engine.play().catch(() => {});
        trigger.classList.remove('state-frozen');
      }
    });
  }

  /* Image loading states */
  function whenLoaded(img, callback) {
    if (img.complete && img.naturalWidth !== 0) callback();
    else {
      img.addEventListener('load', callback, { once: true });
      img.addEventListener('error', callback, { once: true });
    }
  }

  function initLoadingStates(root) {
    const grid = root.querySelector('#bentoGrid');
    if (grid) {
      const images = [...grid.querySelectorAll('.bento-img')];
      let loaded = 0;
      if (!images.length) grid.classList.remove('is-loading');
      images.forEach((img) =>
        whenLoaded(img, () => {
          loaded += 1;
          if (loaded >= images.length) grid.classList.remove('is-loading');
        })
      );
    }
    root.querySelectorAll('.masonry-image').forEach((box) => {
      const img = box.querySelector('img');
      if (img) whenLoaded(img, () => box.classList.remove('is-loading'));
    });
  }

  /* Pricing plan tabs (seo.php / online-store-design-development.php) */
  function initPricing(root) {
    const slider = root.querySelector('#pricing-slider');
    if (!slider || slider.dataset.cmReady) return;
    slider.dataset.cmReady = 'true';
    const cards = [...slider.querySelectorAll('.plan-card')];
    const buttons = [...document.querySelectorAll('.tab-btn')];
    buttons.forEach((button) =>
      button.addEventListener('click', () => {
        const card = cards[parseInt(button.getAttribute('data-index'), 10)];
        if (!card) return;
        slider.scrollTo({
          left: card.offsetLeft - slider.offsetWidth / 2 + card.offsetWidth / 2,
          behavior: reduceMotion ? 'auto' : 'smooth',
        });
      })
    );
    if (window.innerWidth < 851) {
      const observer = new IntersectionObserver(
        (entries) =>
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const index = cards.indexOf(entry.target);
            buttons.forEach((button, i) => button.classList.toggle('active', i === index));
          }),
        { root: slider, threshold: 0.6 }
      );
      cards.forEach((card) => observer.observe(card));
    }
  }

  /* Comparison table rows open on mobile */
  function initComparisonTable(root) {
    root.querySelectorAll('.seo-comparison-table').forEach((table) => {
      if (table.dataset.cmReady) return;
      table.dataset.cmReady = 'true';
      table.addEventListener('click', (event) => {
        if (window.innerWidth > 768) return;
        const row = event.target.closest('.cell-feature')?.closest('tr');
        if (!row) return;
        table.querySelectorAll('tbody tr').forEach((other) => other !== row && other.classList.remove('open'));
        row.classList.toggle('open');
      });
    });
  }

  /* Product pages reveal */
  function initReveal(root) {
    const items = root.querySelectorAll('.op-page .reveal:not(.in)');
    if (!items.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach((item) => item.classList.add('in'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('in');
          observer.unobserve(entry.target);
        }),
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    items.forEach((item) => observer.observe(item));
  }

  /* Portfolio: every project card is in the page (WP fetched them through admin-ajax).
     Filter pills pick a term, Load More reveals the next data-ppp cards. */
  function initPortfolio(root) {
    const grid = root.querySelector('#collection-grid');
    const button = root.querySelector('#load-more-btn');
    if (!grid || !button || grid.dataset.cmReady) return;
    grid.dataset.cmReady = 'true';
    const items = [...grid.querySelectorAll(':scope > .masonry-grid-item')];
    const pills = [...root.querySelectorAll('.filter-pill')];
    const perPage = parseInt(button.dataset.ppp, 10) || 12;
    const buttonBox = button.closest('.button-item') || button;
    let term = 'all';
    let shown = perPage;
    let filtered = false; // WP keeps the page order until a filter pill is used

    const render = () => {
      const rank = (item) => {
        const hit = (item.dataset.ranks || '').split(' ').find((entry) => entry.startsWith(`${term}:`));
        return hit ? parseInt(hit.split(':')[1], 10) : Infinity;
      };
      const matching = items.filter((item) => term === 'all' || (item.dataset.terms || '').split(' ').includes(term));
      if (filtered) {
        matching.sort((a, b) => rank(a) - rank(b));
        matching.forEach((item) => grid.appendChild(item));
      }
      items.forEach((item) => (item.hidden = true));
      matching.slice(0, shown).forEach((item) => (item.hidden = false));
      buttonBox.hidden = matching.length <= shown;
      grid.dispatchEvent(new CustomEvent('cm:layout'));
    };

    pills.forEach((pill) =>
      pill.addEventListener('click', (event) => {
        event.preventDefault();
        if (pill.classList.contains('active')) return;
        pills.forEach((other) => other.classList.toggle('active', other === pill));
        term = pill.dataset.term || 'all';
        filtered = true;
        shown = perPage;
        render();
      })
    );
    button.addEventListener('click', (event) => {
      event.preventDefault();
      shown += perPage;
      render();
    });
    render();
  }

  /* Cookie policy: "manage cookie preferences" opens Shopify's privacy banner preferences */
  function initCookiePreferences(root) {
    root.querySelectorAll('[data-cm-cookie-preferences]').forEach((link) => {
      link.addEventListener('click', (event) => {
        event.preventDefault();
        if (window.privacyBanner && typeof window.privacyBanner.showPreferences === 'function') {
          window.privacyBanner.showPreferences();
        }
      });
    });
  }

  /* Product pages lead form (WP template-parts/op-footer.php): same checks before the
     native Shopify contact post; after a successful post the inline success panel shows. */
  function initLeadForm(root) {
    const form = root.querySelector('.op-page #leadForm');
    if (!form || form.dataset.cmReady) return;
    form.dataset.cmReady = 'true';
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const field = (selector) => form.querySelector(selector)?.closest('[data-field]');
    const products = () => [...form.querySelectorAll('#prodSet input[type="checkbox"]')];

    if (form.querySelector('[data-cm-form-success]')) {
      const live = root.querySelector('#form-live');
      const success = root.querySelector('#formSuccess');
      if (live && success) {
        live.style.display = 'none';
        success.classList.add('show');
        success.scrollIntoView({ block: 'center' });
      }
    }

    form.addEventListener('submit', (event) => {
      const honeypot = form.querySelector('[name="op_hp_check"]');
      if (honeypot && honeypot.value !== '') {
        event.preventDefault(); // spam trap: only bots fill this hidden field
        return;
      }
      const prodSet = form.querySelector('#prodSet');
      const checks = [
        [field('#name'), !form.querySelector('#name')?.value.trim()],
        [field('#email'), !emailRe.test(form.querySelector('#email')?.value.trim() || '')],
        [prodSet && prodSet.closest('[data-field]'), prodSet && !products().some((cb) => cb.checked)],
        [field('#intent'), form.querySelector('#intent') && !form.querySelector('#intent').value],
      ];
      let ok = true;
      checks.forEach(([el, bad]) => {
        if (!el) return;
        el.classList.toggle('invalid', Boolean(bad));
        if (bad) ok = false;
      });
      if (!ok) {
        event.preventDefault();
        const firstBad = form.querySelector('.invalid');
        firstBad.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        firstBad.querySelector('input:not([type=checkbox]), select')?.focus({ preventScroll: true });
        return;
      }
      const button = form.querySelector('#submitBtn');
      if (button) {
        button.style.opacity = '.7';
        button.textContent = 'Sending…';
      }
    });
    form.querySelectorAll('input, select, textarea').forEach((el) =>
      el.addEventListener('input', () => el.closest('[data-field]')?.classList.remove('invalid'))
    );
    products().forEach((cb) =>
      cb.addEventListener('change', () => cb.closest('[data-field]')?.classList.remove('invalid'))
    );
  }

  function init(root = document) {
    initAccordions(root);
    initFaqMore(root);
    initModals(root);
    initHeroVideo(root);
    initLoadingStates(root);
    initPricing(root);
    initComparisonTable(root);
    initReveal(root);
    initPortfolio(root);
    initLeadForm(root);
    initCookiePreferences(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init());
  else init();
  document.addEventListener('shopify:section:load', (event) => init(event.target));
})();

/* Shopify Partner Reviews page: copied unchanged from the WordPress theme (js/partner-reviews.js) */
/* Shopify Partner Reviews page: filter pills, sort, infinite scroll, masonry columns, read more.
   Plain JS, no dependencies. Without JS the page still shows every review (CSS columns). */
(function () {
  'use strict';

  var grid = document.getElementById('cmprGrid');
  if (!grid) return;

  var page = document.querySelector('.cmpr-page');
  var toolbar = document.getElementById('cmprToolbar');
  var sortSelect = document.getElementById('cmprSort');
  var sentinel = document.getElementById('cmprSentinel');
  var countEl = document.getElementById('cmprCount');
  var cta = document.getElementById('cmprCta');
  var pills = Array.prototype.slice.call(document.querySelectorAll('.cmpr-pill'));
  var cards = Array.prototype.slice.call(grid.querySelectorAll('.cmpr-card:not(.cmpr-card--cta)'));

  var PAGE_SIZE = parseInt(grid.getAttribute('data-page-size'), 10) || 18;
  var CTA_AFTER = parseInt(grid.getAttribute('data-cta-after'), 10) || 9;
  var CLAMP_WORDS = parseInt(grid.getAttribute('data-clamp-words'), 10) || 70;
  var BATCH = 9; // cards added each time the visitor nears the end

  var state = { filter: 'all', sort: 'recent', shown: PAGE_SIZE };
  var list = [];   // current filtered + sorted cards
  var cols = [];
  var columnCount = 0;

  // Cards that are not shown wait in a hidden pool.
  var pool = document.createElement('div');
  pool.hidden = true;
  grid.parentNode.insertBefore(pool, grid.nextSibling);

  function getColumnCount() {
    var w = grid.clientWidth;
    if (w >= 1040) return 3;
    if (w >= 640) return 2;
    return 1;
  }

  function sortedList() {
    var out = cards.filter(function (c) {
      return state.filter === 'all' || c.getAttribute('data-service') === state.filter;
    });
    out.sort(function (a, b) {
      var da = a.getAttribute('data-date'), db = b.getAttribute('data-date');
      if (state.sort === 'oldest') return da < db ? -1 : da > db ? 1 : 0;
      if (state.sort === 'detailed') {
        return (parseInt(b.getAttribute('data-words'), 10) || 0) - (parseInt(a.getAttribute('data-words'), 10) || 0);
      }
      return da < db ? 1 : da > db ? -1 : 0; // recent
    });
    return out;
  }

  // Put one item into the shortest column.
  function place(item, animate) {
    var target = cols[0];
    for (var j = 1; j < cols.length; j++) {
      if (cols[j].offsetHeight < target.offsetHeight - 1) target = cols[j];
    }
    item.hidden = false;
    if (animate) {
      item.classList.remove('is-entering');
      void item.offsetWidth;
      item.classList.add('is-entering');
    }
    target.appendChild(item);
  }

  // Items (review cards + the CTA card) for positions [from, to) of the list.
  function itemsFor(from, to) {
    var items = list.slice(from, to);
    // The CTA goes right after the CTA_AFTER-th card (or after the last card of a short list).
    var after = Math.min(CTA_AFTER, list.length) - 1;
    if (cta && after >= from && after < to) items.splice(after - from + 1, 0, cta);
    return items;
  }

  function updateCount() {
    var visible = Math.min(state.shown, list.length);
    var done = visible >= list.length;
    if (countEl) {
      countEl.textContent = done
        ? 'Showing all ' + list.length + ' reviews'
        : 'Showing ' + visible + ' of ' + list.length + ' reviews';
    }
    if (sentinel) sentinel.classList.toggle('is-done', done);
  }

  // Full rebuild: on load, filter, sort and column-count change.
  function render(animate) {
    list = sortedList();
    cards.forEach(function (c) { pool.appendChild(c); });
    if (cta) pool.appendChild(cta);

    grid.style.minHeight = grid.offsetHeight + 'px'; // avoid a jump while rebuilding
    columnCount = getColumnCount();
    grid.innerHTML = '';
    grid.classList.add('is-js');
    cols = [];
    for (var i = 0; i < columnCount; i++) {
      var col = document.createElement('div');
      col.className = 'cmpr-col';
      grid.appendChild(col);
      cols.push(col);
    }
    itemsFor(0, Math.min(state.shown, list.length)).forEach(function (item) { place(item, animate); });
    grid.style.minHeight = '';
    updateCount();
    fillIfNeeded();
  }

  // The observer only fires on changes, so keep adding while the end is still close to the screen.
  var fillQueued = false;
  function fillIfNeeded() {
    if (fillQueued || !sentinel || state.shown >= list.length || !('IntersectionObserver' in window)) return;
    fillQueued = true;
    setTimeout(function () {
      fillQueued = false;
      if (sentinel.getBoundingClientRect().top < window.innerHeight + 600 && state.shown < list.length) {
        showMore();
      }
    }, 60);
  }

  // Infinite scroll: append the next batch to the existing columns (cards already on screen stay put).
  function showMore() {
    if (state.shown >= list.length) return;
    var from = state.shown;
    state.shown = Math.min(state.shown + BATCH, list.length);
    itemsFor(from, state.shown).forEach(function (item) { place(item, true); });
    updateCount();
    fillIfNeeded();
  }

  if (sentinel && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) showMore();
    }, { rootMargin: '0px 0px 600px 0px' });
    io.observe(sentinel);
  } else {
    state.shown = Infinity; // old browsers: show everything
  }

  // Read more: clamp long reviews (full text stays in the HTML for search engines).
  cards.forEach(function (card) {
    var btn = card.querySelector('.cmpr-readmore');
    var words = parseInt(card.getAttribute('data-words'), 10) || 0;
    if (!btn || words <= CLAMP_WORDS) return;
    card.classList.add('is-clamped');
    btn.hidden = false;
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', function () {
      var open = card.classList.toggle('is-clamped') === false;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? 'Show less' : 'Read more';
      if (!open && card.getBoundingClientRect().top < 0) {
        window.scrollTo({ top: window.pageYOffset + card.getBoundingClientRect().top - stickyOffset() - 16 });
      }
    });
  });

  function stickyOffset() {
    var nav = document.querySelector('.navbar');
    if (!nav) return 20;
    var top = parseFloat(window.getComputedStyle(nav).top) || 0;
    return top + nav.offsetHeight + 12;
  }

  function updateStickyTop() {
    if (page) page.style.setProperty('--cmpr-sticky-top', stickyOffset() + 'px');
  }

  function scrollToWallIfNeeded() {
    if (!toolbar) return;
    var wall = grid.getBoundingClientRect().top;
    var offset = stickyOffset() + toolbar.offsetHeight + 24;
    if (wall < offset) {
      window.scrollTo({ top: window.pageYOffset + wall - offset, behavior: 'smooth' });
    }
  }

  pills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      var value = pill.getAttribute('data-filter');
      if (value === state.filter) return;
      state.filter = value;
      state.shown = PAGE_SIZE;
      pills.forEach(function (p) {
        var on = p === pill;
        p.classList.toggle('is-active', on);
        p.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      render(true);
      scrollToWallIfNeeded();
    });
  });

  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      state.sort = sortSelect.value;
      state.shown = PAGE_SIZE;
      render(true);
      scrollToWallIfNeeded();
    });
  }

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      updateStickyTop();
      if (getColumnCount() !== columnCount) render(false);
    }, 150);
  });

  // Fonts change card heights: rebalance once they have loaded (only the first screenful is shown then).
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { if (state.shown <= PAGE_SIZE) render(false); });
  }

  updateStickyTop();
  render(false);
})();
