/**
 * Build for nourhan-portfolio.
 *
 * Her workflow does not change: she keeps editing index.html, projects.html,
 * project.html, admin.html and the files in js/ and css/ exactly as before.
 * This script runs on push, reads those files, and writes a minified copy of
 * the site to dist/, which is what Vercel serves.
 *
 * What it does:
 *   - copies every static file to dist/ unchanged
 *   - for each page, joins the runs of local <script> tags that sit next to
 *     each other into one file per run, and minifies it
 *   - joins the page's local stylesheets into one minified file
 *   - rewrites the page's <script>/<link> tags to point at those files
 *
 * Safety rules:
 *   - script order is never changed: a run stops at any CDN script, at a
 *     defer/async change, and wherever something other than whitespace sits
 *     between two tags. CDN tags are left exactly where they are.
 *   - identifiers are NOT renamed (minifyIdentifiers: false), because the
 *     pages reference globals from inline code and across runs.
 *   - the HTML itself is copied as-is apart from the tag rewrite.
 */
import * as esbuild from 'esbuild';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const PAGES = ['index.html', 'projects.html', 'project.html', 'admin.html'];

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'api', '.github', 'scripts', 'supabase']);
const SKIP_FILES = new Set([
  'build.mjs', 'package.json', 'package-lock.json', 'vercel.json', 'serve.js',
  'README.md', 'config.example.js', '.gitignore',
]);

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 8);
const isLocal = (url) => !!url && !/^(https?:)?\/\//i.test(url) && !url.startsWith('data:');
const stripQuery = (url) => url.split('?')[0];

async function copyTree(from, to) {
  await fs.mkdir(to, { recursive: true });
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await copyTree(src, dst);
    } else {
      if (SKIP_FILES.has(entry.name)) continue;
      if (entry.name.endsWith('.html') && path.dirname(src) === ROOT) continue; // pages are written separately
      await fs.copyFile(src, dst);
    }
  }
}

const SCRIPT_RE = /<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>\s*<\/script>/gi;
const LINK_RE = /<link\b([^>]*?)>/gi;

function attrOf(attrs, name) {
  const m = new RegExp(`\\b${name}(?:="([^"]*)")?`, 'i').exec(attrs);
  return m ? (m[1] ?? '') : null;
}

/** minify a concatenation of classic scripts, keeping every identifier */
async function minifyJs(chunks) {
  const joined = chunks
    .map((c) => c.replace(/^\s*\/\/[#@]\s*sourceMappingURL=.*$/gm, ''))
    .join('\n;\n');
  const out = await esbuild.transform(joined, {
    loader: 'js',
    target: 'es2019',
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    legalComments: 'none',
  });
  return out.code;
}

async function minifyCss(chunks) {
  const joined = chunks.join('\n');
  const out = await esbuild.transform(joined, { loader: 'css', minify: true });
  return out.code;
}

/* ---- images --------------------------------------------------------------
 * The turntable frames are already WebP and already tiny (about 7 KB each,
 * 9 of them), so they are left exactly as they are. The real weight is the
 * hero portrait (108 KB JPEG at 1086x1448, drawn at ~326 CSS px) and the two
 * mascot PNGs (67 KB and 50 KB for a 58-92 px button). Those get resized and
 * recompressed here, at build time, so the repo keeps the original files she
 * can still edit and swap.
 *
 * The portrait stays JPEG on purpose: script.js rewrites that <img> src
 * (dashboard portrait, then .jpeg, then placeholder), and a <picture>
 * <source> would override the rewrite. The mascots are plain <img> with no
 * script behind them, so they get a real <picture> with a PNG fallback.
 */
const IMAGE_JOBS = [
  /* the portrait keeps its native 1086x1448 pixels: only the format changes,
     so nothing is resampled and nothing can shift. script.js's error chain
     still falls back to the untouched profile.jpeg if WebP cannot decode. */
  { src: 'assets/images/profile.jpg', out: 'assets/images/profile-opt.webp', format: 'webp', quality: 82 },
  { src: 'assets/images/ai-girl.png', out: 'assets/images/ai-girl-260.webp', width: 260, format: 'webp', quality: 90 },
  { src: 'assets/images/ai-girl2.png', out: 'assets/images/ai-girl2-280.webp', width: 280, format: 'webp', quality: 90 },
];

async function buildImages() {
  const rows = [];
  for (const job of IMAGE_JOBS) {
    const srcPath = path.join(ROOT, job.src);
    const outPath = path.join(DIST, job.out);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    let pipe = sharp(srcPath);
    if (job.width) pipe = pipe.resize({ width: job.width });
    pipe = job.format === 'webp' ? pipe.webp({ quality: job.quality }) : pipe.jpeg({ quality: job.quality, mozjpeg: true });
    const info = await pipe.toFile(outPath);
    rows.push({ out: job.out, before: (await fs.stat(srcPath)).size, after: info.size });
  }
  return rows;
}

function rewriteImages(html) {
  // hero portrait: point the <img> (and nothing else, og:image keeps the
  // full-size original) at the build-time resized copy
  html = html.replace(/src="assets\/images\/profile\.jpg"/g, 'src="assets/images/profile-opt.webp"');

  // mascots: <picture> with WebP first, the original PNG as the fallback
  html = html.replace(/<img\b([^>]*?)src="assets\/images\/ai-girl\.png"([^>]*)>/g,
    '<picture><source type="image/webp" srcset="assets/images/ai-girl-260.webp" /><img$1src="assets/images/ai-girl.png"$2></picture>');
  html = html.replace(/<img\b([^>]*?)src="assets\/images\/ai-girl2\.png"([^>]*)>/g,
    '<picture><source type="image/webp" srcset="assets/images/ai-girl2-280.webp" /><img$1src="assets/images/ai-girl2.png"$2></picture>');
  return html;
}

async function buildPage(page) {
  let html = rewriteImages(await fs.readFile(path.join(ROOT, page), 'utf8'));
  const base = page.replace(/\.html$/, '');
  const stats = { page, jsBefore: 0, jsAfter: 0, cssBefore: 0, cssAfter: 0, requestsBefore: 0, requestsAfter: 0 };

  // ---- scripts -------------------------------------------------------------
  const tags = [];
  for (const m of html.matchAll(SCRIPT_RE)) {
    tags.push({ start: m.index, end: m.index + m[0].length, attrs: (m[1] || '') + (m[3] || ''), src: m[2] });
  }

  // group adjacent local scripts that share the same loading attributes
  const groups = [];
  let cursor = 0;
  for (const tag of tags) {
    const signature = ['defer', 'async', 'type', 'nomodule'].map((a) => `${a}=${attrOf(tag.attrs, a)}`).join(';');
    const gap = html.slice(cursor, tag.start);
    const prev = groups[groups.length - 1];
    const canJoin =
      isLocal(tag.src) &&
      prev &&
      prev.local === true &&
      prev.signature === signature &&
      prev.end === tag.start - gap.length &&
      /^(\s|<!--[\s\S]*?-->)*$/.test(gap);
    if (canJoin) {
      prev.tags.push(tag);
      prev.end = tag.end;
    } else {
      groups.push({ signature, tags: [tag], start: tag.start, end: tag.end, local: isLocal(tag.src) });
    }
    cursor = tag.end;
  }

  // build replacements, walking backwards so earlier offsets stay valid
  const replacements = [];
  for (const g of groups) {
    if (!g.local) continue;
    stats.requestsBefore += g.tags.length;
    const chunks = [];
    for (const t of g.tags) {
      const file = path.join(ROOT, stripQuery(t.src));
      // the portrait src lives in script.js too: keep the two in step inside dist
      chunks.push((await fs.readFile(file, 'utf8')).replace(/'assets\/images\/profile\.jpg'/g, "'assets/images/profile-opt.webp'"));
    }
    const code = await minifyJs(chunks);
    const rawLen = chunks.reduce((n, c) => n + c.length, 0);
    const name = `js/b-${base}-${hash(code)}.js`;
    await fs.mkdir(path.join(DIST, 'js'), { recursive: true });
    await fs.writeFile(path.join(DIST, name), code);
    stats.jsBefore += rawLen;
    stats.jsAfter += code.length;
    stats.requestsAfter += 1;
    const attrs = g.tags[0].attrs.replace(/\s*src="[^"]*"/i, '');
    const keep = ['defer', 'async', 'type', 'nomodule']
      .map((a) => (attrOf(attrs, a) !== null ? ` ${a}${attrOf(attrs, a) ? `="${attrOf(attrs, a)}"` : ''}` : ''))
      .join('');
    replacements.push({ start: g.start, end: g.end, html: `<script src="${name}"${keep}></script>` });
  }

  // ---- stylesheets ---------------------------------------------------------
  const links = [];
  for (const m of html.matchAll(LINK_RE)) {
    const attrs = m[1] || '';
    if (!/\brel="stylesheet"/i.test(attrs)) continue;
    const href = attrOf(attrs, 'href');
    if (!href) continue;
    links.push({ start: m.index, end: m.index + m[0].length, href, attrs });
  }
  const cssGroups = [];
  let lcursor = 0;
  for (const link of links) {
    const gap = html.slice(lcursor, link.start);
    const prev = cssGroups[cssGroups.length - 1];
    const canJoin =
      isLocal(link.href) &&
      prev &&
      prev.local === true &&
      /^(\s|<!--[\s\S]*?-->)*$/.test(gap) &&
      prev.end === link.start - gap.length;
    if (canJoin) {
      prev.links.push(link);
      prev.end = link.end;
    } else {
      cssGroups.push({ links: [link], start: link.start, end: link.end, local: isLocal(link.href) });
    }
    lcursor = link.end;
  }
  for (const g of cssGroups) {
    if (!g.local) continue;
    stats.requestsBefore += g.links.length;
    const chunks = [];
    for (const l of g.links) chunks.push(await fs.readFile(path.join(ROOT, stripQuery(l.href)), 'utf8'));
    const css = await minifyCss(chunks);
    const rawLen = chunks.reduce((n, c) => n + c.length, 0);
    // keep the bundle at the site root: styles.css resolves its url() paths from there
    const name = `b-${base}-${hash(css)}.css`;
    await fs.writeFile(path.join(DIST, name), css);
    stats.cssBefore += rawLen;
    stats.cssAfter += css.length;
    stats.requestsAfter += 1;
    replacements.push({ start: g.start, end: g.end, html: `<link rel="stylesheet" href="${name}" />` });
  }

  replacements.sort((a, b) => b.start - a.start);
  for (const r of replacements) html = html.slice(0, r.start) + r.html + html.slice(r.end);

  await fs.writeFile(path.join(DIST, page), html);
  return stats;
}

async function main() {
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });
  await copyTree(ROOT, DIST);

  const imgRows = await buildImages();

  const rows = [];
  for (const page of PAGES) {
    const exists = await fs.stat(path.join(ROOT, page)).then(() => true, () => false);
    if (!exists) continue;
    rows.push(await buildPage(page));
  }

  console.log('page              js raw -> min      css raw -> min    js+css requests');
  for (const r of rows) {
    console.log(
      `${r.page.padEnd(16)} ${String(r.jsBefore).padStart(7)} -> ${String(r.jsAfter).padStart(7)}` +
        `   ${String(r.cssBefore).padStart(7)} -> ${String(r.cssAfter).padStart(7)}` +
        `   ${r.requestsBefore} -> ${r.requestsAfter}`,
    );
  }
  console.log('images (resized + recompressed):');
  for (const r of imgRows) {
    console.log(`  ${r.out.padEnd(34)} ${(r.before / 1024).toFixed(1).padStart(7)} KB -> ${(r.after / 1024).toFixed(1).padStart(6)} KB`);
  }
  console.log('build ok -> dist/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
