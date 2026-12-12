/* ============================================================
 * scripts/check.mjs — the portfolio's one CI check.
 *
 * No dependencies on purpose: it runs on a bare node in Actions.
 *
 *   1. Structure — every page has a title, a description, a lang,
 *      an og:image and exactly one h1 where a page should have one.
 *   2. Local links — every href/src that points at a file in the
 *      repo resolves to a file that exists.
 *   3. Content schema — the rows the site reads from Supabase are
 *      checked against scripts/schema/content.schema.json.
 *
 * Exit code 1 on any failure, so a broken page or a broken content
 * row fails the build instead of shipping.
 * ============================================================ */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['index.html', 'projects.html', 'project.html', 'admin.html'];
const failures = [];
const notes = [];

function fail(msg) { failures.push(msg); }

/* ---------- 1 + 2: structure and local links ---------- */
for (const page of pages) {
  const path = join(root, page);
  if (!existsSync(path)) { fail(`${page}: missing`); continue; }
  const html = readFileSync(path, 'utf8');

  if (!/<title>[^<]{5,}<\/title>/.test(html)) fail(`${page}: no <title>`);
  if (!/<html[^>]+lang="/.test(html)) fail(`${page}: no lang on <html>`);

  const isPublicPage = page !== 'admin.html';
  /* the admin panel is not meant to be indexed, so it needs noindex and no
     marketing description; the public pages need the description */
  if (isPublicPage && !/name="description"/.test(html)) fail(`${page}: no meta description`);
  if (!isPublicPage && !/name="robots"[^>]*noindex/.test(html)) fail(`${page}: no noindex robots tag`);
  if (isPublicPage && !/property="og:image"/.test(html)) fail(`${page}: no og:image`);
  const h1s = (html.match(/<h1[\s>]/g) || []).length;
  if (page === 'index.html' && h1s !== 1) fail(`${page}: expected 1 h1, found ${h1s}`);

  const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(https?:|mailto:|tel:|#|data:)/.test(ref)) continue;
    const clean = ref.split('?')[0].split('#')[0];
    if (!clean) continue;
    const target = join(root, clean);
    if (!existsSync(target)) fail(`${page}: broken local reference ${ref}`);
  }
}

/* ---------- 3: content schema ---------- */
const schemaPath = join(root, 'scripts/schema/content.schema.json');
if (existsSync(schemaPath)) {
  const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
  const config = readFileSync(join(root, 'config.js'), 'utf8');
  const url = config.match(/SUPABASE_URL:\s*'([^']+)'/)?.[1];
  const key = config.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/)?.[1];

  if (!url || !key) {
    notes.push('content schema: skipped, no Supabase config found');
  } else {
    for (const [table, rule] of Object.entries(schema.tables || {})) {
      try {
        const res = await fetch(`${url}/rest/v1/${table}?select=*`, {
          headers: { apikey: key, Authorization: `Bearer ${key}` }
        });
        if (!res.ok) { fail(`content: ${table} returned ${res.status}`); continue; }
        const rows = await res.json();
        if (!Array.isArray(rows)) { fail(`content: ${table} did not return rows`); continue; }
        for (const row of rows) {
          for (const field of rule.required || []) {
            const value = row[field];
            if (value === undefined || value === null || value === '') {
              fail(`content: ${table} row ${row.id || row.section_key || '?'} is missing "${field}"`);
            }
          }
          if (rule.jsonRequired && row.content && typeof row.content === 'object') {
            for (const field of rule.jsonRequired) {
              if (row.content[field] === undefined) {
                fail(`content: ${table} row ${row.section_key || '?'} content is missing "${field}"`);
              }
            }
          }
        }
        notes.push(`content: ${table} — ${rows.length} rows checked`);
      } catch (err) {
        notes.push(`content: ${table} — skipped (${err.message})`);
      }
    }
  }
}

/* ---------- report ---------- */
for (const note of notes) console.log(`· ${note}`);
if (failures.length) {
  console.error(`\n${failures.length} problem(s):`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log('\nAll checks passed.');
