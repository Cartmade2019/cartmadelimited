# Product pages: Figma build status

Figma file `UHSlyzuyQ9JbBHLxd9G2YD`, canvas **Product page** (`420:14237`). Each product has frames at
390, 768, 1024, 1280 and 1440, and most also have one at 1920. Pages are built from the reusable
`cm-app-*` sections, so a new product page is mostly a new template plus any section it is missing.

## Done

| Page | Template | Sections | Notes |
| --- | --- | --- | --- |
| Products listing | `page.our-products.json` | cm-products-hero, cm-product-showcase, cm-product-compare | "View details" links are hidden until each product page exists |
| AutoFit AI | `page.autofit-ai.json` | cm-app-hero, cm-app-features, cm-app-steps, cm-app-reviews, cm-app-problems, cm-app-cards, cm-faq (style "app"), cm-app-cta, cm-app-more, cm-contact | FAQ answers 2–5 were written for the build; please review the copy |
| Wise24 | `page.wise24.json` | cm-app-lead, cm-app-showcase, cm-app-problems (wide header, 3-up at 1024), cm-app-more (wide header), cm-contact | Figma has no 1920 frame, so that width is extrapolated |
| PIM Plus | `page.pim-plus.json` | cm-app-lead (brand style), cm-app-challenge, cm-app-benefits, cm-app-why, cm-app-more (3-up at 1024), cm-contact | Replaces the old WordPress port (`cm-wp-page-pim-plus-01`, now unused). Benefit panels are HTML (`.cmv2-apanel`), so they reflow on phones |

Section heights match Figma within about 20px at every width. The remaining gaps come from
inconsistencies in the Figma frames themselves; for example, review bars are drawn to real
proportions because the Figma fills are arbitrary.

## To do

### MarketWise: Merchandiser
- Frames: 1920 `866:30762`, 1440 `869:5955` (look up the others on the canvas).
- Sections: 01 Brand hero, 02 Overview, 03 Features, 04 More products, 05 Contact.
- Create `templates/page.marketwise-merchandiser.json`. The hero is probably cm-app-lead; check
  whether Overview and Features can reuse cm-app-cards, cm-app-features or cm-app-showcase.

### Cartmade Bound
- Frame: 1440 `880:6504` (13 sections; look up the other widths on the canvas).
- Redo `templates/page.cartmade-bound.json`, which is still the WordPress port.
- Likely needs new sections; reuse cm-app-* where the layout matches.

### Store side (Shopify admin, not theme code)
- Create the pages `autofit-ai`, `wise24` and `marketwise-merchandiser`, each with its matching template
  (`pim-plus` and `cartmade-bound` already exist).
- Point the main-menu **Products** submenu links at `/pages/<handle>` instead of the
  `/pages/our-products#anchor` links.
- Then set `details_link` for each product in `page.our-products.json` so "View details" shows.

## How the pages were checked
Each width (390, 768, 1024, 1280, 1440, 1920) was compared against the Figma frame on the local
`shopify theme dev` preview, by section heights and side-by-side screenshots. Before you
preview an alternate template, create its page in the admin, or open
`/pages/our-products?view=<template-suffix>`.

## Handoff: where to pick up (updated 2026-12-22)

**Branch:** `design-improvement`. Everything is committed and pushed. Before you start, pull on the new device:
`git checkout design-improvement && git pull`.

**Next task: the MarketWise: Merchandiser page**
1. In Figma, open canvas `420:14237` and find the MarketWise frames (1920 `866:30762`, 1440 `869:5955`; the
   390/768/1024/1280 frames are next to them on the canvas).
   - Section heights at 1920: hero 874, overview 933, features 1923, more 777, contact 940.
   - Section heights at 1440: hero 704, overview 825, features 1688, more 773, contact 915.
2. Copy the structure of `templates/page.wise24.json` into `templates/page.marketwise-merchandiser.json`
   and change the sections to match. Reuse cm-app-lead for the hero, and cm-app-cards or cm-app-showcase
   for overview and features where they fit. For "other products", use AutoFit, Wise24 and PIM Plus with
   links to `/pages/autofit-ai`, `/pages/wise24` and `/pages/pim-plus`.
3. Then do **Cartmade Bound** (1440 frame `880:6504`, 13 sections) by redoing `templates/page.cartmade-bound.json`.

**Reusable building blocks (all in `sections/` with a matching `assets/cm-v2-app-*.css`)**
| Section | Use | Useful settings |
| --- | --- | --- |
| cm-app-hero | Dark hero with video or poster (AutoFit) | |
| cm-app-lead | Light split hero | `style`: default (badge and stats, Wise24) or brand (breadcrumb, logo, category, chips, PIM); `accent`; `button_arrows` |
| cm-app-features | Large feature cards with images | |
| cm-app-showcase | Filterable feature cards with tabs (Wise24) | card size wide/third/half, App Store badge |
| cm-app-steps | Numbered setup steps | |
| cm-app-reviews | Review summary and cards | |
| cm-app-problems | Problem → solution cards | `head_style` wide, `three_up_1024` |
| cm-app-challenge | Two-tone statement and "solved by" cards (PIM) | |
| cm-app-benefits | Alternating copy and panel rows (PIM) | `panel_html` uses `.cmv2-apanel__*` classes; image fallback |
| cm-app-why | Intro and 2-column reason grid (PIM) | |
| cm-app-cards | Icon cards | `columns_desktop`, `columns_wide` |
| cm-app-cta | Blue grid or dark CTA band | |
| cm-app-more | "Other products we build" | `head_style` wide, `three_up_1024` |
| cm-faq | FAQ (style "app" with inline question blocks) | |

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
