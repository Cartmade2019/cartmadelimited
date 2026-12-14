#!/usr/bin/env node
/**
 * Creates the Cartmade content model on a Shopify store:
 * metaobject definitions (project, service, faq, team member, testimonial and their
 * category types) plus page and article metafield definitions.
 *
 * Safe to re-run: definitions that already exist are skipped, not changed.
 *
 * Usage (Node 18+):
 *   SHOPIFY_STORE=cartmade.myshopify.com SHOPIFY_ADMIN_TOKEN=shpat_... node setup/content-model.mjs
 *
 * The token comes from a custom app (Settings > Apps > Develop apps) with the scopes
 * write_metaobject_definitions, write_metaobjects and write_content.
 */

const API_VERSION = '2026-10';
const { SHOPIFY_STORE, SHOPIFY_ADMIN_TOKEN } = process.env;

if (!SHOPIFY_STORE || !SHOPIFY_ADMIN_TOKEN) {
  console.error('Set SHOPIFY_STORE and SHOPIFY_ADMIN_TOKEN first.');
  process.exit(1);
}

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

const f = (key, name, type, extra = {}) => ({ key, name, type, ...extra });
const ref = (key, name, targetType, list = false) => ({
  key,
  name,
  type: list ? 'list.metaobject_reference' : 'metaobject_reference',
  ref: targetType,
});
const choices = (values) => [{ name: 'choices', value: JSON.stringify(values) }];

const webPage = (urlHandle) => ({
  publishable: { enabled: true },
  renderable: { enabled: true, data: { metaTitleKey: 'seo_title', metaDescriptionKey: 'seo_description' } },
  onlineStore: { enabled: true, data: { urlHandle } },
});
const publishable = { publishable: { enabled: true } };
const seoFields = [
  f('seo_title', 'SEO title', 'single_line_text_field'),
  f('seo_description', 'SEO description', 'multi_line_text_field'),
];

// Order matters: a definition must exist before another one references it.
const DEFINITIONS = [
  {
    type: 'project_category',
    name: 'Project category',
    displayNameKey: 'name',
    capabilities: publishable,
    fields: [f('name', 'Name', 'single_line_text_field', { required: true })],
  },
  {
    type: 'project_industry',
    name: 'Project industry',
    displayNameKey: 'name',
    capabilities: publishable,
    fields: [f('name', 'Name', 'single_line_text_field', { required: true })],
  },
  {
    type: 'faq_category',
    name: 'FAQ category',
    displayNameKey: 'name',
    capabilities: publishable,
    fields: [f('name', 'Name', 'single_line_text_field', { required: true })],
  },
  {
    type: 'service',
    name: 'Service',
    displayNameKey: 'title',
    // No web pages: old /blog/service/* URLs redirect to the service landing pages instead.
    capabilities: publishable,
    fields: [
      f('title', 'Title', 'single_line_text_field', { required: true }),
      f('summary', 'Summary', 'rich_text_field'),
      f('image', 'Image', 'file_reference'),
      f('icon', 'Icon', 'file_reference'),
      f('landing_page', 'Landing page', 'page_reference'),
    ],
  },
  {
    type: 'project',
    name: 'Project',
    displayNameKey: 'title',
    capabilities: webPage('portfolio'),
    fields: [
      f('title', 'Title', 'single_line_text_field', { required: true }),
      f('client', 'Client', 'single_line_text_field'),
      f('summary', 'Summary', 'rich_text_field'),
      f('hero_image', 'Hero image', 'file_reference'),
      f('logo', 'Client logo', 'file_reference'),
      f('gallery', 'Gallery', 'list.file_reference'),
      f('body', 'Case study body (HTML)', 'multi_line_text_field', {
        description: 'Long-form case study copy. HTML with tables, embeds or inline images goes here.',
      }),
      f('results', 'Results', 'rich_text_field'),
      f('site_url', 'Live site URL', 'url'),
      ref('category', 'Category', 'project_category', true),
      ref('industry', 'Industry', 'project_industry'),
      f('featured', 'Featured on home page', 'boolean'),
      ...seoFields,
    ],
  },
  {
    type: 'faq',
    name: 'FAQ',
    displayNameKey: 'question',
    capabilities: publishable,
    fields: [
      f('question', 'Question', 'single_line_text_field', { required: true }),
      f('answer', 'Answer', 'rich_text_field', { required: true }),
      ref('category', 'Category', 'faq_category', true),
    ],
  },
  {
    type: 'team_member',
    name: 'Team member',
    displayNameKey: 'name',
    capabilities: publishable,
    fields: [
      f('name', 'Name', 'single_line_text_field', { required: true }),
      f('role', 'Role', 'single_line_text_field'),
      f('photo', 'Photo', 'file_reference'),
      f('level', 'Level', 'single_line_text_field', { validations: choices(['high-level', 'general-employee']) }),
      f('linkedin', 'LinkedIn URL', 'url'),
    ],
  },
  {
    type: 'testimonial',
    name: 'Testimonial',
    displayNameKey: 'client',
    capabilities: publishable,
    fields: [
      f('client', 'Client', 'single_line_text_field', { required: true }),
      f('quote', 'Quote', 'multi_line_text_field', { required: true }),
      f('author_name', 'Author name', 'single_line_text_field'),
      f('author_role', 'Author role', 'single_line_text_field'),
      f('logo', 'Client logo', 'file_reference'),
      f('photo', 'Client photo', 'file_reference'),
      f('date', 'Review date', 'date'),
      f('rating', 'Rating (1-5)', 'number_integer', {
        validations: [
          { name: 'min', value: '1' },
          { name: 'max', value: '5' },
        ],
      }),
      f('source_url', 'Source URL', 'url'),
    ],
  },
];

const METAFIELDS = [
  ['PAGE', 'noindex', 'Hide from search engines', 'boolean'],
  ['PAGE', 'hero_title', 'Hero title', 'single_line_text_field'],
  ['PAGE', 'hero_text', 'Hero text', 'multi_line_text_field'],
  ['PAGE', 'hero_image', 'Hero image', 'file_reference'],
  ['PAGE', 'intro', 'Intro', 'rich_text_field'],
  ['PAGE', 'cta_label', 'CTA label', 'single_line_text_field'],
  ['PAGE', 'cta_url', 'CTA URL', 'url'],
  ['ARTICLE', 'noindex', 'Hide from search engines', 'boolean'],
  ['ARTICLE', 'category', 'Category', 'single_line_text_field'],
];

const FIND_DEFINITION = `query($type: String!) { metaobjectDefinitionByType(type: $type) { id } }`;
const CREATE_DEFINITION = `mutation($definition: MetaobjectDefinitionCreateInput!) {
  metaobjectDefinitionCreate(definition: $definition) {
    metaobjectDefinition { id type }
    userErrors { field message code }
  }
}`;
const CREATE_METAFIELD = `mutation($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) {
    createdDefinition { id }
    userErrors { field message code }
  }
}`;

const ids = {};

for (const def of DEFINITIONS) {
  const existing = await gql(FIND_DEFINITION, { type: def.type });
  if (existing.metaobjectDefinitionByType) {
    ids[def.type] = existing.metaobjectDefinitionByType.id;
    console.log(`skip    ${def.type} (exists)`);
    continue;
  }

  const fieldDefinitions = def.fields.map(({ ref: target, ...field }) => {
    if (!target) return field;
    if (!ids[target]) throw new Error(`${def.type}.${field.key} references ${target}, which is not created yet`);
    return { ...field, validations: [{ name: 'metaobject_definition_id', value: ids[target] }] };
  });

  const data = await gql(CREATE_DEFINITION, {
    definition: {
      type: def.type,
      name: def.name,
      displayNameKey: def.displayNameKey,
      access: { storefront: 'PUBLIC_READ' },
      capabilities: def.capabilities,
      fieldDefinitions,
    },
  });
  const { metaobjectDefinition, userErrors } = data.metaobjectDefinitionCreate;
  if (userErrors.length) throw new Error(`${def.type}: ${JSON.stringify(userErrors)}`);
  ids[def.type] = metaobjectDefinition.id;
  console.log(`created ${def.type}`);
}

for (const [ownerType, key, name, type] of METAFIELDS) {
  const data = await gql(CREATE_METAFIELD, {
    definition: { ownerType, namespace: 'custom', key, name, type, access: { storefront: 'PUBLIC_READ' } },
  });
  const { userErrors } = data.metafieldDefinitionCreate;
  if (userErrors.some((e) => e.code === 'TAKEN')) {
    console.log(`skip    ${ownerType.toLowerCase()}.custom.${key} (exists)`);
  } else if (userErrors.length) {
    throw new Error(`${ownerType} custom.${key}: ${JSON.stringify(userErrors)}`);
  } else {
    console.log(`created ${ownerType.toLowerCase()}.custom.${key}`);
  }
}
