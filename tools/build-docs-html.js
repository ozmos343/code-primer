/**
 * build the unlisted docs html page for the code primer pilot.
 *
 * source of truth stays the markdown in ~/workspace/code-primer;
 * this renders system map + gigglebitch chapter into one static
 * page under docs-site/assets/, which vercel serves directly
 * (assets/ is excluded from the router rewrite and the middleware
 * matcher), so the page is publicly accessible by direct url but
 * appears in no manifest, nav, index, or sitemap. noindex too.
 *
 * rerun after editing either markdown file, then deploy docs
 * through the driver (preview, then prod).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const HOME = '/home/hatch';
const { renderMarkdown } = require(path.join(HOME, 'workspace/docs-site/api/_lib.js'));

const parts = [
  { id: 'system-map', label: '01 · system map', file: 'workspace/code-primer/01-system-map.md' },
  { id: 'gigglebitch', label: 'gigglebitch chapter', file: 'workspace/code-primer/chapters/gigglebitch.md' },
];

/** prefix heading ids + fragment links so the two docs can't collide. */
const namespace = (html, prefix) => html
  .replace(/ id="/g, ` id="${prefix}-`)
  .replace(/ href="#/g, ` href="#${prefix}-`);

const sections = parts.map((p) => {
  const md = fs.readFileSync(path.join(HOME, p.file), 'utf8');
  return `<section id="${p.id}" class="prose">\n${namespace(renderMarkdown(md), p.id)}\n</section>`;
}).join('\n<hr class="part-break">\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>code primer — pilot</title>
<meta name="description" content="unlisted pilot: system map + gigglebitch chapter of the code primer.">
<link rel="stylesheet" href="/assets/site.css">
<style>
  .primer-nav{position:sticky;top:0;z-index:10;display:flex;gap:1rem;flex-wrap:wrap;
    padding:.7rem 1rem;background:var(--topbar-bg,rgba(7,8,10,.92));
    border-bottom:1px solid var(--line);font-family:var(--font);font-size:.92rem}
  .primer-nav .brand{margin-right:auto}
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
  <span class="brand">code primer — pilot</span>
  ${parts.map((p) => `<a href="#${p.id}">${p.label}</a>`).join('\n  ')}
</nav>
<main>
<p class="small">unlisted pilot, dec 13, 2026. not in the docs manifest or nav; direct link only, noindex. source markdown lives in the code-primer workspace; this page is a rendered copy for reading.</p>
${sections}
</main>
</body>
</html>
`;

const out = path.join(HOME, 'workspace/docs-site/assets/code-primer-pilot.html');
fs.writeFileSync(out, html);
console.log(`wrote ${out} (${html.length} bytes)`);
