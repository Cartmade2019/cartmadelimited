/**
 * Auto parts page: animated service flows (hero), store gallery with filters, and case study popups.
 * CSS plays the motion; this file only decides which flow is active, which cards show and which popup is open.
 */
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const scrollBehavior = () => (reduceMotion.matches ? 'auto' : 'smooth');

  /* Hero: one flow every 6 seconds while on screen; choosing a service ends the loop */
  function initFlows(root) {
    root.querySelectorAll('[data-ap-flows]').forEach((flows) => {
      if (flows.dataset.apReady) return;
      flows.dataset.apReady = 'true';
      const tabs = [...flows.querySelectorAll('[role="tab"]')];
      const panels = [...flows.querySelectorAll('[role="tabpanel"]')];
      const lines = [...flows.querySelectorAll('.cmv2-apflows__line--on')];
      let current = 0;
      let timer;
      let onScreen = false;
      let held = false;
      let stopped = reduceMotion.matches;

      const show = (index) => {
        current = index;
        [tabs, panels, lines].forEach((group) =>
          group.forEach((element, i) => element.classList.toggle('is-active', i === index))
        );
        tabs.forEach((tab, i) => {
          tab.setAttribute('aria-selected', String(i === index));
          tab.tabIndex = i === index ? 0 : -1;
        });
      };
      const schedule = () => {
        clearTimeout(timer);
        flows.classList.remove('is-playing');
        if (stopped || held || !onScreen) return;
        void flows.offsetWidth; // restarts the fade-out countdown together with the timer
        flows.classList.add('is-playing');
        timer = setTimeout(() => {
          show((current + 1) % tabs.length);
          schedule();
        }, 6000);
      };
      const choose = (index) => {
        stopped = true;
        schedule();
        if (index !== current) show(index);
      };

      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => choose(index));
        tab.addEventListener('keydown', (event) => {
          const last = tabs.length - 1;
          const next = {
            ArrowDown: index === last ? 0 : index + 1,
            ArrowRight: index === last ? 0 : index + 1,
            ArrowUp: index === 0 ? last : index - 1,
            ArrowLeft: index === 0 ? last : index - 1,
            Home: 0,
            End: last,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          choose(next);
          tabs[next].focus();
        });
      });
      // Reading or tabbing through a flow keeps it in place
      const hold = (state) => () => {
        held = state;
        schedule();
      };
      flows.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && hold(true)());
      flows.addEventListener('pointerleave', hold(false));
      flows.addEventListener('focusin', hold(true));
      flows.addEventListener('focusout', hold(false));
      new IntersectionObserver((entries) => {
        onScreen = entries[entries.length - 1].isIntersecting;
        if (onScreen && !reduceMotion.matches) flows.classList.add('is-live');
        schedule();
      }).observe(flows);
    });
  }

  /* Store gallery: the shared slider script handles dragging; this adds filters, arrows, counter and progress */
  function initGallery(root) {
    root.querySelectorAll('[data-ap-gallery]').forEach((gallery) => {
      if (gallery.dataset.apReady) return;
      gallery.dataset.apReady = 'true';
      const track = gallery.querySelector('[data-ap-track]');
      const cards = [...track.children];
      const filters = [...gallery.querySelectorAll('[data-ap-filter]')];
      const prev = gallery.querySelector('[data-ap-prev]');
      const next = gallery.querySelector('[data-ap-next]');
      const range = gallery.querySelector('[data-ap-range]');
      const position = gallery.querySelector('[data-ap-position]');
      const bar = gallery.querySelector('[data-ap-bar]');
      let shown = cards;

      const step = () => shown[0].offsetWidth + (parseFloat(getComputedStyle(track).columnGap) || 0);
      const two = (number) => String(number).padStart(2, '0');
      const update = () => {
        const max = track.scrollWidth - track.clientWidth;
        const atEnd = track.scrollLeft >= max - 4;
        const fit = Math.max(1, Math.floor((track.clientWidth - parseFloat(getComputedStyle(track).paddingLeft) + 24) / step()));
        const first = atEnd ? Math.max(0, shown.length - fit) : Math.round(track.scrollLeft / step());
        const last = Math.min(shown.length, first + fit);
        const count = shown.length;
        range.textContent = first + 1 === last ? `${last} of ${count}` : `${first + 1}–${last} of ${count}`;
        position.textContent = `${two(atEnd ? count : first + 1)} / ${two(count)}`;
        prev.disabled = track.scrollLeft <= 4;
        next.disabled = atEnd;
        const size = track.clientWidth / track.scrollWidth;
        bar.style.width = `${size * 100}%`;
        bar.style.left = `${max > 0 ? (track.scrollLeft / track.scrollWidth) * 100 : 0}%`;
      };
      const scrollTo = (left) => track.scrollTo({ left, behavior: scrollBehavior() });
      const filter = (value) => {
        filters.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.apFilter === value)));
        shown = cards.filter((card) => value === 'all' || card.dataset.apGroups.split(',').includes(value));
        track.replaceChildren(...shown);
        track.scrollLeft = 0;
        update();
      };

      filters.forEach((button) =>
        button.addEventListener('click', () => {
          filter(button.dataset.apFilter);
          button.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() });
        })
      );
      prev.addEventListener('click', () => scrollTo(track.scrollLeft - step()));
      next.addEventListener('click', () => scrollTo(track.scrollLeft + step()));
      gallery.querySelectorAll('[data-ap-jump]').forEach((button) =>
        button.addEventListener('click', () => {
          filter('all');
          const index = cards.findIndex((card) => card.dataset.apKey === button.dataset.apJump);
          scrollTo(index * step());
        })
      );
      track.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update, { passive: true });
      update();
    });
  }

  /* Case study popups: fade in and out in 0.3s, "Next project" swaps one for another */
  const dialogs = () => [...document.querySelectorAll('[data-ap-dialog]')];

  function closeDialog(dialog) {
    if (!dialog.open || dialog.classList.contains('is-closing')) return;
    if (reduceMotion.matches) {
      dialog.close();
      return;
    }
    dialog.classList.add('is-closing');
    setTimeout(() => {
      dialog.classList.remove('is-closing');
      dialog.close();
    }, 300);
  }

  let opener = null;
  function openDialog(key, trigger) {
    const target = dialogs().find((dialog) => key && [dialog.dataset.apDialog, dialog.dataset.apName].includes(key));
    if (!target || typeof target.showModal !== 'function') return false;
    const current = dialogs().find((dialog) => dialog.open);
    if (!current) opener = trigger;
    target.showModal();
    target.scrollTop = 0;
    if (current) {
      current.dataset.apSwap = 'true';
      current.close();
    }
    return true;
  }

  function initDialogs(root) {
    root.querySelectorAll('[data-ap-dialog]').forEach((dialog) => {
      if (dialog.dataset.apReady) return;
      dialog.dataset.apReady = 'true';
      const tabs = [...dialog.querySelectorAll('[data-ap-tab]')];
      const parts = tabs.map((tab) => dialog.querySelector(`#${CSS.escape(tab.dataset.apTab)}`));

      dialog.querySelectorAll('[data-ap-close]').forEach((button) =>
        button.addEventListener('click', () => closeDialog(dialog))
      );
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeDialog(dialog);
      });
      dialog.addEventListener('close', () => {
        if (dialog.dataset.apSwap) delete dialog.dataset.apSwap;
        else opener?.focus({ preventScroll: true });
      });
      tabs.forEach((tab, index) =>
        tab.addEventListener('click', () => parts[index].scrollIntoView({ block: 'start', behavior: scrollBehavior() }))
      );
      const mark = () => {
        const atEnd = dialog.scrollTop + dialog.clientHeight >= dialog.scrollHeight - 4;
        let active = 0;
        parts.forEach((part, index) => {
          if (part.getBoundingClientRect().top < dialog.clientHeight * 0.4) active = index;
        });
        if (atEnd && dialog.scrollTop > 0) active = parts.length - 1;
        tabs.forEach((tab, index) => {
          if (index === active) tab.setAttribute('aria-current', 'true');
          else tab.removeAttribute('aria-current');
        });
      };
      dialog.addEventListener('scroll', mark, { passive: true });
    });
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-ap-open]');
    if (!trigger || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (openDialog(trigger.dataset.apOpen, trigger)) event.preventDefault();
  });

  /* "Take your first range online": an accordion on phones, plain text above */
  function initSteps(root) {
    const wide = window.matchMedia('(min-width: 768px)');
    const buttons = root.querySelectorAll('.cmv2-apnew__toggle');
    const update = () => buttons.forEach((button) => (button.disabled = wide.matches));
    wide.addEventListener('change', update);
    update();
  }

  const init = (root) => [initFlows, initGallery, initDialogs, initSteps].forEach((start) => start(root));
  init(document);
  document.addEventListener('shopify:section:load', (event) => init(event.target));
})();
