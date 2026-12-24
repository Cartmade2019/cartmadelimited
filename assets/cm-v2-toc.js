/*
 * "On this page" menu of the legal pages and blog posts ([data-legal-toc]): marks the part in view
 * and opens / closes the jump menu on phones.
 */
(() => {
  function initToc(nav) {
    if (nav.hasAttribute('data-ready')) return;
    const toggle = nav.querySelector('.cmv2-legal__toc-toggle');
    const current = nav.querySelector('[data-legal-current]');
    const links = [...nav.querySelectorAll('.cmv2-legal__toc-link')];
    const parts = links
      .map((link) => [link, document.getElementById(decodeURIComponent(link.hash.slice(1)))])
      .filter(([, part]) => part);
    const setOpen = (open) => {
      nav.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open);
    };
    nav.setAttribute('data-ready', '');
    toggle.addEventListener('click', () => setOpen(!nav.classList.contains('is-open')));
    links.forEach((link) => link.addEventListener('click', () => setOpen(false)));
    document.addEventListener('click', (event) => {
      if (!nav.contains(event.target)) setOpen(false);
    });
    nav.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) {
        setOpen(false);
        toggle.focus();
      }
    });

    let active = null;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = Math.min(200, window.innerHeight * 0.35);
      let link = parts.length ? parts[0][0] : null;
      parts.forEach(([candidate, part]) => {
        if (part.getBoundingClientRect().top <= line) link = candidate;
      });
      if (!link || link === active) return;
      active = link;
      links.forEach((other) => other.toggleAttribute('aria-current', other === link));
      link.setAttribute('aria-current', 'true');
      current.textContent = link.textContent;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
  }

  const init = (root) => root.querySelectorAll('[data-legal-toc]').forEach(initToc);
  init(document);
  document.addEventListener('shopify:section:load', (event) => init(event.target));
})();
