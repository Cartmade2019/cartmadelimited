/**
 * Cartmade interactions in plain browser APIs.
 *
 * - .navbar gets .scrollBack when scrolling up past 120px
 * - mobile menu (.burger-nav / .close-icon / .menu-item-has-children)
 * - accordions: button[data-cm-collapse] toggles its data-cm-target (one open per group)
 * - "Load More" for FAQ lists: [data-cm-more]
 * - lazy hero video: video[data-cm-lazy-video] with <source data-src>
 * - .fade-reveal gets .is-visible when it enters the viewport
 * - sliders: [data-cm-slider] scroll-snap tracks with mouse drag and optional autoplay
 * - image galleries: [data-cm-gallery] swaps its [data-cm-gallery-main] image for the clicked thumbnail
 * - video dialogs: [data-cm-dialog-open] opens the <dialog> it names
 * - free audit popup: every .free-audit-btn link opens <dialog id="CmFreeAudit"> (header section)
 * - blog post contents: #table-of-contents lists the post's h2s and highlights the one in view
 *
 * Every part re-initialises on shopify:section:load so the theme editor works.
 */
(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isMobile = () => window.matchMedia('(max-width: 979px)').matches;

  /* Navbar scroll state */
  let lastScroll = 0;
  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const current = window.scrollY;
        document.querySelectorAll('.cm-scope .navbar').forEach((navbar) => {
          navbar.classList.toggle('scrollBack', current < lastScroll && current > 120);
        });
        lastScroll = current;
        ticking = false;
      });
    },
    { passive: true }
  );

  /* Mobile navigation */
  function initNavigation(root) {
    const burger = root.querySelector('.burger-nav');
    const wrapper = root.querySelector('.mobile-navigation-wrapper');
    if (!burger || !wrapper || burger.dataset.cmReady) return;
    burger.dataset.cmReady = 'true';
    const close = wrapper.querySelector('.close-icon');

    const open = () => {
      wrapper.classList.add('mobile-menu-open');
      document.body.classList.add('open-nav');
      document.body.style.overflow = 'hidden';
      burger.setAttribute('aria-expanded', 'true');
      close?.focus();
    };
    const shut = () => {
      wrapper.classList.remove('mobile-menu-open');
      document.body.classList.remove('open-nav');
      document.body.style.overflow = '';
      burger.setAttribute('aria-expanded', 'false');
    };

    burger.addEventListener('click', open);
    burger.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
    close?.addEventListener('click', shut);
    close?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        shut();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && wrapper.classList.contains('mobile-menu-open')) {
        shut();
        burger.focus();
      }
    });
    window.addEventListener('resize', () => {
      if (!isMobile() && wrapper.classList.contains('mobile-menu-open')) shut();
    });

    root.querySelectorAll('.menu-item-has-children').forEach((item) => {
      const trigger = item.querySelector(':scope > a');
      const menu = item.querySelector(':scope > .sub-menu');
      if (!trigger || !menu) return;
      trigger.setAttribute('aria-haspopup', 'true');
      trigger.setAttribute('aria-expanded', 'false');

      const setOpen = (state) => {
        item.classList.toggle('dropdown-open', state);
        trigger.setAttribute('aria-expanded', String(state));
        if (!isMobile()) {
          menu.style.visibility = state ? 'visible' : '';
          menu.style.opacity = state ? '1' : '';
        }
      };

      item.addEventListener('mouseenter', () => !isMobile() && setOpen(true));
      item.addEventListener('mouseleave', () => !isMobile() && setOpen(false));
      item.addEventListener('focusin', () => !isMobile() && setOpen(true));
      item.addEventListener('focusout', (event) => {
        if (!isMobile() && !item.contains(event.relatedTarget)) setOpen(false);
      });
      trigger.addEventListener('click', (event) => {
        if (!isMobile()) return;
        event.preventDefault();
        const from = menu.getBoundingClientRect().height;
        const expanded = item.classList.toggle('active');
        trigger.setAttribute('aria-expanded', String(expanded));
        if (reduceMotion) return;
        // CSS switches the submenu between height 0 and auto; animate between the two measured heights
        const to = expanded ? menu.scrollHeight : 0;
        menu.getAnimations().forEach((animation) => animation.cancel());
        menu.animate([{ height: `${from}px` }, { height: `${to}px` }], {
          duration: 350,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        });
      });
    });
  }

  /* Accordions (Bootstrap .collapse markup, one open item per group) */
  function slide(element, open) {
    if (reduceMotion) {
      element.classList.toggle('show', open);
      return;
    }
    element.style.overflow = 'hidden';
    if (open) {
      element.classList.add('show');
      const height = element.scrollHeight;
      element.animate([{ height: '0px' }, { height: `${height}px` }], { duration: 300, easing: 'ease' }).onfinish =
        () => (element.style.overflow = '');
    } else {
      const height = element.scrollHeight;
      element.animate([{ height: `${height}px` }, { height: '0px' }], { duration: 300, easing: 'ease' }).onfinish =
        () => {
          element.classList.remove('show');
          element.style.overflow = '';
        };
    }
  }

  function initAccordions(root) {
    root.querySelectorAll('button[data-cm-collapse]').forEach((button) => {
      if (button.dataset.cmReady) return;
      button.dataset.cmReady = 'true';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        const group = button.closest('[data-cm-accordion]') || root;
        const target = document.getElementById(button.getAttribute('aria-controls'));
        if (!target) return;
        const opening = button.classList.contains('collapsed');

        if (opening) {
          group.querySelectorAll('button[data-cm-collapse]').forEach((other) => {
            if (other === button || other.classList.contains('collapsed')) return;
            other.classList.add('collapsed');
            other.setAttribute('aria-expanded', 'false');
            const otherTarget = document.getElementById(other.getAttribute('aria-controls'));
            if (otherTarget?.classList.contains('show')) slide(otherTarget, false);
          });
        }

        button.classList.toggle('collapsed', !opening);
        button.setAttribute('aria-expanded', String(opening));
        slide(target, opening);
      });
    });
  }

  /* "Load More" toggles for long lists */
  function initLoadMore(root) {
    root.querySelectorAll('[data-cm-more]').forEach((toggle) => {
      if (toggle.dataset.cmReady) return;
      toggle.dataset.cmReady = 'true';
      const container = toggle.closest('[data-cm-more-scope]') || root;
      const label = toggle.querySelector('.btn-text');
      const icon = toggle.querySelector('svg, img');

      toggle.addEventListener('click', (event) => {
        event.preventDefault();
        const expand = toggle.getAttribute('aria-expanded') !== 'true';
        container.querySelectorAll('.faq-extra-item').forEach((item) => {
          item.classList.toggle('d-none', !expand);
          if (!expand) {
            item.querySelectorAll('.accordion-collapse.show').forEach((open) => open.classList.remove('show'));
            item.querySelectorAll('button[data-cm-collapse]').forEach((button) => {
              button.classList.add('collapsed');
              button.setAttribute('aria-expanded', 'false');
            });
          }
        });
        toggle.setAttribute('aria-expanded', String(expand));
        if (label) label.textContent = expand ? toggle.dataset.lessLabel : toggle.dataset.moreLabel;
        if (icon) icon.style.transform = expand ? 'rotate(180deg)' : 'rotate(0deg)';
        if (!expand) container.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      });
    });
  }

  /* Hero video: load after first render, pause when off-screen */
  function initLazyVideo(root) {
    root.querySelectorAll('video[data-cm-lazy-video]').forEach((video) => {
      if (video.dataset.cmReady || reduceMotion) return;
      video.dataset.cmReady = 'true';
      video.muted = true;

      const start = () => {
        const source = video.querySelector('source[data-src]');
        if (!source) return;
        source.src = source.dataset.src;
        source.removeAttribute('data-src');
        video.load();
        video.play().catch(() => {});
      };
      if ('requestIdleCallback' in window) requestIdleCallback(() => setTimeout(start, 1200));
      else setTimeout(start, 1500);

      new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) video.pause();
            else if (video.currentSrc) video.play().catch(() => {});
          });
        },
        { threshold: 0.2 }
      ).observe(video);
    });
  }

  /* Reveal on scroll */
  const revealObserver =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries, observer) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            });
          },
          { rootMargin: '0px 0px -100px 0px' }
        )
      : null;

  function initReveal(root) {
    root.querySelectorAll('.fade-reveal:not(.is-visible)').forEach((element) => {
      if (reduceMotion || !revealObserver) element.classList.add('is-visible');
      else revealObserver.observe(element);
    });
  }

  /* Sliders: native horizontal scrolling with scroll-snap, optional autoplay */
  function initSliders(root) {
    root.querySelectorAll('[data-cm-slider]').forEach((slider) => {
      if (slider.dataset.cmReady) return;
      slider.dataset.cmReady = 'true';
      const track = slider.querySelector('.swiper-wrapper');
      if (!track) return;
      const delay = Number(slider.dataset.cmAutoplay || 0);
      const autoplay = delay > 0 && !reduceMotion;

      const slideStep = () => {
        const slide = track.querySelector('.swiper-slide');
        if (!slide) return 0;
        const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
        return slide.offsetWidth + gap;
      };

      let timer;
      let stopped = !autoplay;
      const step = () => {
        const distance = slideStep();
        if (!distance) return;
        const atEnd = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
        track.scrollTo({ left: atEnd ? 0 : track.scrollLeft + distance, behavior: 'smooth' });
      };
      const play = () => {
        if (stopped) return;
        clearInterval(timer);
        timer = setInterval(step, delay);
      };
      const pause = () => clearInterval(timer);
      // Like Swiper's disableOnInteraction: once someone moves the slider themselves, autoplay ends
      const stop = () => {
        stopped = true;
        pause();
      };

      /* Mouse drag (Swiper's grabCursor); touch and trackpads already scroll the track natively */
      let drag = null;
      let suppressClick = false;
      let glideFrame = 0;
      const stopGlide = () => {
        cancelAnimationFrame(glideFrame);
        glideFrame = 0;
        track.classList.remove('is-gliding');
      };
      // Carries on at the speed of the hand and eases into place. Scroll-snap stays off until the end,
      // otherwise the browser jumps to the nearest slide the moment the mouse is released.
      const glideTo = (target, speed) => {
        stopGlide();
        if (reduceMotion) {
          track.scrollLeft = target;
          return;
        }
        const pull = 0.009; // per ms: settles in about a second
        const offset = track.scrollLeft - target;
        // Never faster than the pull can stop, so it does not swing past the slide
        const limit = Math.abs(offset) * pull;
        const velocity = Math.min(limit, Math.max(-limit, speed));
        const start = performance.now();
        track.classList.add('is-gliding');
        const frame = (now) => {
          const time = Math.max(0, now - start);
          const left = (offset + (velocity + pull * offset) * time) * Math.exp(-pull * time);
          if (Math.abs(left) < 0.5 || time > 1500) {
            track.scrollLeft = target;
            stopGlide();
            return;
          }
          track.scrollLeft = target + left;
          glideFrame = requestAnimationFrame(frame);
        };
        glideFrame = requestAnimationFrame(frame);
      };
      // Arrows, dots and filters take over from a glide, and so does a wheel or trackpad
      window.addEventListener(
        'click',
        (event) => {
          if (glideFrame && !track.contains(event.target)) stopGlide();
        },
        true
      );
      track.addEventListener('wheel', () => glideFrame && stopGlide(), { passive: true });
      track.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse') {
          stop();
          stopGlide();
          return;
        }
        if (event.button !== 0) return;
        // Catching a moving slider holds it where it is
        const caught = glideFrame !== 0;
        cancelAnimationFrame(glideFrame);
        glideFrame = 0;
        drag = { id: event.pointerId, x: event.clientX, left: track.scrollLeft, moved: false, caught, trail: [] };
        suppressClick = false;
      });
      track.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x;
        if (!drag.moved) {
          if (Math.abs(dx) < 5) return;
          drag.moved = true;
          drag.x = event.clientX; // start from here, so the slides do not skip the first 5px
          stop();
          track.setPointerCapture(drag.id);
          track.classList.add('is-dragging');
        }
        track.scrollLeft = drag.left - (event.clientX - drag.x);
        drag.trail.push({ time: event.timeStamp, x: event.clientX });
        if (drag.trail.length > 20) drag.trail.shift();
      });
      const endDrag = (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        const { moved, left, caught, trail } = drag;
        drag = null;
        if (!moved && !caught) return;
        suppressClick = moved;
        // Speed over the last 0.1s; holding still before letting go means no throw
        const recent = trail.filter((point) => event.timeStamp - point.time < 100);
        const time = recent.length > 1 ? event.timeStamp - recent[0].time : 0;
        const speed = time > 0 ? (recent[0].x - recent[recent.length - 1].x) / time : 0;
        // Settle on the slide the throw would reach, leaning in the drag direction
        const distance = slideStep();
        const max = track.scrollWidth - track.clientWidth;
        let target = track.scrollLeft;
        if (distance) {
          const position = (track.scrollLeft + speed * 200) / distance;
          const index = !moved ? Math.round(position) : track.scrollLeft > left ? Math.ceil(position - 0.2) : Math.floor(position + 0.2);
          target = Math.min(max, Math.max(0, index * distance));
        }
        glideTo(target, speed);
        track.classList.remove('is-dragging');
      };
      track.addEventListener('pointerup', endDrag);
      track.addEventListener('pointercancel', endDrag);
      // A drag that ends on a link (testimonial cards) must not follow it
      track.addEventListener(
        'click',
        (event) => {
          if (!suppressClick) return;
          suppressClick = false;
          event.preventDefault();
          event.stopPropagation();
        },
        true
      );
      track.addEventListener('dragstart', (event) => event.preventDefault());

      /* Optional controls: [data-cm-prev] / [data-cm-next] buttons and a [data-cm-dots] container */
      const prev = slider.querySelector('[data-cm-prev]');
      const next = slider.querySelector('[data-cm-next]');
      const dots = slider.querySelector('[data-cm-dots]');
      if (prev || next || dots) {
        const slides = track.querySelectorAll('.swiper-slide');
        const goTo = (left) => {
          stop();
          track.scrollTo({ left, behavior: 'smooth' });
        };
        prev?.addEventListener('click', () => goTo(track.scrollLeft - slideStep()));
        next?.addEventListener('click', () => goTo(track.scrollLeft + slideStep()));
        if (dots) {
          dots.replaceChildren(
            ...Array.from(slides, (_, index) => {
              const dot = document.createElement('button');
              dot.type = 'button';
              dot.className = 'cm-slider-dot';
              dot.setAttribute('aria-label', `Go to slide ${index + 1}`);
              dot.addEventListener('click', () => goTo(index * slideStep()));
              return dot;
            })
          );
        }
        const update = () => {
          const max = track.scrollWidth - track.clientWidth;
          const atStart = track.scrollLeft <= 4;
          const atEnd = track.scrollLeft >= max - 4;
          if (prev) prev.disabled = atStart;
          if (next) next.disabled = atEnd;
          if (dots) {
            const distance = slideStep();
            const current = atEnd ? slides.length - 1 : distance ? Math.round(track.scrollLeft / distance) : 0;
            dots.querySelectorAll('.cm-slider-dot').forEach((dot, index) => {
              if (index === current) dot.setAttribute('aria-current', 'true');
              else dot.removeAttribute('aria-current');
            });
          }
        };
        track.addEventListener('scroll', update, { passive: true });
        window.addEventListener('resize', update, { passive: true });
        update();
      }

      if (!autoplay) return;

      slider.addEventListener('focusin', pause);
      slider.addEventListener('focusout', play);
      // Only a sideways wheel/trackpad swipe counts; scrolling the page past the slider does not
      track.addEventListener(
        'wheel',
        (event) => {
          if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) stop();
        },
        { passive: true }
      );

      new IntersectionObserver((entries) => {
        entries.forEach((entry) => (entry.isIntersecting ? play() : pause()));
      }).observe(slider);
    });
  }

  /* Videos: [data-cm-video] links to YouTube play in place. The player loads only after the click;
     without JavaScript, or for any other link, the video opens in a new tab as a normal link. */
  function youtubeId(href) {
    const url = new URL(href, window.location.href);
    const host = url.hostname.replace(/^(www|m)\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.slice(1);
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = url.searchParams.get('v') || (url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/) || [])[1] || '';
    }
    return /^[\w-]{11}$/.test(id) ? id : '';
  }

  function initVideos(root) {
    root.querySelectorAll('[data-cm-video]').forEach((link) => {
      if (link.dataset.cmReady) return;
      link.dataset.cmReady = 'true';
      link.addEventListener('click', (event) => {
        const id = youtubeId(link.href);
        if (!id || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        const player = document.createElement('iframe');
        player.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1&enablejsapi=1`;
        player.title = link.textContent.trim() || 'Video';
        player.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
        player.allowFullscreen = true;
        player.referrerPolicy = 'strict-origin-when-cross-origin'; // YouTube refuses to play without a referrer
        const frame = document.createElement('div');
        frame.className = link.className;
        frame.append(player);
        link.replaceWith(frame);
        player.focus();
        // Opening the video on YouTube pauses the one in the page
        frame.parentElement.querySelector('[data-cm-video-external]')?.addEventListener('click', () => {
          const pause = JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] });
          player.contentWindow?.postMessage(pause, 'https://www.youtube-nocookie.com');
        });
      });
    });
  }

  /* Image galleries: a thumbnail button shows the main image it controls */
  function initGalleries(root) {
    root.querySelectorAll('[data-cm-gallery]').forEach((gallery) => {
      if (gallery.dataset.cmReady) return;
      gallery.dataset.cmReady = 'true';
      const images = gallery.querySelectorAll('[data-cm-gallery-main]');
      const thumbs = gallery.querySelectorAll('[data-cm-gallery-thumb]');
      thumbs.forEach((thumb, index) => {
        thumb.addEventListener('click', () => {
          images.forEach((image, i) => (image.hidden = i !== index));
          thumbs.forEach((other, i) => other.setAttribute('aria-pressed', String(i === index)));
        });
      });
    });
  }

  /* Animated chat (Wise24 hero): CSS plays the loop; picking a category or topic stops it and plays that chat */
  function initChats(root) {
    root.querySelectorAll('[data-cm-chat]').forEach((chat) => {
      if (chat.dataset.cmReady) return;
      chat.dataset.cmReady = 'true';
      const tabs = [...chat.querySelectorAll('[data-cm-chat-tab]')];
      const scenes = [...chat.querySelectorAll('[data-cm-chat-scene]')];

      const show = (sceneIndex, topicIndex) => {
        const scene = scenes[sceneIndex];
        const panels = scene.querySelectorAll('[data-cm-chat-panel]');
        chat.classList.add('is-manual');
        tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === sceneIndex)));
        scenes.forEach((other) => other.classList.toggle('is-active', other === scene));
        scene
          .querySelectorAll('[data-cm-chat-topic]')
          .forEach((topic, i) => topic.setAttribute('aria-pressed', String(i === topicIndex)));
        panels.forEach((panel) => (panel.hidden = true));
        void chat.offsetWidth; // restarts the panel's animations, also when the same chat is picked again
        panels[topicIndex].hidden = false;
      };

      chat.addEventListener('click', (event) => {
        const tab = event.target.closest('[data-cm-chat-tab]');
        const topic = event.target.closest('[data-cm-chat-topic]');
        if (tab) show(tabs.indexOf(tab), 0);
        if (topic) {
          const scene = topic.closest('[data-cm-chat-scene]');
          show(scenes.indexOf(scene), [...scene.querySelectorAll('[data-cm-chat-topic]')].indexOf(topic));
        }
      });
    });
  }

  /* Video dialogs ("Hear from our client") */
  function initDialogs(root) {
    root.querySelectorAll('[data-cm-dialog-open]').forEach((button) => {
      if (button.dataset.cmReady) return;
      button.dataset.cmReady = 'true';
      const dialog = document.getElementById(button.dataset.cmDialogOpen);
      if (!dialog) return;
      const video = dialog.querySelector('video');

      button.addEventListener('click', () => {
        dialog.showModal();
        video?.play().catch(() => {});
      });
      dialog.addEventListener('close', () => video?.pause());
      dialog.querySelectorAll('[data-cm-dialog-close]').forEach((close) =>
        close.addEventListener('click', () => dialog.close())
      );
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    });
  }

  /* "Request Free Audit" popup. Delegated, so buttons in any section, including
     ones the theme editor re-renders, open it; the link's own URL is the no-JavaScript fallback. */
  const auditDialog = () => document.getElementById('CmFreeAudit');
  document.addEventListener('click', (event) => {
    const link = event.target.closest('.free-audit-btn a');
    const dialog = auditDialog();
    if (!link || !dialog || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!dialog.open) dialog.showModal();
  });

  /* Audit areas: a dropdown of checkboxes whose ticked values are sent as one field */
  function initAuditAreas(dialog) {
    const wrap = dialog.querySelector('[data-cm-audit-areas]');
    if (!wrap) return;
    const toggle = wrap.querySelector('.cm-audit-areas__toggle');
    const label = toggle.querySelector('span');
    const panel = wrap.querySelector('.cm-audit-areas__panel');
    const value = wrap.querySelector('[data-cm-audit-value]');
    const boxes = [...panel.querySelectorAll('input[type="checkbox"]')];
    const setOpen = (open) => {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    };
    const update = () => {
      const picked = boxes.filter((box) => box.checked).map((box) => box.value);
      value.value = picked.join(', ');
      label.textContent = value.value || label.dataset.placeholder;
      toggle.classList.toggle('is-empty', !picked.length);
      boxes[0].setCustomValidity(picked.length ? '' : 'Please select at least one audit area.');
    };
    toggle.addEventListener('click', () => setOpen(panel.hidden));
    panel.addEventListener('change', update);
    // The browser can only point at a visible field, so a missing choice opens the list
    boxes[0].addEventListener('invalid', () => setOpen(true));
    dialog.addEventListener('click', (event) => {
      if (!wrap.contains(event.target)) setOpen(false);
    });
    wrap.addEventListener('focusout', (event) => {
      const next = event.relatedTarget;
      // Pressing a label moves the focus to the dialog around the list for a moment: that is not leaving it
      if (next && !wrap.contains(next) && !next.contains(wrap)) setOpen(false);
    });
    wrap.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      toggle.focus();
    });
    update();
  }

  function initAuditDialog(root) {
    const dialog = root.id === 'CmFreeAudit' ? root : root.querySelector('#CmFreeAudit');
    if (!dialog || dialog.dataset.cmReady) return;
    dialog.dataset.cmReady = 'true';
    dialog.querySelectorAll('[data-cm-dialog-close]').forEach((close) =>
      close.addEventListener('click', () => dialog.close())
    );
    // Close on a click on the backdrop (outside the dialog box)
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) dialog.close();
    });
    initAuditAreas(dialog);
    // The captcha opens in the page body. A modal dialog covers it and blocks clicks on it, so on submit the
    // popup is reopened as a plain (not modal) dialog. Escape then has to be handled here.
    const form = dialog.querySelector('form');
    form?.querySelector('[type="submit"]')?.addEventListener('click', () => {
      if (dialog.classList.contains('is-under-captcha') || !form.checkValidity()) return;
      const scroll = dialog.scrollTop;
      dialog.classList.add('is-under-captcha');
      dialog.close();
      dialog.show();
      dialog.scrollTop = scroll;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dialog.open && dialog.classList.contains('is-under-captcha')) dialog.close();
    });
    dialog.addEventListener('close', () => {
      // The close event arrives late: after a switch the popup is open again and keeps the class
      if (!dialog.open) dialog.classList.remove('is-under-captcha');
    });
    // A submission with errors reloads the page; reopen the popup so the errors are seen
    if (dialog.querySelector('[data-cm-audit-error]') && !dialog.open) dialog.showModal();
  }

  /* Blog post "In this article" contents, built from the post's h2 headings */
  function initBlogToc(root) {
    root.querySelectorAll('#table-of-contents').forEach((toc) => {
      if (toc.dataset.cmReady) return;
      toc.dataset.cmReady = 'true';
      const page = toc.closest('.cm-page--blog-detail-page');
      const content = page?.querySelector('.dynamic-content');
      if (!content) return;
      const headings = [...content.querySelectorAll('h2')].filter((heading) => heading.textContent.trim());

      if (!headings.length) {
        page.querySelector('.post-sidebar-col')?.setAttribute('hidden', '');
        const grid = page.querySelector('.blog-layout-grid');
        if (grid) grid.style.gridTemplateColumns = '1fr';
        return;
      }

      const list = document.createElement('ul');
      const links = new Map();
      headings.forEach((heading, index) => {
        if (!heading.id) {
          const slug = heading.textContent
            .toLowerCase()
            .replace(/[^a-z0-9\s-]/g, '')
            .trim()
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-');
          heading.id = slug && !document.getElementById(slug) ? slug : `heading-${index}`;
        }
        const item = document.createElement('li');
        item.className = `toc-${heading.tagName.toLowerCase()}`;
        const link = document.createElement('a');
        link.href = `#${heading.id}`;
        link.textContent = heading.textContent.trim();
        link.addEventListener('click', (event) => {
          event.preventDefault();
          const top = heading.getBoundingClientRect().top + window.scrollY - 140;
          window.scrollTo({ top, behavior: reduceMotion ? 'auto' : 'smooth' });
          history.pushState(null, '', `#${heading.id}`);
        });
        item.append(link);
        list.append(item);
        links.set(heading, link);
      });
      toc.append(list);

      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            links.forEach((link) => link.classList.remove('active'));
            links.get(entry.target)?.classList.add('active');
          });
        },
        { rootMargin: '-120px 0px -70% 0px', threshold: 0 }
      );
      headings.forEach((heading) => observer.observe(heading));
    });
  }

  /* Masonry grids: absolute positions, each card goes into the
     shortest column, column count from the CSS item width. Below 768px they stack. */
  function layoutMasonry(grid) {
    const items = [...grid.querySelectorAll(':scope > .masonry-grid-item')].filter((item) => !item.hidden);
    const stacked = window.matchMedia('(max-width: 767px)').matches;
    grid.querySelectorAll(':scope > .masonry-grid-item').forEach((item) => {
      item.style.position = item.style.left = item.style.top = '';
    });
    grid.style.position = grid.style.height = '';
    if (stacked || !items.length) return;
    const width = grid.clientWidth;
    const columnWidth = items[0].getBoundingClientRect().width;
    const columns = Math.max(1, Math.round(width / columnWidth));
    const heights = new Array(columns).fill(0);
    const placed = items.map((item) => item.getBoundingClientRect().height);
    grid.style.position = 'relative';
    items.forEach((item, index) => {
      const column = heights.indexOf(Math.min(...heights));
      item.style.position = 'absolute';
      item.style.left = `${(column * 100) / columns}%`;
      item.style.top = `${heights[column]}px`;
      heights[column] += placed[index];
    });
    grid.style.height = `${Math.max(...heights)}px`;
  }

  function initMasonry(root) {
    root.querySelectorAll('.masonry-grid').forEach((grid) => {
      const relayout = () => requestAnimationFrame(() => layoutMasonry(grid));
      relayout();
      if (grid.dataset.cmMasonry) return;
      grid.dataset.cmMasonry = 'true';
      grid.addEventListener('load', relayout, true);
      grid.addEventListener('cm:layout', relayout);
      new ResizeObserver(relayout).observe(grid);
    });
  }

  function init(root = document) {
    initVideos(root);
    initNavigation(root);
    initAccordions(root);
    initLoadMore(root);
    initLazyVideo(root);
    initReveal(root);
    initSliders(root);
    initGalleries(root);
    initChats(root);
    initDialogs(root);
    initAuditDialog(root);
    initBlogToc(root);
    initMasonry(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init());
  else init();
  document.addEventListener('shopify:section:load', (event) => init(event.target));
})();
