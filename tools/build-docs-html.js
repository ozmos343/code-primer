/**
 * build the unlisted docs html page for the code primer (full).
 *
 * source of truth stays the markdown in ~/workspace/code-primer;
 * this renders system map + all chapters + mechanism index into
 * one static page under docs-site/assets/ (served directly by
 * vercel, excluded from router/middleware), publicly accessible by
 * direct url but in no manifest, nav, index, or sitemap. noindex.
 * also writes the old pilot path so that link keeps working.
 *
 * rerun after editing markdown, then deploy docs through the
 * driver (preview, then prod).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HOME = '/home/hatch';
const PRIMER = path.join(HOME, 'workspace/code-primer');
const { renderMarkdown } = require(path.join(HOME, 'workspace/docs-site/api/_lib.js'));

const titleOf = (file) => {
  const first = fs.readFileSync(file, 'utf8').split('\n').find((l) => l.startsWith('# '));
  return first ? first.slice(2).trim() : path.basename(file, '.md');
};

const chapterFiles = fs.readdirSync(path.join(PRIMER, 'chapters'))
  .filter((f) => f.endsWith('.md')).sort();

const parts = [
  { id: 'system-map', label: '01 · system map', file: path.join(PRIMER, '01-system-map.md') },
  ...chapterFiles.map((f) => ({
    id: f.replace(/\.md$/, ''),
    label: titleOf(path.join(PRIMER, 'chapters', f)),
    file: path.join(PRIMER, 'chapters', f),
  })),
  { id: 'mechanism-index', label: '02 · mechanism index', file: path.join(PRIMER, '02-mechanism-index.md') },
];

/** prefix heading ids + fragment links so docs can't collide;
 *  chapter cross-links (chapters/x.md) become in-page anchors. */
const namespace = (html, prefix) => html
  .replace(/ id="/g, ` id="${prefix}-`)
  .replace(/ href="#/g, ` href="#${prefix}-`)
  .replace(/ href="(?:chapters\/)?([a-z0-9-]+)\.md"/g, ' href="#$1"');

const sections = parts.map((p) => {
  const md = fs.readFileSync(p.file, 'utf8');
  return `<section id="${p.id}" class="prose">\n${namespace(renderMarkdown(md), p.id)}\n</section>`;
}).join('\n<hr class="part-break">\n');

const navLinks = parts.map((p) => `<a href="#${p.id}">${p.label}</a>`).join('\n      ');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>code primer</title>
<meta name="description" content="unlisted: the code primer — system map, per-project chapters, mechanism index.">
<link rel="stylesheet" href="/assets/site.css">
<style>
  .primer-nav{position:sticky;top:0;z-index:10;padding:.7rem 1rem;
    background:var(--topbar-bg,rgba(7,8,10,.92));
    border-bottom:1px solid var(--line);font-family:var(--font);font-size:.92rem}
  .primer-nav summary{cursor:pointer}
  .primer-nav .links{display:flex;gap:.4rem 1rem;flex-wrap:wrap;margin-top:.6rem;max-height:50vh;overflow:auto}
  main{max-width:46rem}
  .prose{overflow-wrap:break-word}
  .tablewrap{overflow-x:auto;-webkit-overflow-scrolling:touch;margin:1rem 0}
  table{border-collapse:collapse;font-size:.86rem;min-width:100%}
  th,td{border:1px solid var(--line);padding:.4rem .55rem;text-align:left;vertical-align:top}
  th{color:var(--green);font-family:var(--font);font-weight:600}
  .part-break{border:none;border-top:3px solid var(--pink);margin:3.5rem 0}
  @media (max-width:640px){ body{font-size:16px} table{font-size:.8rem} }
</style>
</head>
<body>
<nav class="primer-nav">
  <details>
    <summary>code primer — ${parts.length} parts (system map · ${chapterFiles.length} chapters · mechanism index)</summary>
    <div class="links">
      ${navLinks}
    </div>
  </details>
</nav>
<main>
<p class="small">unlisted, dec 14, 2026. not in the docs manifest or nav; direct link only, noindex. source markdown lives in the code-primer repo; this page is a rendered copy for reading. chapters are stamped with the commit/date they were verified against.</p>
${sections}
</main>
</body>
</html>
`;

for (const name of ['code-primer.html', 'code-primer-pilot.html']) {
  const out = path.join(HOME, 'workspace/docs-site/assets', name);
  fs.writeFileSync(out, html);
  console.log(`wrote ${out} (${html.length} bytes, ${parts.length} parts)`);
}
