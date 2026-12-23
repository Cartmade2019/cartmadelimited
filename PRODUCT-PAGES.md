# Product pages: Figma build status

Figma file `UHSlyzuyQ9JbBHLxd9G2YD`, canvas **Product page** (`420:14237`). Each product has frames at
390, 768, 1024, 1280 and 1440, and most also have one at 1920. Pages are built from the reusable
`cm-app-*` sections, so a new product page is mostly a new template plus any section it is missing.

## Done

| Page | Template | Sections | Notes |
| --- | --- | --- | --- |
| Products listing | `page.our-products.json` | cm-products-hero, cm-product-showcase, cm-product-compare | "View details" links are hidden until each product page exists |
| AutoFit AI | `page.autofit-ai.json` | cm-app-hero, cm-app-features, cm-app-steps, cm-app-reviews, cm-app-problems, cm-app-cards, cm-faq (style "app"), cm-app-cta, cm-app-more, cm-contact | FAQ answers 2–5 were written for the build; please review the copy |
| Wise24 | `page.wise24.json` | cm-app-lead, cm-app-showcase, cm-app-problems (wide header, 3-up at 1024), cm-app-more (wide header), cm-contact | Hero has the animated chat (six "Animated chat" blocks, `cm-v2-app-chat.css`), timed as one 36s loop: keep six blocks |
| PIM Plus | `page.pim-plus.json` | cm-app-lead (brand style), cm-app-challenge, cm-app-benefits, cm-app-why, cm-app-more (3-up at 1024), cm-contact | Replaces the old WordPress port (`cm-wp-page-pim-plus-01`, now unused). Benefit panels are HTML (`.cmv2-apanel`), so they reflow on phones |
| MarketWise: Merchandiser | `page.marketwise-merchandiser.json` | cm-app-hero (no logos), cm-app-overview, cm-app-features (style "Image and bullets"), cm-app-more (3-up at 1024), cm-contact | `roomy_1024` on cm-app-more matches its own 1024 frame |
| Cartmade Bound | `page.cartmade-bound.json` | cm-products-hero (with steps), cm-app-stats, cm-app-cards (tile styles), cm-app-split (funnel, email), cm-app-process, cm-app-cta (plain black), cm-app-team, cm-app-lists, cm-faq (style "Cards"), cm-app-booking | Replaces the WordPress port (`cm-wp-page-cartmade-bound-01`, now unused). The form keeps the old field names. At 1920, "Who it's for" and "Why Cartmade" are 40 to 60px taller because their content is clipped in Figma |

Section heights match Figma within about 30px at every width, apart from the exceptions in the notes. The remaining gaps come from
inconsistencies in the Figma frames themselves; for example, review bars are drawn to real
proportions because the Figma fills are arbitrary.

## To do

### Test the Bound form
Send one test submission of the Cartmade Bound booking form and check the notification email.

### Confirm the content
- MarketWise rating: Figma says "( 1 )" in the hero and "5.0 (2 reviews)" in the overview.
- MarketWise "View demo store" has no link in Figma; it points to `https://marketwise.cartmade.com/`.
- The Figma App Store badge on MarketWise links to the Wise24 listing; the page uses
  `https://apps.shopify.com/marketwise-merchandiser`.

### Store side (Shopify admin, not theme code)
- Done on 2026-12-23: the `autofit-ai`, `wise24` and `marketwise-merchandiser` pages exist, and every product in the
  main menu links to its own page.
- Still to do: set `details_link` for each product in `page.our-products.json` so "View details" shows.

## How the pages were checked
Each width (390, 768, 1024, 1280, 1440, 1920) was compared against the Figma frame on the local
`shopify theme dev` preview, by section heights and side-by-side screenshots. Before you
preview an alternate template, create its page in the admin, or open
`/pages/our-products?view=<template-suffix>`.

## Handoff: where to pick up (updated 2026-12-23)

**Branch:** `design-improvement`. All five product pages are built; what is left is in "To do" above.

**Reusable building blocks (all in `sections/` with a matching `assets/cm-v2-app-*.css`)**
| Section | Use | Useful settings |
| --- | --- | --- |
| cm-app-hero | Dark hero with video or poster (AutoFit) | |
| cm-app-lead | Light split hero | `style`: default (badge and stats, Wise24) or brand (breadcrumb, logo, category, chips, PIM); `accent`; `button_arrows` |
| cm-app-features | Large feature cards with images | `style`: default (AutoFit) or bullets (MarketWise); `accent` |
| cm-app-showcase | Filterable feature cards with tabs (Wise24) | card size wide/third/half, App Store badge |
| cm-app-steps | Numbered setup steps | |
| cm-app-reviews | Review summary and cards | |
| cm-app-problems | Problem → solution cards | `head_style` wide, `three_up_1024` |
| cm-app-challenge | Two-tone statement and "solved by" cards (PIM) | |
| cm-app-benefits | Alternating copy and panel rows (PIM) | `panel_html` uses `.cmv2-apanel__*` classes; image fallback |
| cm-app-why | Intro and 2-column reason grid (PIM) | |
| cm-app-cards | Icon cards | `columns_desktop`, `columns_wide`; `card_style` tile / tile_small (Bound); `tags` |
| cm-app-cta | Blue grid, dark or plain black CTA band | `top_line` (plain black) |
| cm-app-more | "Other products we build" | `head_style` wide, `three_up_1024` |
| cm-app-overview | Gallery with thumbnails, price, highlights, facts (MarketWise) | `highlights`, `facts` |
| cm-app-stats | Bordered row of figures | |
| cm-app-split | Copy and list next to a funnel or example email | `visual`, `points_style` |
| cm-app-process | Phase columns and a message sequence | `steps` in each phase block: Title \| Text |
| cm-app-team | Black "why us" cards and a team panel | |
| cm-app-lists | Two cards with ticked lists | |
| cm-app-booking | Copy and booking form | `options`, `request_type`, `product` |
| cm-faq | FAQ with inline question blocks | `style`: app or cards; `anchor` |

Shared snippets: `cm-app-head` (eyebrow, h2, intro), `cm-app-btn`, `cm-slider-controls` and `cm-svg` (inline
icons from `assets/cm-v2-icon-*.svg`). Below 768 or 1024 the sliders use `[data-cm-slider]` from cm-wp.js;
CSS turns them into grids at wider widths.

**Breakpoints and tokens** (cm-v2.css): 390 / 768 / 1024 / 1280 / 1440 / 1920.
`--v2-gutter` 20/40/40/56/64/80, `--v2-section-y` 40/56/60/80/80/128, `--v2-stack` 32/40/40/48/56/64,
`--v2-max` 1760. Build and check every section at all six widths, including 1920.

**Working rules**
- Preview with `shopify theme dev` (http://127.0.0.1:9292). The storefront is password protected; ask the
  team for the password. Open a template before its page exists with `/pages/our-products?view=<suffix>`.
- Don't use `sed -i` on theme files: its temporary files break `shopify theme dev` uploads. Edit with an
  editor or a script.
- If a template uses a new section setting, save the template again after the section has uploaded.
  Otherwise the dev server drops the unknown setting.
- No commerce UI. WordPress slugs are the page handles (SEO).
- Commit and push only to `design-improvement`; `main` is connected to the live store.

## Banner animations

- Check Figma for motion as well as layout (`get_motion_context`, recursive). Only Wise24 and PIM Plus have any.
- Wise24: CSS keyframes in `cm-v2-app-chat.css`; content is in the template's chat blocks. `media_asset` is the empty browser frame.
  Categories and topics are buttons (`initChats` in `cm-wp.js`): a click stops the loop and plays that chat. The first
  topic's chat is from Figma; the other seven per category (`topic_chats`) are from the wise24.ai industry pages.
- PIM Plus: `cm-v2-pim-hub-animated.svg` carries its own CSS animation and replaces the static `cm-v2-pim-hub.webp`.
- Both stay still under `prefers-reduced-motion`.
