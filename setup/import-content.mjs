#!/usr/bin/env node
/**
 * Imports the WordPress export (setup/wp-export/content.json, made by setup/export-wp.py)
 * into the Shopify metaobjects created by setup/content-model.mjs, creates the pages and
 * blog posts, adds 301 redirects from every WordPress URL, and rebuilds the menus.
 *
 * SEO: every WordPress slug is kept as the Shopify handle (pages /pages/<slug>, posts
 * /blogs/blog/<slug>, projects /pages/portfolio/<slug>), Yoast titles and descriptions are
 * copied into the SEO fields, and content.redirects (built by export-wp.py) maps each old URL.
 *
 * - Images are uploaded once from the local WordPress uploads folder (staged uploads)
 *   and remembered in setup/wp-export/files.json, so re-runs do not upload them again.
 *   Images inside post bodies are re-hosted on Shopify and internal links are rewritten.
 * - Entries are matched by handle, so re-runs update in place.
 *
 * Usage (Node 18+), after content-model.mjs:
 *   SHOPIFY_STORE=cartmadelimited.myshopify.com SHOPIFY_ADMIN_TOKEN=shpat_... node setup/import-content.mjs
 *     [--only=metaobjects,menus,pages,posts,redirects] [--skip-menus]
 *   WP_UPLOADS overrides the uploads folder (default C:/xampp/htdocs/cartmade/wp-content/uploads).
 *
 * Token scopes: write_metaobjects, write_files, write_online_store_navigation,
 * write_online_store_pages, write_content.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_VERSION = '2026-10';
const { SHOPIFY_STORE, SHOPIFY_ADMIN_TOKEN } = process.env;
if (!SHOPIFY_STORE || !SHOPIFY_ADMIN_TOKEN) {
  console.error('Set SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN first.');
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const exportDir = join(here, 'wp-export');
const content = JSON.parse(await readFile(join(exportDir, 'content.json'), 'utf8'));
const filesCachePath = join(exportDir, 'files.json');
const filesCache = existsSync(filesCachePath) ? JSON.parse(await readFile(filesCachePath, 'utf8')) : {};

async function gql(query, variables = {}) {
  const res = await fetch(`https://${SHOPIFY_STORE}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': SHOPIFY_ADMIN_TOKEN },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json, null, 2));
  return json.data;
}

function userErrors(result, label) {
  const errors = result?.userErrors || [];
  if (errors.length) throw new Error(`${label}: ${JSON.stringify(errors)}`);
}

/* ---------- files ---------- */

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

async function uploadFile(asset, alt = '') {
  if (!asset) return null;
  if (filesCache[asset.file]) return filesCache[asset.file];
  const bytes = await readFile(asset.local_path);
  const filename = basename(asset.local_path);
  const mimeType = MIME[extname(filename).toLowerCase()] || 'application/octet-stream';

  const staged = await gql(
    `mutation ($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    { input: [{ resource: 'IMAGE', filename, mimeType, httpMethod: 'POST', fileSize: String(bytes.length) }] }
  );
  userErrors(staged.stagedUploadsCreate, `stage ${filename}`);
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const { name, value } of target.parameters) form.append(name, value);
  form.append('file', new Blob([bytes], { type: mimeType }), filename);
  const upload = await fetch(target.url, { method: 'POST', body: form });
  if (!upload.ok) throw new Error(`upload ${filename}: HTTP ${upload.status}`);

  const created = await gql(
    `mutation ($files: [FileCreateInput!]!) {
      fileCreate(files: $files) { files { id } userErrors { field message } }
    }`,
    { files: [{ originalSource: target.resourceUrl, contentType: 'IMAGE', alt }] }
  );
  userErrors(created.fileCreate, `file ${filename}`);
  filesCache[asset.file] = created.fileCreate.files[0].id;
  await writeFile(filesCachePath, JSON.stringify(filesCache, null, 1));
  console.log(`  uploaded ${asset.file}`);
  return filesCache[asset.file];
}

/* ---------- metaobjects ---------- */

async function upsert(type, handle, fields) {
  const clean = Object.entries(fields)
    .filter(([, value]) => value !== null && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length))
    .map(([key, value]) => ({ key, value: typeof value === 'string' ? value : JSON.stringify(value) }));
  const data = await gql(
    `mutation ($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
      metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
        metaobject { id }
        userErrors { field message }
      }
    }`,
    { handle: { type, handle }, metaobject: { fields: clean, capabilities: { publishable: { status: 'ACTIVE' } } } }
  );
  userErrors(data.metaobjectUpsert, `${type}/${handle}`);
  return data.metaobjectUpsert.metaobject.id;
}

async function importTerms(type, terms) {
  const ids = {};
  for (const term of terms) ids[term.handle] = await upsert(type, term.handle, { name: term.name });
  console.log(`${type}: ${terms.length}`);
  return ids;
}

/* ---------- menus ---------- */

// Every WordPress page keeps its slug as the Shopify page handle (/pages/<slug>), so only the
// front page and the posts page need an explicit mapping.
const PATHS = {
  '/home/': '/',
  '/blog/': '/blogs/blog',
};

function shopifyPath(url) {
  if (!url || url === '#') return '#';
  if (/^https?:\/\//.test(url) && !url.includes('cartmade.com')) return url;
  const path = url.replace(/^https?:\/\/(www\.)?cartmade\.com/, '');
  const [base, hash = ''] = path.split('#');
  const normalised = base.endsWith('/') ? base : `${base}/`;
  const mapped = PATHS[normalised] || `/pages/${normalised.replace(/^\/|\/$/g, '')}`;
  return hash ? `${mapped}#${hash}` : mapped;
}

function menuItems(items) {
  const byParent = {};
  for (const item of items) (byParent[item.parent] ||= []).push(item);
  const build = (parent) =>
    (byParent[parent] || [])
      .sort((a, b) => a.order - b.order)
      .map((item) => ({ title: item.title, type: 'HTTP', url: shopifyPath(item.url), items: build(item.id) }));
  return build(0);
}

async function saveMenu(handle, title, items) {
  const found = await gql(`query { menus(first: 50) { nodes { id handle } } }`);
  const existing = found.menus.nodes.find((menu) => menu.handle === handle);
  if (existing) {
    const data = await gql(
      `mutation ($id: ID!, $title: String!, $items: [MenuItemUpdateInput!]!) {
        menuUpdate(id: $id, title: $title, items: $items) { menu { id } userErrors { field message } }
      }`,
      { id: existing.id, title, items }
    );
    userErrors(data.menuUpdate, `menu ${handle}`);
  } else {
    const data = await gql(
      `mutation ($title: String!, $handle: String!, $items: [MenuItemCreateInput!]!) {
        menuCreate(title: $title, handle: $handle, items: $items) { menu { id } userErrors { field message } }
      }`,
      { title, handle, items }
    );
    userErrors(data.menuCreate, `menu ${handle}`);
  }
  console.log(`menu ${handle}: ${items.length} top-level items`);
}

/* ---------- pages, blog posts and redirects (every WordPress slug is kept) ---------- */

const WP_UPLOADS = process.env.WP_UPLOADS || 'C:/xampp/htdocs/cartmade/wp-content/uploads';
const UPLOADS_URL = /^https?:\/\/(?:www\.)?cartmade\.com\/wp-content\/uploads\//;
const redirectTargets = Object.fromEntries((content.redirects || []).map((r) => [r.path, r.target]));

function seoMetafields(item) {
  const fields = [];
  if (item.seo_title) fields.push({ namespace: 'global', key: 'title_tag', type: 'single_line_text_field', value: item.seo_title });
  if (item.seo_description) fields.push({ namespace: 'global', key: 'description_tag', type: 'multi_line_text_field', value: item.seo_description });
  if (item.noindex) fields.push({ namespace: 'seo', key: 'hidden', type: 'number_integer', value: '1' });
  return fields;
}

// Points links at the Shopify URL directly, so internal links do not go through a redirect
function shopifyHref(href) {
  const match = href.match(/^https?:\/\/(?:www\.)?cartmade\.com(\/[^#?]*)?([?#].*)?$/);
  if (!match || UPLOADS_URL.test(href)) return href;
  const path = '/' + (match[1] || '/').replace(/^\/+|\/+$/g, '');
  const target = path === '/' ? '/' : redirectTargets[path];
  return target ? target + (match[2] || '') : href;
}

async function imageUrl(fileId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const data = await gql(`query ($id: ID!) { node(id: $id) { ... on MediaImage { fileStatus image { url } } } }`, { id: fileId });
    if (data.node?.image?.url) return data.node.image.url;
    if (data.node?.fileStatus === 'FAILED') throw new Error(`file ${fileId} failed to process`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`file ${fileId} is still processing`);
}

// WordPress-hosted images stop working when the domain moves, so re-host them on Shopify
async function rehostImages(body, alt) {
  let out = body;
  for (const src of new Set([...body.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]))) {
    if (!UPLOADS_URL.test(src)) continue;
    const file = decodeURIComponent(src.replace(UPLOADS_URL, '').split('?')[0]);
    const local = join(WP_UPLOADS, file);
    if (!existsSync(local)) {
      console.warn(`  missing local image ${file}; left pointing at WordPress`);
      continue;
    }
    const url = await imageUrl(await uploadFile({ file, local_path: local }, alt));
    out = out.split(src).join(url);
  }
  // srcset lists WordPress resized copies that were not uploaded; Shopify serves one image
  return out.replace(/\s(srcset|sizes)="[^"]*"/g, '').replace(/href="([^"]+)"/g, (_, href) => `href="${shopifyHref(href)}"`);
}

async function importPages() {
  for (const page of content.pages || []) {
    const found = await gql(`query ($q: String!) { pages(first: 1, query: $q) { nodes { id handle } } }`, { q: `handle:${page.handle}` });
    const existing = found.pages.nodes.find((node) => node.handle === page.handle);
    const input = {
      title: page.title,
      handle: page.handle,
      // Each ported page has its own template (templates/page.<handle>.json, made by port-wp-pages.py)
      templateSuffix: existsSync(join(here, '..', 'templates', `page.${page.handle}.json`)) ? page.handle : page.template || null,
      metafields: seoMetafields(page),
      ...(page.body ? { body: await rehostImages(page.body, page.title) } : {}),
    };
    if (existing) {
      const data = await gql(
        `mutation ($id: ID!, $page: PageUpdateInput!) { pageUpdate(id: $id, page: $page) { page { id } userErrors { field message } } }`,
        { id: existing.id, page: input }
      );
      userErrors(data.pageUpdate, `page ${page.handle}`);
    } else {
      const data = await gql(
        `mutation ($page: PageCreateInput!) { pageCreate(page: $page) { page { id } userErrors { field message } } }`,
        { page: { ...input, isPublished: true } }
      );
      userErrors(data.pageCreate, `page ${page.handle}`);
    }
  }
  console.log(`pages: ${(content.pages || []).length}`);
}

async function blogId(handle) {
  const found = await gql(`query { blogs(first: 50) { nodes { id handle } } }`);
  const blog = found.blogs.nodes.find((node) => node.handle === handle);
  if (blog) return blog.id;
  const data = await gql(
    `mutation ($blog: BlogCreateInput!) { blogCreate(blog: $blog) { blog { id } userErrors { field message } } }`,
    { blog: { title: 'Blog', handle } }
  );
  userErrors(data.blogCreate, `blog ${handle}`);
  return data.blogCreate.blog.id;
}

async function importPosts() {
  const blog = await blogId('blog');
  for (const post of content.posts || []) {
    const found = await gql(`query ($q: String!) { articles(first: 5, query: $q) { nodes { id handle blog { id } } } }`, {
      q: `handle:${post.handle}`,
    });
    const existing = found.articles.nodes.find((node) => node.handle === post.handle && node.blog.id === blog);
    const imageId = await uploadFile(post.image, post.title);
    const input = {
      title: post.title,
      handle: post.handle,
      body: await rehostImages(post.body, post.title),
      summary: post.summary ? await rehostImages(post.summary, post.title) : null,
      author: { name: post.author },
      tags: post.tags,
      publishDate: post.published_at,
      isPublished: true,
      metafields: seoMetafields(post),
      ...(imageId ? { image: { url: await imageUrl(imageId), altText: post.title } } : {}),
    };
    if (existing) {
      const data = await gql(
        `mutation ($id: ID!, $article: ArticleUpdateInput!) { articleUpdate(id: $id, article: $article) { article { id } userErrors { field message } } }`,
        { id: existing.id, article: input }
      );
      userErrors(data.articleUpdate, `article ${post.handle}`);
    } else {
      const data = await gql(
        `mutation ($article: ArticleCreateInput!) { articleCreate(article: $article) { article { id } userErrors { field message } } }`,
        { article: { ...input, blogId: blog } }
      );
      userErrors(data.articleCreate, `article ${post.handle}`);
    }
    console.log(`  article ${post.handle}`);
  }
  console.log(`articles: ${(content.posts || []).length}`);
}

async function importRedirects() {
  let created = 0;
  for (const { path, target } of content.redirects || []) {
    const found = await gql(`query ($q: String!) { urlRedirects(first: 1, query: $q) { nodes { path } } }`, { q: `path:${path}` });
    if (found.urlRedirects.nodes.some((node) => node.path === path)) continue;
    const data = await gql(
      `mutation ($r: UrlRedirectInput!) { urlRedirectCreate(urlRedirect: $r) { urlRedirect { id } userErrors { field message } } }`,
      { r: { path, target } }
    );
    userErrors(data.urlRedirectCreate, `redirect ${path}`);
    created++;
  }
  console.log(`redirects: ${created} created, ${(content.redirects || []).length - created} already there`);
}

/* ---------- run ---------- */

// --only=metaobjects,menus,pages,posts,redirects runs just those steps (default: all)
const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
const steps = new Set(onlyArg ? onlyArg.slice(7).split(',') : ['metaobjects', 'menus', 'pages', 'posts', 'redirects']);
if (process.argv.includes('--skip-menus')) steps.delete('menus');

if (steps.has('pages')) await importPages();
if (steps.has('posts')) await importPosts();
if (steps.has('redirects')) await importRedirects();

if (steps.has('metaobjects')) {
const faqCategories = await importTerms('faq_category', content.faq_categories);
for (const faq of content.faqs) {
  await upsert('faq', faq.handle, {
    question: faq.question,
    answer: faq.answer,
    category: faq.category.map((handle) => faqCategories[handle]).filter(Boolean),
  });
}
console.log(`faq: ${content.faqs.length}`);

for (const t of content.testimonials) {
  await upsert('testimonial', t.handle, {
    client: t.client,
    quote: t.quote,
    author_name: t.author_name,
    author_role: t.author_role,
    rating: String(t.rating),
    date: t.date,
    photo: await uploadFile(t.photo, t.client),
  });
}
console.log(`testimonial: ${content.testimonials.length}`);

const projectCategories = await importTerms('project_category', content.project_categories);
const projectIndustries = await importTerms('project_industry', content.project_industries);
for (const p of content.projects) {
  const gallery = [];
  for (const image of p.gallery) gallery.push(await uploadFile(image, p.title));
  await upsert('project', p.handle, {
    title: p.title,
    client: p.client,
    summary: p.summary,
    hero_image: await uploadFile(p.hero_image, p.title),
    gallery: gallery.filter(Boolean),
    body: p.body,
    site_url: p.site_url,
    category: p.category.map((handle) => projectCategories[handle]).filter(Boolean),
    industry: p.industry ? projectIndustries[p.industry] : null,
    featured: String(p.featured),
    seo_title: p.seo_title,
    seo_description: p.seo_description,
  });
}
console.log(`project: ${content.projects.length}`);

for (const member of content.team_members) {
  await upsert('team_member', member.handle, {
    name: member.name,
    role: member.role,
    level: member.level,
    photo: await uploadFile(member.photo, member.name),
  });
}
console.log(`team_member: ${content.team_members.length}`);

for (const service of content.services) {
  await upsert('service', service.handle, {
    title: service.title,
    summary: service.summary,
    image: await uploadFile(service.image, service.title),
  });
}
console.log(`service: ${content.services.length}`);
}

if (steps.has('menus')) {
  const menus = content.menus;
  if (menus['primary-menu']) await saveMenu('main-menu', 'Main menu', menuItems(menus['primary-menu']));
  if (menus['footer-menu']) await saveMenu('footer', 'Footer menu', menuItems(menus['footer-menu']));
  if (menus.legal) await saveMenu('legal', 'Legal', menuItems(menus.legal));
}
console.log('Done.');
