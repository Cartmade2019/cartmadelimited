"""
Exports Cartmade's WordPress content (FAQs, testimonials, projects, team, services, menus)
from the local WordPress database into setup/wp-export/content.json, with values already
shaped for the Shopify metaobjects that setup/content-model.mjs defines.

Usage: python setup/export-wp.py [path-to-wordpress]   (default C:/xampp/htdocs/cartmade)

Database credentials are read from wp-config.php and passed to the mysql client through
the MYSQL_PWD environment variable; they are never written to the output.
Rich text fields are converted from WordPress HTML to Shopify's rich text JSON.
"""
import html
import json
import os
import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path

WP = Path(sys.argv[1] if len(sys.argv) > 1 else 'C:/xampp/htdocs/cartmade')
MYSQL = 'C:/xampp/mysql/bin/mysql.exe'
OUT = Path(__file__).resolve().parent / 'wp-export' / 'content.json'
LIVE_UPLOADS = 'https://cartmade.com/wp-content/uploads/'


def wp_config():
    text = (WP / 'wp-config.php').read_text(encoding='utf-8', errors='replace')
    get = lambda key: re.search(r"define\(\s*'%s',\s*'([^']*)'" % key, text).group(1)
    prefix = re.search(r"\$table_prefix\s*=\s*'([^']+)'", text).group(1)
    return get('DB_NAME'), get('DB_USER'), get('DB_PASSWORD'), get('DB_HOST'), prefix


DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, P = wp_config()


def query(sql):
    env = dict(os.environ, MYSQL_PWD=DB_PASSWORD)
    out = subprocess.run(
        [MYSQL, '-u', DB_USER, '-h', DB_HOST, '--default-character-set=utf8mb4', '-B', '-N', DB_NAME, '-e', sql],
        env=env, capture_output=True, check=True,
    ).stdout.decode('utf-8')
    rows = []
    for line in out.split('\n'):
        line = line.rstrip('\r')  # the Windows client ends rows with \r\n
        if line:
            rows.append(line.split('\t'))
    return rows


def unescape_cell(value):
    # mysql batch mode escapes newlines, tabs and backslashes in cell values
    return value.replace('\\n', '\n').replace('\\t', '\t').replace('\\\\', '\\')


def posts(post_type):
    rows = query(
        f"SELECT ID, post_title, post_name, post_content, post_date, menu_order FROM {P}posts "
        f"WHERE post_type='{post_type}' AND post_status='publish' ORDER BY post_date ASC, ID ASC"
    )
    return [
        {'id': int(r[0]), 'title': html.unescape(unescape_cell(r[1])), 'slug': r[2],
         'content': unescape_cell(r[3]), 'date': r[4], 'menu_order': int(r[5])}
        for r in rows
    ]


def meta(post_ids):
    if not post_ids:
        return {}
    rows = query(f"SELECT post_id, meta_key, meta_value FROM {P}postmeta WHERE post_id IN ({','.join(map(str, post_ids))})")
    result = {}
    for pid, key, value in rows:
        result.setdefault(int(pid), {})[key] = unescape_cell(value)
    return result


def terms(post_ids, taxonomy):
    if not post_ids:
        return {}
    rows = query(
        f"SELECT r.object_id, t.slug, t.name FROM {P}term_relationships r "
        f"JOIN {P}term_taxonomy tt USING(term_taxonomy_id) JOIN {P}terms t USING(term_id) "
        f"WHERE tt.taxonomy='{taxonomy}' AND r.object_id IN ({','.join(map(str, post_ids))})"
    )
    result = {}
    for pid, slug, name in rows:
        result.setdefault(int(pid), []).append({'handle': slug, 'name': html.unescape(name)})
    return result


_attachments = {}


def attachment(attachment_id):
    """Returns {file, local_path, url} for a media library attachment id, or None."""
    try:
        attachment_id = int(attachment_id)
    except (TypeError, ValueError):
        return None
    if attachment_id not in _attachments:
        rows = query(f"SELECT meta_value FROM {P}postmeta WHERE post_id={attachment_id} AND meta_key='_wp_attached_file'")
        if rows:
            rel = rows[0][0]
            local = WP / 'wp-content' / 'uploads' / rel
            _attachments[attachment_id] = {
                'file': rel,
                'local_path': str(local).replace('\\', '/'),
                'exists': local.exists(),
                'url': LIVE_UPLOADS + rel,
            }
        else:
            _attachments[attachment_id] = None
    return _attachments[attachment_id]


def autop(text):
    """Minimal wpautop: blank-line separated blocks become paragraphs unless already block HTML."""
    text = text.replace('\r\n', '\n').strip()
    if not text:
        return ''
    blocks = re.split(r'\n\s*\n', text)
    out = []
    for block in blocks:
        block = block.strip()
        if re.match(r'^<(p|ul|ol|h[1-6]|div|blockquote|table|figure)\b', block, re.I):
            out.append(block)
        else:
            out.append('<p>' + block.replace('\n', '<br>') + '</p>')
    return '\n'.join(out)


WP_BLOCKS = (r'(?:table|thead|tfoot|caption|col|colgroup|tbody|tr|td|th|div|dl|dd|dt|ul|ol|li|pre|form|map|area|'
             r'blockquote|address|math|style|p|h[1-6]|hr|fieldset|legend|section|article|aside|hgroup|header|'
             r'footer|nav|figure|figcaption|details|menu|summary)')


def wpautop(text):
    """Port of WordPress wpautop(): turns double line breaks into paragraphs and single ones into <br />."""
    if not text.strip():
        return ''
    b = WP_BLOCKS
    text = text.replace('\r\n', '\n').replace('\r', '\n') + '\n'
    text = re.sub(r'<br\s*/?>\s*<br\s*/?>', '\n\n', text)
    text = re.sub(r'(<' + b + r'[\s/>])', r'\n\n\1', text)
    text = re.sub(r'(</' + b + r'>)', r'\1\n\n', text)
    text = re.sub(r'(<hr\s*?/?>)', r'\1\n\n', text)
    text = re.sub(r'\n\n+', '\n\n', text)
    text = ''.join('<p>' + part.strip('\n') + '</p>\n' for part in re.split(r'\n\s*\n', text) if part.strip())
    text = re.sub(r'<p>\s*</p>', '', text)
    text = re.sub(r'<p>([^<]+)</(div|address|form)>', r'<p>\1</p></\2>', text)
    text = re.sub(r'<p>\s*(</?' + b + r'[^>]*>)\s*</p>', r'\1', text)
    text = re.sub(r'<p>(<li.+?)</p>', r'\1', text)
    text = re.sub(r'<p><blockquote([^>]*)>', r'<blockquote\1><p>', text, flags=re.I)
    text = text.replace('</blockquote></p>', '</p></blockquote>')
    text = re.sub(r'<p>\s*(</?' + b + r'[^>]*>)', r'\1', text)
    text = re.sub(r'(</?' + b + r'[^>]*>)\s*</p>', r'\1', text)
    text = re.sub(r'<br\s*/?>', '<br />', text)
    text = re.sub(r'(?<!<br />)\s*\n', '<br />\n', text)
    text = re.sub(r'(</?' + b + r'[^>]*>)\s*<br />', r'\1', text)
    text = re.sub(r'<br />(\s*</?(?:p|li|div|dl|dd|dt|th|pre|td|ul|ol)[^>]*>)', r'\1', text)
    return re.sub(r'\n</p>$', '</p>', text).strip()


def clean_html(text):
    """Removes presentational WordPress/editor noise only; text, links, lists, tables and images are kept."""
    text = re.sub(r'<style\b.*?</style>', '', text, flags=re.S | re.I)  # table styling now lives in the theme
    text = re.sub(r'\s(?:aria-level|data-start|data-end|dir)="[^"]*"', '', text)
    text = re.sub(r'\sstyle="(?:font-weight:\s*400;?|background-color:\s*#fff\s*!important;?)\s*"', '', text)
    text = re.sub(r'\sclass="(?:(?:align|size-)\w+\s*)*wp-image-\d+[^"]*"', '', text)
    text = re.sub(r'(<figure[^>]*>\s*<img[^>]*>)\s*</p>', r'\1', text)  # autop leaves a stray </p> after a caption image
    for _ in range(3):  # unwrap attribute-less spans, innermost first
        text = re.sub(r'<span>((?:(?!<span\b).)*?)</span>', r'\1', text, flags=re.S)
    text = re.sub(r'<(h[1-6])>\s*<b>(.*?)</b>\s*</\1>', r'<\1>\2</\1>', text, flags=re.S)  # headings are bold already
    text = re.sub(r'<p>(?:\s|&nbsp;|<br />)*</p>', '', text)
    text = re.sub(r'\n{2,}', '\n', text)
    return text.strip()


class RichText(HTMLParser):
    """Converts simple HTML (p, br, a, strong/b, em/i, ul/ol/li, h1-h6) to Shopify rich text JSON."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {'type': 'root', 'children': []}
        self.block = None
        self.list = None
        self.link = None
        self.bold = 0
        self.italic = 0

    def _ensure_block(self):
        if self.block is None:
            self.block = {'type': 'paragraph', 'children': []}
            (self.list['children'] if self.list else self.root['children']).append(self.block)
        return self.block

    def _close_block(self):
        if self.block is not None and not self.block['children']:
            parent = self.list['children'] if self.list and self.block['type'] == 'list-item' else self.root['children']
            if self.block in parent:
                parent.remove(self.block)
        self.block = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in ('p', 'div') or re.fullmatch(r'h[1-6]', tag):
            self._close_block()
            self.block = {'type': 'heading', 'level': int(tag[1]), 'children': []} if tag[0] == 'h' and len(tag) == 2 else {'type': 'paragraph', 'children': []}
            self.root['children'].append(self.block)
        elif tag in ('ul', 'ol'):
            self._close_block()
            self.list = {'type': 'list', 'listType': 'ordered' if tag == 'ol' else 'unordered', 'children': []}
            self.root['children'].append(self.list)
        elif tag == 'li':
            self._close_block()
            self.block = {'type': 'list-item', 'children': []}
            (self.list or self.root)['children'].append(self.block)
        elif tag == 'a':
            self.link = {'type': 'link', 'url': attrs.get('href', ''), 'children': []}
            if attrs.get('target') == '_blank':
                self.link['target'] = '_blank'
            self._ensure_block()['children'].append(self.link)
        elif tag in ('strong', 'b'):
            self.bold += 1
        elif tag in ('em', 'i'):
            self.italic += 1
        elif tag == 'br':
            self._add_text('\n')

    def handle_endtag(self, tag):
        if tag in ('p', 'div', 'li') or re.fullmatch(r'h[1-6]', tag):
            self._close_block()
        elif tag in ('ul', 'ol'):
            self._close_block()
            self.list = None
        elif tag == 'a':
            self.link = None
        elif tag in ('strong', 'b'):
            self.bold = max(0, self.bold - 1)
        elif tag in ('em', 'i'):
            self.italic = max(0, self.italic - 1)

    def handle_data(self, data):
        if not data.strip() and self.block is None:
            return
        self._add_text(re.sub(r'\s+', ' ', data) if data.strip() else ' ')

    def _add_text(self, value):
        node = {'type': 'text', 'value': value}
        if self.bold:
            node['bold'] = True
        if self.italic:
            node['italic'] = True
        target = self.link['children'] if self.link else self._ensure_block()['children']
        target.append(node)

    def result(self):
        self._close_block()
        for block in self.root['children']:
            kids = block.get('children', [])
            if kids and kids[0].get('type') == 'text':
                kids[0]['value'] = kids[0]['value'].lstrip()
            if kids and kids[-1].get('type') == 'text':
                kids[-1]['value'] = kids[-1]['value'].rstrip()

        def has_text(node):
            if node.get('type') == 'text':
                return bool(node['value'].strip())
            return any(has_text(child) for child in node.get('children', []))

        # WordPress leaves &nbsp; paragraphs between blocks; drop anything without visible text
        self.root['children'] = [block for block in self.root['children'] if has_text(block)]
        return self.root


def rich_text(text):
    text = autop(text)
    if not text:
        return None
    parser = RichText()
    parser.feed(text)
    return json.dumps(parser.result(), ensure_ascii=False)


def plain(text):
    text = re.sub(r'<br\s*/?>', '\n', text or '')
    text = re.sub(r'</p>\s*<p[^>]*>', '\n\n', text)
    return html.unescape(re.sub(r'<[^>]+>', '', text)).strip()


def yoast(value, title):
    if not value:
        return ''
    value = value.replace('%%title%%', title).replace('%%sitename%%', 'Cartmade').replace('%%sep%%', '-').replace('%%page%%', '')
    return re.sub(r'%%[^%]+%%', '', value).strip()


# Shopify keeps every WordPress slug: pages become /pages/<slug>, posts /blogs/blog/<slug>,
# projects /pages/portfolio/<slug> (the project metaobject's web page URL handle).
BLOG_HANDLE = 'blog'
FRONT_PAGE_SLUG = 'home'

# WordPress page template file -> Shopify page template suffix ('' = default page.json)
PAGE_TEMPLATES = {
    'portfolio-collection.php': 'portfolio', 'contact-us.php': 'contact', 'about-us.php': 'about',
    'privacy-policy.php': 'legal', 'wise24-policy.php': 'legal', 'thank-you.php': 'thank-you',
    'seo.php': 'service-landing', 'accessibility.php': 'service-landing', 'automotive.php': 'service-landing',
    'online-store-design-development.php': 'service-landing', 'Shopify-Mobile-APP-Development.php': 'service-landing',
    'shopify-APP.php': 'service-landing', 'migration-service.php': 'service-landing', 'consulting.php': 'service-landing',
    'cro-audit-landing.php': 'service-landing',
}

# Where a WordPress FAQ (shown on a service page by FAQ category) should send visitors on Shopify
FAQ_CATEGORY_PAGES = {
    'global': '/', 'migration': '/pages/shopify-migration-agency', 'seo': '/pages/ecommerce-seo',
    'cro': '/pages/cro-audit', 'consulting': '/pages/consulting', 'onlinestore': '/pages/shopify-store-development',
    'mobileapp': '/pages/shopify-mobile-app-development', 'shopifyapp': '/pages/shopify-app-development',
    'shopifyappnew': '/pages/shopify-app-development', 'autoparts': '/pages/autoparts-solution',
}


def captions(text):
    """Turns WordPress [caption]<img> text[/caption] shortcodes into <figure> markup."""
    def figure(match):
        inner = re.match(r'\s*((?:<a[^>]*>)?\s*<img[^>]*>\s*(?:</a>)?)(.*)', match.group(1), re.S)
        if not inner:
            return match.group(1)
        caption = inner.group(2).strip()
        return f'<figure>{inner.group(1).strip()}' + (f'<figcaption>{caption}</figcaption>' if caption else '') + '</figure>'
    return re.sub(r'\[caption[^\]]*\](.*?)\[/caption\]', figure, text, flags=re.S)


def tag_handle(name):
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', name.lower())).strip('-')


def export_pages_posts_redirects(data):
    data['pages'], data['posts'], data['redirects'] = [], [], []
    redirects = {}

    def redirect(path, target):
        path = '/' + path.strip('/')
        if path != target and path not in redirects:
            redirects[path] = target

    # Pages
    items = posts('page')
    m = meta([p['id'] for p in items])
    for p in items:
        mm = m.get(p['id'], {})
        if p['slug'] == FRONT_PAGE_SLUG:
            redirect(p['slug'], '/')
            continue
        if p['slug'] == BLOG_HANDLE:
            redirect(p['slug'], f'/blogs/{BLOG_HANDLE}')
            continue
        template = PAGE_TEMPLATES.get(mm.get('_wp_page_template', ''), '')
        data['pages'].append({
            'handle': p['slug'], 'title': p['title'], 'template': template,
            'body': clean_html(wpautop(p['content'])) if template == 'legal' else '',
            'seo_title': yoast(mm.get('_yoast_wpseo_title'), p['title']),
            'seo_description': yoast(mm.get('_yoast_wpseo_metadesc'), p['title']),
            'noindex': mm.get('_yoast_wpseo_meta-robots-noindex') == '1',
            'wp_template': mm.get('_wp_page_template', ''),
        })
        redirect(p['slug'], f"/pages/{p['slug']}")

    # Posts (permalink structure /blog/%postname%/)
    items = posts('post')
    ids = [p['id'] for p in items]
    m, cats, tags = meta(ids), terms(ids, 'category'), terms(ids, 'post_tag')
    authors = dict((int(a), html.unescape(n)) for a, n in query(
        f"SELECT p.ID, u.display_name FROM {P}posts p JOIN {P}users u ON u.ID=p.post_author WHERE p.ID IN ({','.join(map(str, ids)) or 0})"))
    excerpts = dict((int(a), unescape_cell(e)) for a, e in query(
        f"SELECT ID, post_excerpt FROM {P}posts WHERE ID IN ({','.join(map(str, ids)) or 0})"))
    blog_terms = {}
    for p in items:
        mm = m.get(p['id'], {})
        post_tags = cats.get(p['id'], []) + tags.get(p['id'], [])
        for t in post_tags:
            blog_terms[t['handle']] = t['name']
        data['posts'].append({
            'handle': p['slug'], 'title': p['title'], 'body': clean_html(wpautop(captions(p['content']))),
            'summary': clean_html(wpautop(excerpts.get(p['id'], ''))), 'published_at': p['date'].replace(' ', 'T') + 'Z',
            'author': authors.get(p['id'], 'Cartmade'), 'tags': list(dict.fromkeys(t['name'] for t in post_tags)),
            'image': attachment(mm.get('_thumbnail_id')),
            'seo_title': yoast(mm.get('_yoast_wpseo_title'), p['title']),
            'seo_description': yoast(mm.get('_yoast_wpseo_metadesc'), p['title']),
            # ACF fields shown in the post header -> article metafields custom.author_position / custom.author_link
            'author_position': mm.get('author_position', ''), 'author_link': mm.get('author_link', ''),
            'categories': [t['name'] for t in cats.get(p['id'], [])],
        })
        redirect(f"blog/{p['slug']}", f"/blogs/{BLOG_HANDLE}/{p['slug']}")
    # Category and tag archives (/blog/category/x/, /blog/tag/x/) -> Shopify tag filters
    for kind, taxonomy in (('category', 'category'), ('tag', 'post_tag')):
        for slug, name in query(
            f"SELECT t.slug, t.name FROM {P}terms t JOIN {P}term_taxonomy tt USING(term_id) "
            f"WHERE tt.taxonomy='{taxonomy}'"
        ):  # every term, including empty ones: Yoast indexed those too
            target = f'/blogs/{BLOG_HANDLE}/tagged/{tag_handle(html.unescape(name))}' if slug in blog_terms else f'/blogs/{BLOG_HANDLE}'
            redirect(f'blog/{kind}/{slug}', target)

    # Projects (/portfolio/<slug>/) and their taxonomy archives
    for project in data['projects']:
        redirect(f"portfolio/{project['handle']}", f"/pages/portfolio/{project['handle']}")
    redirect('portfolio', '/pages/portfolio-collection')
    # Every custom type except projects keeps WordPress's default rewrite with_front, so its URLs
    # start with the permalink front "blog/" (see the rewrite_rules option). The unprefixed paths
    # are kept as well, since they were in the first redirect import and cost nothing.
    front = 'blog/'
    for tax, target in (('project_category', '/pages/portfolio-collection'), ('project_industry', '/pages/portfolio-collection'),
                        ('testimonial_category', '/pages/cartmade-shopify-partners-reviews')):
        for (slug,) in query(f"SELECT t.slug FROM {P}terms t JOIN {P}term_taxonomy tt USING(term_id) WHERE tt.taxonomy='{tax}'"):
            for prefix in ('', front):
                redirect(f"{prefix}{tax.replace('_', '-')}/{slug}", target)

    # FAQ singles and archives -> the page that shows that FAQ category. The faq post type and the
    # faq taxonomy share a query var, so WordPress links FAQ singles as /blog/faq-category/<slug>/.
    for faq in data['faqs']:
        target = FAQ_CATEGORY_PAGES.get((faq['category'] or ['global'])[0], '/')
        for path in ('faq/', front + 'faq/', front + 'faq-category/'):
            redirect(path + faq['handle'], target)
    for slug, target in FAQ_CATEGORY_PAGES.items():
        for prefix in ('', front):
            redirect(f'{prefix}faq-category/{slug}', target)
    redirect('faq', '/')
    redirect(front + 'faq', '/')

    # Other custom post types that WordPress published as single pages
    for post_type, target in (('service', '/pages/our-services'), ('team', '/pages/about'),
                              ('testimonials', '/pages/cartmade-shopify-partners-reviews'), ('our-expertise', '/')):
        for item in posts(post_type):
            for prefix in ('', front):
                redirect(f"{prefix}{post_type}/{item['slug']}", target)

    # Blog paging (/blog/page/N/, WordPress shows posts_per_page posts) -> the Shopify page holding
    # the same posts as near as possible (cm-main-blog paginates by 9), feeds, date archives, sitemaps
    per_page = int(query(f"SELECT option_value FROM {P}options WHERE option_name='posts_per_page'")[0][0])
    shopify_pages = max(1, -(-len(data['posts']) // 9))
    for n in range(2, -(-len(data['posts']) // per_page) + 1):
        redirect(f'{front}page/{n}', f'/blogs/{BLOG_HANDLE}?page={min(n, shopify_pages)}')
    for feed in ('feed', 'rss', 'feed/atom', 'comments/feed', front + 'feed', front + 'faq/feed'):
        redirect(feed, f'/blogs/{BLOG_HANDLE}.atom')
    for (period,) in query(
        f"SELECT DISTINCT DATE_FORMAT(post_date, '%Y') FROM {P}posts WHERE post_type='post' AND post_status='publish' UNION "
        f"SELECT DISTINCT DATE_FORMAT(post_date, '%Y/%m') FROM {P}posts WHERE post_type='post' AND post_status='publish'"
    ):
        redirect(front + period, f'/blogs/{BLOG_HANDLE}')
    for sitemap in ('wp-sitemap.xml', 'page-sitemap.xml', 'post-sitemap.xml', 'project-sitemap.xml', 'faq-sitemap.xml',
                    'category-sitemap.xml', 'post_tag-sitemap.xml', 'project_category-sitemap.xml',
                    'project_industry-sitemap.xml', 'faq-category-sitemap.xml', 'author-sitemap.xml'):
        redirect(sitemap, '/sitemap.xml')
    # Slugs WordPress still answers for (it redirects _wp_old_slug values to the current slug)
    prefixes = {'page': ('', '/pages/'), 'post': ('blog/', f'/blogs/{BLOG_HANDLE}/'), 'project': ('portfolio/', '/pages/portfolio/')}
    for old, post_type, slug in query(
        f"SELECT m.meta_value, p.post_type, p.post_name FROM {P}postmeta m JOIN {P}posts p ON p.ID=m.post_id "
        f"WHERE m.meta_key='_wp_old_slug' AND p.post_status='publish' AND p.post_type IN ('page','post','project')"
    ):
        source, target = prefixes[post_type]
        redirect(source + old, target + slug)
    # Short URLs that the blog posts link to
    redirect('seo', '/pages/ecommerce-seo')
    redirect('migration', '/pages/shopify-migration-agency')
    for (login,) in query(f"SELECT user_nicename FROM {P}users"):
        redirect(f'author/{login}', f'/blogs/{BLOG_HANDLE}')
        redirect(f'{front}author/{login}', f'/blogs/{BLOG_HANDLE}')
    redirect('sitemap_index.xml', '/sitemap.xml')

    data['blog_terms'] = [{'handle': h, 'name': n} for h, n in sorted(blog_terms.items())]
    data['redirects'] = [{'path': k, 'target': v} for k, v in redirects.items()]


def export():
    data = {'source': 'local WordPress database', 'faq_categories': [], 'faqs': [], 'testimonials': [],
            'project_categories': [], 'project_industries': [], 'projects': [], 'team_members': [],
            'services': [], 'menus': {}}

    # FAQs
    faqs = posts('faq')
    ids = [p['id'] for p in faqs]
    faq_terms, faq_meta = terms(ids, 'faq'), meta(ids)
    cats = {}
    for p in sorted(faqs, key=lambda p: (p['menu_order'], p['title'])):
        cs = faq_terms.get(p['id'], [])
        for c in cs:
            cats[c['handle']] = c['name']
        data['faqs'].append({
            'handle': p['slug'], 'question': p['title'], 'answer': rich_text(p['content']),
            'answer_html': autop(p['content']), 'category': [c['handle'] for c in cs],
            'open_default': faq_meta.get(p['id'], {}).get('_faq_open_default') == '1',
        })
    data['faq_categories'] = [{'handle': h, 'name': n} for h, n in sorted(cats.items())]

    # Testimonials
    items = posts('testimonials')
    ids = [p['id'] for p in items]
    m = meta(ids)
    for p in sorted(items, key=lambda p: p['date'], reverse=True):
        mm = m.get(p['id'], {})
        raw_date = mm.get('publish_date') or p['date'][:10].replace('-', '')
        rating = int(mm.get('_testimonial_rating') or 5)
        data['testimonials'].append({
            'handle': p['slug'], 'client': p['title'], 'quote': plain(p['content']),
            'author_name': mm.get('_testimonial_client_name', ''), 'author_role': mm.get('_testimonial_tagline', ''),
            'rating': rating if 1 <= rating <= 5 else 5,
            'date': f'{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}' if len(raw_date) == 8 else p['date'][:10],
            'photo': attachment(mm.get('_thumbnail_id')),
        })

    # Projects
    # The WP site sorts projects with the Post Types Order plugin: menu_order, then date
    items = sorted(posts('project'), key=lambda p: p['menu_order'])
    ids = [p['id'] for p in items]
    m, cat_terms, ind_terms = meta(ids), terms(ids, 'project_category'), terms(ids, 'project_industry')
    cats, inds = {}, {}
    for index, p in enumerate(items):
        mm = m.get(p['id'], {})
        acf = {k: v for k, v in mm.items() if not k.startswith('_') and k != 'cmplz_hide_cookiebanner'}
        pc, pi = cat_terms.get(p['id'], []), ind_terms.get(p['id'], [])
        for c in pc:
            cats[c['handle']] = c['name']
        for c in pi:
            inds[c['handle']] = c['name']
        primary_ind = mm.get('_yoast_wpseo_primary_project_industry')
        industry = pi[0]['handle'] if pi else None
        focus = []
        for i in range(int(acf.get('core_focus_list') or 0)):
            focus.append({'title': acf.get(f'core_focus_list_{i}_core_list_title', '').strip(),
                          'text': acf.get(f'core_focus_list_{i}_core_list_desc', '').strip()})
        body = []
        if acf.get('challenge_description'):
            body.append(f"<h2>{html.escape(acf.get('challenge_title') or 'Challenge')}</h2>\n{autop(acf['challenge_description'])}")
        if focus:
            body.append(f"<h2>{html.escape(acf.get('core_focus_title') or 'Core Focuses')}</h2>\n<ul>" + ''.join(
                f"<li><strong>{html.escape(f['title'])}</strong> {html.escape(f['text'])}</li>" for f in focus) + '</ul>')
        gallery = [attachment(acf.get(f'project_desc_images_{i}_project_desc_image')) for i in range(int(acf.get('project_desc_images') or 0))]
        images = {k: attachment(acf.get(k)) for k in ('main_project_banner_image', 'banner_image_left', 'banner_image_right', 'brand_image', 'mock_ups_image')}
        data['projects'].append({
            'handle': p['slug'], 'title': p['title'], 'client': p['title'],
            'summary': rich_text(acf.get('brand_description', '')),
            'hero_image': attachment(mm.get('_thumbnail_id')),
            'gallery': [g for g in gallery if g],
            'body': '\n'.join(body),
            'site_url': acf.get('go_to_website_link', ''),
            'category': [c['handle'] for c in pc],
            'industry': industry,
            'featured': index < 9,  # the WP home page lists the first 9 projects in that order
            'seo_title': yoast(mm.get('_yoast_wpseo_title'), p['title']),
            'seo_description': yoast(mm.get('_yoast_wpseo_metadesc'), p['title']),
            'wp': {'id': p['id'], 'date': p['date'], 'primary_industry_term_id': primary_ind, 'images': images,
                   'core_focus': focus, 'fields': acf},
        })
    data['project_categories'] = [{'handle': h, 'name': n} for h, n in sorted(cats.items())]
    data['project_industries'] = [{'handle': h, 'name': n} for h, n in sorted(inds.items())]

    # Team
    items = posts('team')
    ids = [p['id'] for p in items]
    m, levels = meta(ids), terms(ids, 'category')
    for p in sorted(items, key=lambda p: (p['menu_order'], p['date'])):
        mm = m.get(p['id'], {})
        lv = [t['handle'] for t in levels.get(p['id'], []) if t['handle'] in ('high-level', 'general-employee')]
        data['team_members'].append({'handle': p['slug'], 'name': p['title'], 'role': mm.get('member_designation', ''),
                                     'level': lv[0] if lv else 'general-employee', 'photo': attachment(mm.get('_thumbnail_id'))})

    # Services
    items = posts('service')
    ids = [p['id'] for p in items]
    m = meta(ids)
    for p in sorted(items, key=lambda p: (p['menu_order'], p['date'])):
        mm = m.get(p['id'], {})
        data['services'].append({'handle': p['slug'], 'title': p['title'], 'subtitle': mm.get('service_subtitle', ''),
                                 'summary': rich_text(p['content']), 'link': mm.get('button_link', ''),
                                 'image': attachment(mm.get('_thumbnail_id'))})

    # Menus
    rows = query(
        f"SELECT t.slug, p.ID, p.menu_order, p.post_title FROM {P}posts p "
        f"JOIN {P}term_relationships r ON r.object_id=p.ID JOIN {P}term_taxonomy tt USING(term_taxonomy_id) "
        f"JOIN {P}terms t USING(term_id) WHERE tt.taxonomy='nav_menu' AND p.post_type='nav_menu_item' AND p.post_status='publish' "
        f"ORDER BY t.slug, p.menu_order"
    )
    item_meta = meta([int(r[1]) for r in rows])
    titles = {}
    object_ids = [int(item_meta[int(r[1])].get('_menu_item_object_id', 0)) for r in rows]
    if object_ids:
        for oid, title, ptype, slug in query(f"SELECT ID, post_title, post_type, post_name FROM {P}posts WHERE ID IN ({','.join(map(str, object_ids))})"):
            titles[int(oid)] = html.unescape(title)
    for slug, pid, order, title in rows:
        mm = item_meta[int(pid)]
        oid = int(mm.get('_menu_item_object_id', 0))
        url = mm.get('_menu_item_url', '')
        if mm.get('_menu_item_type') == 'post_type':
            url = query(f"SELECT guid FROM {P}posts WHERE ID={oid}")[0][0] if oid else ''
            permalink = query(f"SELECT post_name, post_type FROM {P}posts WHERE ID={oid}")
            if permalink:
                url = f'/{permalink[0][0]}/'
        data['menus'].setdefault(slug, []).append({
            'id': int(pid), 'parent': int(mm.get('_menu_item_menu_item_parent') or 0), 'order': int(order),
            'title': html.unescape(title) or titles.get(oid, ''), 'url': url, 'type': mm.get('_menu_item_type'),
        })

    export_pages_posts_redirects(data)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding='utf-8')
    missing = sorted({a['file'] for a in _attachments.values() if a and not a['exists']})
    print(f"{OUT}: {len(data['faqs'])} FAQs, {len(data['testimonials'])} testimonials, {len(data['projects'])} projects, "
          f"{len(data['team_members'])} team, {len(data['services'])} services, {len(data['pages'])} pages, "
          f"{len(data['posts'])} posts, {len(data['redirects'])} redirects, menus {list(data['menus'])}")
    if missing:
        print('missing local files:', missing)


if __name__ == '__main__':
    export()
