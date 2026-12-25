#!/usr/bin/env python3
"""
Builds assets/cm-base.css: the WordPress theme's own CSS, reduced to what the Shopify
cm-* sections use, scoped under .cm-scope and converted from rem to px.

Why:
  The WordPress theme sets html { font-size: 24px } and sizes everything in rem.
  Dawn assumes a 10px root, so the WP rules cannot be loaded as-is. Converting rem to
  px (x24) and scoping every rule to .cm-scope (the class each cm-* section carries)
  reproduces the WP design exactly without changing Dawn's own pages.

What is kept:
  A selector is kept when every class and id it names appears in a cm-* section or
  snippet (or in SAFELIST, for classes added by JavaScript). Element-only selectors
  (h1, p, a ...) are kept so the WP base typography applies inside cm sections.
  @keyframes are kept when a kept rule references them. @font-face is dropped: the
  theme declares the fonts itself (layout/theme.liquid).

Usage:
  python setup/build-cm-css.py [path/to/wp-theme]   (default: C:/xampp/htdocs/cartmade/wp-content/themes/WPSTARTER/cartmade_s)
Re-run after adding or changing a cm-* section.
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WP_THEME = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'C:/xampp/htdocs/cartmade/wp-content/themes/WPSTARTER/cartmade_s')
SOURCES = [  # same order WordPress loads them
    WP_THEME / 'css/vendor/bootstrap-5.3.7.min.css',
    WP_THEME / 'css/global.css',
    WP_THEME / 'css/thestyles.css',
    # page-specific stylesheets, loaded by WordPress only on those templates (scoped by their own wrappers)
    WP_THEME / 'css/our-products.css',  # .op-page / body.op-body (our-products, pim-plus, cartmade-bound)
    WP_THEME / 'css/partner-reviews.css',  # .cmpr-page
    WP_THEME.parent.parent.parent / 'plugins/complianz-gdpr/assets/css/document.min.css',  # cookie policy document
]
OUTPUT = ROOT / 'assets/cm-base.css'
SCOPE = '.cm-scope'
REM_PX = 24

# Classes added at runtime by assets/cm-theme.js or used only as state hooks.
SAFELIST = {
    'show', 'collapsed', 'collapsing', 'active', 'scrollBack', 'is-visible', 'revealed',
    'is-playing', 'menu-open', 'open',
    # inside blog post bodies (article.content) and the contents list cm-theme.js builds
    'cm-table-wrapper', 'cm-table', 'toc-h2', 'toc-h3', 'active-tag',
    # added by assets/cm-pages.js and the partner reviews script on ported WordPress pages
    'op-body', 'in', 'invalid', 'state-frozen', 'is-loading', 'modal-backdrop', 'modal-open', 'd-none',
    'cmpr-col', 'is-clamped', 'is-entering', 'is-js', 'is-active', 'is-done', 'open',
}

# WordPress wraps every page in #content-wrapper and a page id (#home-page ...).
# Shopify renders sections separately, so the wrapper is dropped and page ids become
# classes that a cm-* section puts on its root element, e.g. class="cm-page--home-page".
PAGE_IDS = {
    'home-page', 'single-landing-page', 'projectDetailPage', 'blog-detail-page', 'about-us-page',
    'service-page', 'collection-list-page', 'blog-archive-page',
}

# url(...) targets in the WP CSS, mapped to files in the Shopify assets folder
# (relative URLs resolve next to cm-base.css on the CDN).
URL_MAP = {
    '../img/icons/add.svg': 'cm-icon-add.svg',
    '../img/icons//minus.svg': 'cm-icon-minus.svg',
    '../img/icons/minus.svg': 'cm-icon-minus.svg',
    'https://cartmade.com/wp-content/uploads/2026/06/contact-us-bg.png': 'cm-contact-us-bg.png',
    '../images/chevron-down.svg': 'cm-cmplz-chevron-down.svg',  # complianz document.min.css
}

# Bootstrap :root variables and components we never use.
SKIP_SELECTOR_PATTERNS = [
    re.compile(r'\[data-bs-theme'),
    re.compile(r'::-webkit-(?!scrollbar)'),
]


def used_tokens():
    tokens = set(SAFELIST)
    files = list((ROOT / 'sections').glob('cm-*.liquid')) + list((ROOT / 'snippets').glob('cm-*.liquid'))
    for path in files:
        text = path.read_text(encoding='utf-8')
        for attr in re.findall(r'(?:class|id)\s*=\s*"([^"]*)"', text):
            attr = re.sub(r'\{\{.*?\}\}|\{%.*?%\}', ' ', attr)
            tokens.update(t for t in re.split(r'\s+', attr) if t)
        # classes passed as Liquid arguments: {% render 'cm-button', class: 'grey-btn' %}, image_tag: class: '...'
        for attr in re.findall(r"\bclass:\s*(?:'([^']*)'|\"([^\"]*)\")", text):
            tokens.update(t for t in re.split(r'\s+', ' '.join(attr)) if t)
        # classes toggled from Liquid strings, e.g. 'is-dark'
        tokens.update(re.findall(r"cm-class:([\w-]+)", text))
    return tokens


def strip_comments(css):
    return re.sub(r'/\*.*?\*/', '', css, flags=re.S)


def parse(css):
    """Returns a list of nodes: ('rule', selector, body) or ('at', prelude, children|None, raw_body)."""
    nodes, i, n = [], 0, len(css)
    while i < n:
        while i < n and css[i] in ' \t\r\n;':
            i += 1
        if i >= n:
            break
        brace = css.find('{', i)
        semi = css.find(';', i)
        if css[i] == '@' and semi != -1 and (brace == -1 or semi < brace):
            nodes.append(('at-line', css[i:semi].strip()))
            i = semi + 1
            continue
        if brace == -1:
            break
        prelude = css[i:brace].strip()
        depth, j = 1, brace + 1
        while j < n and depth:
            if css[j] == '{':
                depth += 1
            elif css[j] == '}':
                depth -= 1
            j += 1
        body = css[brace + 1:j - 1]
        if prelude.startswith('@'):
            name = prelude.split()[0].lower()
            if name in ('@media', '@supports', '@container', '@layer'):
                nodes.append(('at', prelude, parse(body), None))
            else:
                nodes.append(('at', prelude, None, body))
        else:
            nodes.append(('rule', prelude, body))
        i = j
    return nodes


def split_selectors(selector):
    parts, depth, cur = [], 0, ''
    for ch in selector:
        if ch in '([':
            depth += 1
        elif ch in ')]':
            depth -= 1
        if ch == ',' and depth == 0:
            parts.append(cur.strip())
            cur = ''
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    return parts


def selector_names(sel):
    # Drop :not(...) contents and attribute selectors before collecting names.
    core = re.sub(r':not\([^)]*\)', '', sel)
    core = re.sub(r'\[[^\]]*\]', '', core)
    classes = re.findall(r'\.((?:\\.|[\w-])+)', core)
    ids = re.findall(r'#((?:\\.|[\w-])+)', core)
    return [c.replace('\\', '') for c in classes], ids


def normalize_selector(sel):
    sel = re.sub(r'#content-wrapper\b\s*', '', sel.strip())
    sel = re.sub(r'#([\w-]+)', lambda m: f'.cm-page--{m.group(1)}' if m.group(1) in PAGE_IDS else m.group(0), sel)
    return sel.strip() or 'body'


def scope_selector(sel):
    sel = sel.strip()
    if sel in (':root', 'html', 'body', ':host'):
        return SCOPE
    sel = re.sub(r'^(html|body|:root)(?=[\s>.:#\[])', SCOPE, sel)
    if sel.startswith(SCOPE):
        return sel
    return f'{SCOPE} {sel}'


def keep_selector(sel, tokens):
    if any(p.search(sel) for p in SKIP_SELECTOR_PATTERNS):
        return False
    classes, ids = selector_names(sel)
    return all(c in tokens for c in classes) and all(i in tokens for i in ids)


def rem_to_px(text):
    def repl(m):
        px = float(m.group(1)) * REM_PX
        return f'{round(px, 3):g}px'
    return re.sub(r'(?<![\w.-])(-?\d*\.?\d+)rem\b', repl, text)


def rewrite_values(body):
    for src, dest in URL_MAP.items():
        body = body.replace(src, dest)
    return re.sub(r'(["\'])primaryFont(?: Fallback)?\1', "'Season Sans'", body)


PAGE_LAYOUT_PROPS = re.compile(
    r'^(position|top|right|bottom|left|inset|width|height|min-height|max-height|display|'
    r'margin(-\w+)?|padding(-\w+)?|overflow(-\w+)?|scroll-behavior)$'
)


def page_safe(body):
    """Drops page-layout declarations from an html/body rule body."""
    kept = []
    for decl in body.split(';'):
        if ':' not in decl:
            continue
        prop = decl.split(':', 1)[0].strip().lower()
        if not PAGE_LAYOUT_PROPS.match(prop):
            kept.append(decl.strip())
    return ';'.join(kept)


def emit(nodes, tokens, keyframes_used, out):
    for node in nodes:
        kind = node[0]
        if kind == 'rule':
            _, selector, body = node
            selectors = [normalize_selector(s) for s in split_selectors(selector)]
            kept = list(dict.fromkeys(scope_selector(s) for s in selectors if keep_selector(s, tokens)))
            if not kept or not body.strip():
                continue
            body = rewrite_values(rem_to_px(body.strip()))
            for name in re.findall(r'animation(?:-name)?\s*:\s*([^;]+)', body):
                keyframes_used.update(re.findall(r'[\w-]+', name))
            if SCOPE in kept:
                # html/body rules land on every section wrapper: keep inherited styling
                # (fonts, colours) but not page layout such as position:absolute or height:100%.
                kept.remove(SCOPE)
                scope_body = page_safe(body)
                if scope_body:
                    out.append(f'{SCOPE}{{{scope_body}}}')
                if not kept:
                    continue
            out.append(f'{",".join(kept)}{{{body}}}')
        elif kind == 'at':
            _, prelude, children, raw = node
            name = prelude.split()[0].lower()
            if children is not None:
                inner = []
                emit(children, tokens, keyframes_used, inner)
                if inner:
                    out.append(f'{rem_to_px(prelude)}{{{"".join(inner)}}}')
            elif name.endswith('keyframes'):
                out.append(('keyframes', prelude, rem_to_px(raw)))
            # @font-face, @page, @import ... are dropped on purpose


def main():
    tokens = used_tokens()
    out, keyframes_used = [], set()
    for src in SOURCES:
        css = strip_comments(src.read_text(encoding='utf-8', errors='ignore'))
        emit(parse(css), tokens, keyframes_used, out)

    final = []
    for item in out:
        if isinstance(item, tuple):
            _, prelude, raw = item
            if prelude.split()[-1] in keyframes_used:
                final.append(f'{prelude}{{{raw.strip()}}}')
        else:
            final.append(item)

    css = '\n'.join(final)
    css = re.sub(r'\s*\n\s*', ' ', css)
    css = re.sub(r'\s{2,}', ' ', css).replace('} ', '}\n')
    header = (
        '/* Generated by setup/build-cm-css.py from the WordPress cartmade_s theme. Do not edit by hand. */\n'
    )
    OUTPUT.write_text(header + css + '\n', encoding='utf-8', newline='\n')
    print(f'{OUTPUT.relative_to(ROOT)}: {len(final)} rules, {OUTPUT.stat().st_size // 1024} KB, {len(tokens)} tokens')


if __name__ == '__main__':
    main()
