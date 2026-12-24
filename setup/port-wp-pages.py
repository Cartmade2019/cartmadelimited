#!/usr/bin/env python3
"""
Ports WordPress pages whose content is hard-coded in PHP templates (service pages, products,
partner reviews, legal pages ...) into Shopify sections, keeping the rendered markup exactly.

How:
  1. Each page is rendered by the local WordPress site (https://localhost/cartmade/?pagename=<slug>)
     and the HTML between <div id="content-wrapper"> and the site footer is taken.
  2. That markup is cleaned for Shopify:
       - lazyload placeholders are replaced by the real image (data-src -> src), <noscript> copies dropped
       - wp-content media -> Shopify Files CDN URLs (uploads) or theme assets (theme images, videos)
       - links to WordPress URLs -> the Shopify URL from the redirect map
       - ClickUp AJAX forms -> Shopify contact forms ({% form 'contact' %}) with contact[...] field names,
         returning to /pages/thank-you like the WordPress forms did; each form's first field is a hidden
         contact[Request Type] (REQUEST_TYPES) so the email says which form it came from
       - inline/data: scripts removed (the behaviours live in assets/cm-wp-pages.js)
  3. Every top-level element becomes one section, sections/cm-wp-<handle>-<nn>.liquid (schema class
     cm-scope, wrapped in the WordPress page id as .cm-page--<id>), and templates/page.<handle>.json lists
     them in order. Chunks over the 256 KB section limit are split into snippets.

Re-run after changing a WordPress page, then run setup/build-cm-css.py.

Usage:
  python setup/port-wp-pages.py collect   # fetch pages, write the media list (setup/wp-export/page-media-todo.json)
  python setup/port-wp-pages.py build     # needs setup/wp-export/page-media.json (WP path -> URL or asset name)
"""

import html as htmllib
import json
import pathlib
import re
import shutil
import ssl
import sys
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
WP_URL = 'https://localhost/cartmade/'
WP_DIR = pathlib.Path('C:/xampp/htdocs/cartmade/wp-content')
EXPORT = ROOT / 'setup/wp-export'
CACHE = EXPORT / 'pages-html'
MEDIA_TODO = EXPORT / 'page-media-todo.json'
MEDIA_MAP = EXPORT / 'page-media.json'

# WordPress slug -> Shopify page handle (WordPress slugs were kept as Shopify handles)
PAGES = [
    'about', 'our-services', 'portfolio-collection', 'contact-us',
    'autoparts-solution', 'ecommerce-seo', 'accessibility', 'shopify-mobile-app-development',
    'shopify-store-development', 'shopify-app-development', 'shopify-migration-agency', 'consulting',
    'cro-audit', 'cartmade-shopify-partners-reviews', 'our-products', 'pim-plus', 'cartmade-bound',
    'privacy-policy', 'cookie-policy',
]
# Pages whose WordPress template is not inside the theme layout's #content-wrapper
STANDALONE = {'wise24-privacy-policy'}
# Product pages: their CSS (css/our-products.css) styles body.op-body
OP_PAGES = {'our-products', 'pim-plus', 'cartmade-bound'}
SECTION_LIMIT = 200_000  # bytes; Shopify allows 256 KB per Liquid file

MEDIA_RE = re.compile(r'https?://(?:localhost/cartmade|(?:www\.)?cartmade\.com)/wp-content/([^"\'\s\),]+)')
UUID_RE = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
# ClickUp option ids used by hidden, pre-checked checkboxes (labels as on /our-products/)
CLICKUP_LABELS = {
    'e641b9cd-1545-4502-aa93-86979614772a': 'Cartmade Bound',
    '9fca86b9-9eb7-4cfd-ab90-72c4ac2358c1': 'PIM Plus',
}


# Hidden "Request Type" field per form (WordPress form id -> purpose), shown in the contact email
REQUEST_TYPES = {
    'wpClickupContact': 'Contact Form',
    'wpClickupAuditSeo': 'SEO Audit',
    'wpClickupAuditAutopart': 'Autoparts Project',
    'wpClickupAccessibilityAudit': 'Accessibility Audit',
    'wpCartmadeStoreAuditForm': 'CRO Store Audit',
    'wpCartmadeStrategyCallForm': 'Strategy Call (Consulting)',
    'wpCartmadeNewMigrationForm': 'Store Migration',
    'wpCartmadeShopifyAppForm': 'Shopify App Development',
    'wpCartmadeMobileAppForm': 'Mobile App Development',
    'wpCartmadeNewConsultationForm': 'Store Development Consultation',
    'wpClickupAudit': 'Free Audit',
}
PRODUCT_REQUEST_TYPES = {
    'our-products': 'Product Enquiry (Our Products)',
    'pim-plus': 'Product Enquiry (PIM Plus)',
    'cartmade-bound': 'Product Enquiry (Cartmade Bound)',
}


def fetch(slug):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f'{slug}.html'
    if not path.exists():
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE  # local XAMPP certificate
        with urllib.request.urlopen(f'{WP_URL}?pagename={slug}', context=ctx, timeout=120) as response:
            path.write_bytes(response.read())
    return path.read_text(encoding='utf-8')


def element_end(text, start):
    try:
        return element_at(text, start)
    except ValueError:
        return None


def element_at(text, start):
    """Returns the end index of the element whose start tag begins at text[start]."""
    tag = re.match(r'<([a-zA-Z0-9]+)', text[start:]).group(1)
    depth, i = 0, start
    pattern = re.compile(rf'<(/?){tag}\b[^>]*?(/?)>', re.I)
    for m in pattern.finditer(text, start):
        if m.group(2):  # self-closing
            continue
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return m.end()
    raise ValueError(f'unbalanced <{tag}> at {start}')


def strip_scripts(text):
    return re.sub(r'<script\b[^>]*>.*?</script>|<!--.*?-->', '', text, flags=re.S)


def content_of(page_html):
    """Markup inside #content-wrapper. Some WordPress templates close that div after the footer,
    so take everything up to the footer and drop surplus closing divs at the end."""
    a = page_html.index('<div id="content-wrapper">') + len('<div id="content-wrapper">')
    b = page_html.index('<footer id="footer-wrapper"')
    inner = strip_scripts(page_html[a:b]).strip()
    while len(re.findall(r'</div>', inner)) > len(re.findall(r'<div\b', inner)) and inner.endswith('</div>'):
        inner = inner[:-len('</div>')].rstrip()
    return inner


def modal(page_html, modal_id):
    m = re.search(rf'<div class="modal[^"]*" id="{modal_id}"', page_html)
    return page_html[m.start():element_at(page_html, m.start())] if m else ''


def top_level_children(text):
    """Splits markup into its top-level elements (text between elements is attached to the next one)."""
    out, i = [], 0
    while True:
        m = re.compile(r'<(?!/)([a-zA-Z0-9]+)').search(text, i)
        if not m:
            break
        end = element_end(text, m.start()) or len(text)
        out.append(text[i:end].strip())
        i = end
    tail = text[i:].strip()
    if tail and out:
        out[-1] += tail
    return [o for o in out if o]


def balance_divs(chunk):
    """Some WordPress template parts (the FAQ accordion) close </section> with a <div> still open and
    leave the matching </div> loose between elements. In one WordPress page the browser repaired that;
    split into Shopify sections, the loose </div> would close the section wrapper instead. Do what the
    browser did: drop closing tags that come before the chunk's first element, and close divs left open
    just before the root element's own end tag."""
    chunk = re.sub(r'^(\s*</div>)+\s*', '', chunk)
    missing = len(re.findall(r'<div\b', chunk)) - len(re.findall(r'</div>', chunk))
    while missing < 0 and re.search(r'</(?!div>)[a-zA-Z0-9]+>\s*</div>\s*$', chunk):
        chunk = re.sub(r'\s*</div>\s*$', '', chunk)  # loose </div> after the last element's end tag
        missing += 1
    if missing > 0:
        root = re.match(r'\s*<([a-zA-Z0-9]+)', chunk)
        end_tag = f'</{root.group(1)}>' if root else ''
        at = chunk.rfind(end_tag) if end_tag and root.group(1).lower() != 'div' else -1
        chunk = chunk[:at] + '</div>' * missing + chunk[at:] if at >= 0 else chunk + '</div>' * missing
    return chunk


def media_paths(text):
    return sorted(set(MEDIA_RE.findall(text)))


def collect():
    paths = set()
    for slug in PAGES:
        page = fetch(slug)
        body = content_of(page)
        if slug == 'portfolio-collection':
            body = portfolio_all_items(body)
        paths.update(media_paths(body))
        if 'data-bs-target="#testimonialModal"' in body:
            paths.update(media_paths(modal(page, 'testimonialModal')))
    paths = sorted(p.split('?')[0] for p in paths)
    MEDIA_TODO.write_text(json.dumps(paths, indent=1), encoding='utf-8')
    print(f'{len(paths)} media files -> {MEDIA_TODO.relative_to(ROOT)}')


# ---------------------------------------------------------------- build

def load_redirects():
    data = json.loads((EXPORT / 'content.json').read_text(encoding='utf-8'))
    return {r['path'].rstrip('/') or '/': r['target'] for r in data['redirects']}


def map_link(href, redirects, missing):
    m = re.match(r'^(?:https?://(?:localhost/cartmade|(?:www\.)?cartmade\.com))?(/[^#?]*)?([?#].*)?$', href)
    if not m or href.startswith(('//', 'mailto:', 'tel:')):
        return href
    if not href.startswith(('/', 'http://localhost', 'https://localhost', 'http://cartmade', 'https://cartmade', 'https://www.cartmade')):
        return href
    path, rest = (m.group(1) or '/'), (m.group(2) or '')
    if path.startswith(('/wp-content/', '/wp-json/', '/cdn/')):
        return href
    key = path.rstrip('/') or '/'
    if key == '/':
        return '/' + rest
    if key.startswith(('/pages/', '/blogs/', '/search')):
        return key + rest
    target = redirects.get(key)
    if target is None:
        missing.add(href)
        return href
    return target + rest


def media_url(path, media, missing):
    path = path.split('?')[0]
    target = media.get(path)
    if target is None:
        missing.add(path)
        return 'https://localhost/cartmade/wp-content/' + path
    if target.startswith('http'):
        return target
    return "{{ '" + target + "' | asset_url }}"


def fix_lazyload(text):
    text = re.sub(r'<noscript>.*?</noscript>', '', text, flags=re.S)

    def tag(m):
        t = m.group(0)
        if 'data-src=' not in t and 'data-srcset=' not in t:
            return t
        t = re.sub(r'\ssrc="data:[^"]*"', '', t)
        t = t.replace(' data-src=', ' src=').replace(' data-srcset=', ' srcset=').replace(' data-sizes=', ' sizes=')
        t = re.sub(r'\sclass="([^"]*)"', lambda c: (' class="' + re.sub(r'\s*\blazyload\b\s*', ' ', c.group(1)).strip() + '"'), t)
        t = t.replace(' class=""', '')
        # WP lazy-loaded this one via Smush; keep it lazy natively
        if t.startswith('<img') and 'loading=' not in t:
            t = re.sub(r'\s*/?>$', lambda e: ' loading="lazy"' + e.group(0), t)
        return t

    text = re.sub(r'<(?:img|source|iframe|video)\b[^>]*>', tag, text)
    return text


def image_size(path):
    """(width, height) of a local WordPress media file, read from its header (PNG, GIF, JPEG, WebP, SVG)."""
    try:
        data = (WP_DIR / path).read_bytes()
    except OSError:
        return None
    try:
        if data[:8] == b'\x89PNG\r\n\x1a\n':
            return int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')
        if data[:6] in (b'GIF87a', b'GIF89a'):
            return int.from_bytes(data[6:8], 'little'), int.from_bytes(data[8:10], 'little')
        if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
            kind = data[12:16]
            if kind == b'VP8X':
                return int.from_bytes(data[24:27], 'little') + 1, int.from_bytes(data[27:30], 'little') + 1
            if kind == b'VP8 ':
                return int.from_bytes(data[26:28], 'little') & 0x3FFF, int.from_bytes(data[28:30], 'little') & 0x3FFF
            if kind == b'VP8L':
                bits = int.from_bytes(data[21:25], 'little')
                return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        if data[:2] == b'\xff\xd8':
            i = 2
            while i < len(data) - 9:
                marker, length = data[i + 1], int.from_bytes(data[i + 2:i + 4], 'big')
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    return int.from_bytes(data[i + 7:i + 9], 'big'), int.from_bytes(data[i + 5:i + 7], 'big')
                i += 2 + length
        if path.lower().endswith('.svg'):
            head = data[:2000].decode('utf-8', 'ignore')
            svg = re.search(r'<svg\b[^>]*>', head)
            if svg:
                w = re.search(r'\swidth="([\d.]+)(?:px)?"', svg.group(0))
                h = re.search(r'\sheight="([\d.]+)(?:px)?"', svg.group(0))
                if w and h:
                    return round(float(w.group(1))), round(float(h.group(1)))
                vb = re.search(r'viewBox="[\d.\-]+[ ,]+[\d.\-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"', svg.group(0))
                if vb:
                    return round(float(vb.group(1))), round(float(vb.group(2)))
    except (IndexError, ValueError):
        return None
    return None


def add_image_sizes(text):
    """Gives WordPress <img> tags width and height from the media file, so the browser reserves their
    space before they load (less layout shift; theme check ImgWidthAndHeight). A size already in the
    markup is kept and the other side is scaled to match."""
    def tag(m):
        t = m.group(0)
        src = re.search(r'\ssrc="([^"]+)"', t)
        media = MEDIA_RE.match(src.group(1)) if src else None
        has_w, has_h = re.search(r'\swidth="(\d+)', t), re.search(r'\sheight="(\d+)', t)
        if not media or (has_w and has_h):
            return t
        size = image_size(media.group(1).split('?')[0])
        if not size or not size[0] or not size[1]:
            return t
        w, h = size
        if has_w:
            w, h = int(has_w.group(1)), round(int(has_w.group(1)) * h / w)
        elif has_h:
            w, h = round(int(has_h.group(1)) * w / h), int(has_h.group(1))
        # data-cm-size: assets/cm-overrides.css gives these height:auto at zero specificity, so a CSS width
        # still scales them proportionally and any WordPress height rule still wins
        extra = ('' if has_w else f' width="{w}"') + ('' if has_h else f' height="{h}"') + ' data-cm-size'
        return re.sub(r'\s*/?>$', lambda e: extra + e.group(0), t)

    return re.sub(r'<img\b[^>]*>', tag, text)


def drop_srcset(text):
    # Shopify Files serve the full image; responsive variants of WordPress uploads are not copied.
    text = re.sub(r'\s(?:srcset|sizes)="[^"]*"', '', text)
    return re.sub(r'\sstyle="--smush-placeholder-width:[^"]*"', '', text)


def request_type(form_id, page_handle):
    """What the form is for, sent as a hidden 'Request Type' field so the notification email shows it."""
    if form_id == 'leadForm':  # the product pages share one form
        return PRODUCT_REQUEST_TYPES.get(page_handle, 'Product Enquiry')
    return REQUEST_TYPES.get(form_id, 'General Enquiry')


def convert_forms(text, page_handle):
    def form(m):
        open_tag, inner = m.group(1), m.group(2)
        form_id = (re.search(r'\bid="([^"]+)"', open_tag) or [None, f'ContactForm-{page_handle}'])[1]
        form_class = re.search(r'\bclass="([^"]+)"', open_tag)
        attrs = f"id: '{form_id}'" + (f", class: '{form_class.group(1)}'" if form_class else '')

        def field(fm):
            t = fm.group(0)
            if re.search(r'type="(?:submit|button|reset)"', t):
                return t
            name = re.search(r'\sname="([^"]+)"', t)
            ident = re.search(r'\sid="([^"]+)"', t)
            is_email = 'type="email"' in t
            if name and name.group(1) in ('_wpnonce', '_wp_http_referer'):
                return ''  # WordPress nonce fields mean nothing to Shopify
            if name and ('hp' in name.group(1).lower() or name.group(1).startswith('_')):
                return t  # honeypot field: not sent as a contact field
            if is_email:
                new = 'contact[email]'
            elif re.search(r'type="checkbox"', t) and name:
                value = re.search(r'\svalue="([^"]*)"', t)
                new = f"contact[{name.group(1)} - {value.group(1) if value else ''}]"
            elif name:
                new = f'contact[{name.group(1)}]'
            elif ident:
                new = f'contact[{ident.group(1)}]'
            else:
                return t
            if name:
                return t.replace(name.group(0), f' name="{new}"', 1)
            return re.sub(r'^<(\w+)', lambda x: f'<{x.group(1)} name="{new}"', t)

        # ClickUp checkbox ids -> the visible label text, before the field is renamed
        inner = re.sub(r'(<input\b[^>]*type="checkbox"[^>]*>)(\s*)([^<]+)',
                       lambda c: (re.sub(r'\svalue="([^"]*)"', lambda v: ' value="' + (htmllib.escape(htmllib.unescape(c.group(3).strip()), quote=True) if UUID_RE.match(v.group(1)) else v.group(1)) + '"', c.group(1), count=1)
                                  + c.group(2) + c.group(3)), inner)
        inner = re.sub(r'(<input\b[^>]*type="checkbox"[^>]*\svalue=")([^"]+)(")',
                       lambda c: c.group(1) + CLICKUP_LABELS.get(c.group(2), c.group(2)) + c.group(3), inner)
        inner = re.sub(r'<(?:input|select|textarea)\b[^>]*>', field, inner)
        # ClickUp option ids -> readable values in the notification email
        inner = re.sub(r'<option([^>]*?)\svalue="([^"]*)"([^>]*)>([^<]*)</option>',
                       lambda o: f'<option{o.group(1)} value="{htmllib.escape(htmllib.unescape(o.group(4).strip()), quote=True) if UUID_RE.match(o.group(2)) else o.group(2)}"{o.group(3)}>{o.group(4)}</option>',
                       inner)
        # First field of the form (after the renaming above), so it is listed first in the email
        inner = (f'<input type="hidden" name="contact[Request Type]" '
                 f'value="{htmllib.escape(request_type(form_id, page_handle), quote=True)}">') + inner
        errors = '{%- if form.errors -%}<div class="form-group full-width" role="alert">{{ form.errors | default_errors }}</div>{%- endif -%}'
        if page_handle in OP_PAGES:
            # product pages show their own inline success panel (#formSuccess), as on WordPress
            success = '{%- if form.posted_successfully? -%}<span data-cm-form-success hidden></span>{%- endif -%}'
            return f"{{%- form 'contact', {attrs} -%}}{success}{errors}{inner}{{%- endform -%}}"
        return f"{{%- form 'contact', {attrs}, return_to: '/pages/thank-you' -%}}{errors}{inner}{{%- endform -%}}"

    return re.sub(r'(<form\b[^>]*>)(.*?)</form>', form, text, flags=re.S)


def ajax_projects(term):
    """All portfolio cards for a filter term, from the theme's load_more_projects AJAX action."""
    path = CACHE / f'portfolio-ajax-{term}.html'
    if not path.exists():
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        data = urllib.parse.urlencode({'action': 'load_more_projects', 'page': 1, 'posts_per_page': 500, 'term': term}).encode()
        url = WP_URL.split('?')[0].rstrip('/') + '/wp-admin/admin-ajax.php'
        with urllib.request.urlopen(urllib.request.Request(url, data=data), context=ctx, timeout=120) as response:
            path.write_bytes(response.read())
    return path.read_text(encoding='utf-8')


def portfolio_all_items(body):
    """WordPress pages the portfolio grid through admin-ajax; Shopify gets every card up front,
    tagged with its filter terms, and cm-wp-pages.js does the filtering and Load More."""
    grid = re.search(r'<div[^>]*\bid="collection-grid"[^>]*>', body)
    if not grid:
        return body
    end = element_at(body, grid.start())
    close = body.rindex('</div>', grid.start(), end)

    def items(html):
        out, i = [], 0
        for m in re.finditer(r'<div class="masonry-grid-item\b', html):
            if m.start() < i:
                continue
            i = element_at(html, m.start())
            out.append(html[m.start():i])
        return out

    def key(item):
        href = re.search(r'href="([^"]+)"', item)
        return href.group(1) if href else item[:200]

    page_items = items(body[grid.end():close])
    ajax = {'all': items(strip_scripts(ajax_projects('all')))}
    for term in sorted(set(re.findall(r'data-term="([^"]+)"', body)) - {'all'}):
        ajax[term] = items(strip_scripts(ajax_projects(term)))
    # first render keeps the page's order; filter pills use each term's AJAX order (data-ranks)
    seen = {key(it) for it in page_items}
    all_items = page_items + [it for it in ajax['all'] if key(it) not in seen]
    ranks = {}
    for term, term_items in ajax.items():
        for n, item in enumerate(term_items):
            ranks.setdefault(key(item), []).append(f'{term}:{n}')

    def tag(item):
        k = key(item)
        terms = ' '.join(r.split(':')[0] for r in ranks.get(k, []) if not r.startswith('all:'))
        return re.sub(r'^<div ', f'<div data-terms="{terms}" data-ranks="{" ".join(ranks.get(k, []))}" ', item, count=1)

    tagged = [tag(it) for it in all_items]
    return body[:grid.end()] + ''.join(tagged) + body[close:]


SVG_IDS = {'n': 0}


def fix_a11y(text):
    """WordPress markup fixes that are invisible on screen:
    - <img> without an alt attribute gets alt="" (the ones left are decorative arrows and icons), so
      screen readers skip them instead of reading out the file name;
    - ids inside inline SVGs (clip0_251_108 ...) repeat once per icon on a page, which is invalid and
      makes every url(#id) point at the first copy; each SVG gets its own suffix."""
    text = re.sub(r'<img\b(?![^>]*\salt=)([^>]*?)(\s*/?>)', r'<img\1 alt=""\2', text)

    # Only ids that repeat: a unique id may be a script or CSS hook (e.g. #timelinePath)
    counts = {}
    for found in re.findall(r'\sid="([^"]+)"', text):
        counts[found] = counts.get(found, 0) + 1

    def svg(m):
        body = m.group(0)
        ids = {i for i in re.findall(r'\sid="([^"]+)"', body) if counts.get(i, 0) > 1}
        if not ids:
            return body
        SVG_IDS['n'] += 1
        for old in ids:
            new = f'{old}-s{SVG_IDS["n"]}'
            body = body.replace(f'id="{old}"', f'id="{new}"').replace(f'#{old})', f'#{new})').replace(f'"#{old}"', f'"#{new}"')
        return body

    return re.sub(r'<svg\b.*?</svg>', svg, text, flags=re.S)


def clean(text, page_handle, redirects, media, missing_links, missing_media):
    text = re.sub(r'<script\b[^>]*>.*?</script>', '', text, flags=re.S)
    text = text.replace('{{', '{{ "{{" }}').replace('{%', '{{ "{%" }}')
    text = fix_lazyload(text)
    text = drop_srcset(text)
    text = add_image_sizes(text)
    text = MEDIA_RE.sub(lambda m: media_url(m.group(1), media, missing_media), text)
    text = re.sub(r'(\shref=")([^"]+)(")', lambda m: m.group(1) + map_link(htmllib.unescape(m.group(2)), redirects, missing_links).replace('&', '&amp;') + m.group(3), text)
    # Hero video on the home/portfolio pages starts after first paint (cm-wp.js)
    text = text.replace('<video id="customVideo"', '<video id="customVideo" data-cm-lazy-video')
    # Swiper sliders -> cm-wp.js scroll-snap sliders (per-view widths in assets/cm-overrides.css)
    autoplay = {'mySwiper': 5000, 'five-swiper': 3000, 'portfolio-swiper': 3000, 'work-cards-slider': 3000}
    text = re.sub(r'<div class="swiper ([^"]*)"', lambda m: m.group(0) + ''.join(
        f' data-cm-slider data-cm-autoplay="{delay}"' for name, delay in autoplay.items() if name in m.group(1).split())[:60], text)
    text = re.sub(r'\sdata-url="[^"]*admin-ajax\.php"', '', text)
    # Cookie policy: local site URL in visible text, consent toggles are a Complianz script
    text = text.replace('https://localhost/cartmade', 'https://cartmade.com')
    text = re.sub(r'<div id="cmplz-manage-consent-container-nojavascript">.*?</div>',
                  '<div id="cmplz-manage-consent-container-nojavascript">You can review or change your cookie choices at any time: '
                  '<a href="#" data-cm-cookie-preferences>manage cookie preferences</a>.</div>', text, flags=re.S)
    text = convert_forms(text, page_handle)
    text = fix_a11y(text)
    text = re.sub(r'[ \t]*\n\s*', '\n', text)
    return text


def page_id_and_body(content):
    m = re.match(r'<div id="([^"]+)">', content)
    if m and element_end(content, 0) == len(content):
        return m.group(1), content[m.end():-len('</div>')].strip()
    return None, content


def section_file(handle, index, chunk, wrapper_class, title, op_page, snippet_parts, head='', tail=''):
    schema_class = 'cm-scope op-body' if op_page else 'cm-scope'
    name = f'{title[:16]} {index:02d}'
    lines = [
        '{%- comment -%}',
        f'  Generated by setup/port-wp-pages.py from https://cartmade.com/{handle}/ (part {index:02d}). Do not edit by hand:',
        '  change the page in WordPress (or the converter) and re-run it.',
        '{%- endcomment -%}',
    ]
    open_div = f'<div class="{wrapper_class}">' if wrapper_class else ''
    close_div = '</div>' if wrapper_class else ''
    if snippet_parts:
        body = open_div + head + ''.join("{%- render '" + s + "' -%}" for s in snippet_parts) + tail + close_div
    else:
        body = open_div + chunk + close_div
    schema = {'name': name, 'class': schema_class, 'settings': []}
    return '\n'.join(lines) + '\n' + body + '\n\n{% schema %}\n' + json.dumps(schema, indent=2) + '\n{% endschema %}\n'


def split_chunk(chunk, limit=SECTION_LIMIT // 2):
    """Splits markup into pieces of at most ~limit characters, cutting after a '>' outside Liquid tags
    and outside inline <svg> elements (theme check parses each snippet on its own and rejects a split svg).
    (limit is in characters; half the byte limit leaves room for multi-byte text.)"""
    def inside_svg(at):
        return chunk.count('<svg', 0, at) > chunk.count('</svg>', 0, at)

    parts, i = [], 0
    while i < len(chunk):
        end = min(i + limit, len(chunk))
        if end < len(chunk):
            cut = chunk.rfind('>', i, end) + 1
            while cut > i and (chunk.rfind('{%', i, cut) > chunk.rfind('%}', i, cut)
                               or chunk.rfind('{{', i, cut) > chunk.rfind('}}', i, cut)
                               or inside_svg(cut)):
                cut = chunk.rfind('>', i, cut - 1) + 1
            end = cut if cut > i else end
        parts.append(chunk[i:end])
        i = end
    return parts


def split_cards(chunk, limit=SECTION_LIMIT // 2):
    """Splits a long list of <article> cards between two cards, so every snippet is valid HTML on its own.
    Returns (markup before the cards, card pieces, markup after them), or None when there is no such list."""
    starts = [m.start() for m in re.finditer('<article', chunk)]
    if len(starts) < 2:
        return None
    end = chunk.rindex('</article>') + len('</article>')
    head, tail = chunk[:starts[0]], chunk[end:]
    parts, begin, last = [], starts[0], starts[0]
    for at in starts[1:] + [end]:
        if at - begin > limit and last > begin:
            parts.append(chunk[begin:last])
            begin = last
        last = at
    parts.append(chunk[begin:end])
    if len((head + tail).encode('utf-8')) > SECTION_LIMIT or any(len(p) > limit for p in parts):
        return None
    return head, parts, tail


def build():
    media = json.loads(MEDIA_MAP.read_text(encoding='utf-8'))
    redirects = load_redirects()
    pages_meta = {p['handle']: p for p in json.loads((EXPORT / 'content.json').read_text(encoding='utf-8'))['pages']}
    missing_links, missing_media = set(), set()

    # Write only changed files and remove only stale ones afterwards: deleting everything
    # first makes `shopify theme dev` drop files from the remote theme.
    stale = set(list((ROOT / 'sections').glob('cm-wp-page-*.liquid')) + list((ROOT / 'snippets').glob('cm-wp-page-*.liquid')))

    def write(path, text):
        stale.discard(path)
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            path.write_text(text, encoding='utf-8')

    for handle in PAGES:
        page = fetch(handle)
        content = content_of(page)
        page_id, body = page_id_and_body(content)
        if 'data-bs-target="#testimonialModal"' in body:
            body += modal(page, 'testimonialModal')
        if handle == 'portfolio-collection':
            body = portfolio_all_items(body)
        body = clean(body, handle, redirects, media, missing_links, missing_media)
        body = body.replace('href="/"', 'href="{{ routes.root_url }}"')
        chunks = [c for c in (balance_divs(c) for c in top_level_children(body)) if c.strip()]
        if len(chunks) > 24:
            raise SystemExit(f'{handle}: {len(chunks)} sections, Shopify allows 25 per template')
        title = pages_meta.get(handle, {}).get('title', handle)
        wrapper = f'cm-page--{page_id}' if page_id else ''
        order, sections = [], {}
        for n, chunk in enumerate(chunks, 1):
            key = f'cm-wp-page-{handle}-{n:02d}'
            snippets, head, tail = [], '', ''
            if len(chunk.encode('utf-8')) > SECTION_LIMIT:
                head, parts, tail = split_cards(chunk) or ('', split_chunk(chunk), '')
                for k, part in enumerate(parts, 1):
                    snippet = f'{key}-part{k}'
                    write(ROOT / 'snippets' / f'{snippet}.liquid', f'{{%- comment -%}} Generated by setup/port-wp-pages.py: part {k} of {key} {{%- endcomment -%}}\n' + part + '\n')
                    snippets.append(snippet)
            write(ROOT / 'sections' / f'{key}.liquid',
                  section_file(handle, n, chunk, wrapper, title, handle in OP_PAGES, snippets, head, tail))
            sid = f'wp_{n:02d}'
            sections[sid] = {'type': key, 'settings': {}}
            order.append(sid)
        template = {'sections': sections, 'order': order}
        write(ROOT / 'templates' / f'page.{handle}.json', json.dumps(template, indent=2) + '\n')
        print(f'{handle}: {len(chunks)} sections, {len(body.encode("utf-8")) // 1024} KB, page id {page_id}')

    for old in stale:
        old.unlink()
        print('removed', old.name)

    if missing_links:
        print('Unmapped links:', *sorted(missing_links), sep='\n  ')
    if missing_media:
        print('Unmapped media:', *sorted(missing_media), sep='\n  ')


if __name__ == '__main__':
    {'collect': collect, 'build': build}[sys.argv[1] if len(sys.argv) > 1 else 'build']()
