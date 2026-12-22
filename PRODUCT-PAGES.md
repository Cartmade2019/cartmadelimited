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
