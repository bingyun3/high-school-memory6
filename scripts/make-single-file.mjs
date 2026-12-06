// Inline the built JS + CSS from dist/ into one self-contained HTML file
// that friends can open by double-clicking (no server, no internet needed).
// Run after `vite build`:  node scripts/make-single-file.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist';
const src = readFileSync(join(dist, 'index.html'), 'utf8');

const jsPath = /<script type="module" crossorigin src="\/?([^"]+)"><\/script>/.exec(src)?.[1];
const cssPath = /<link rel="stylesheet" crossorigin href="\/?([^"]+)">/.exec(src)?.[1];
if (!jsPath || !cssPath) throw new Error('could not find built JS/CSS in dist/index.html');

const js = readFileSync(join(dist, jsPath), 'utf8').replace(/<\/script/gi, '<\\/script');
const css = readFileSync(join(dist, cssPath), 'utf8');

// NOTE: always use replacer functions — minified JS is full of `$` patterns that
// String.replace would otherwise interpret.
let html = src
  .replace(/\s*<script type="module" crossorigin src="[^"]+"><\/script>/, () => '')
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">/, () => `<style>${css}</style>`)
  // run the game script at the end of <body> so #root already exists
  .replace('</body>', () => `<script type="module">${js}</script>\n</body>`);

if (/(src|href)="\/?assets\//.test(html)) throw new Error('external asset reference left in HTML');
if (!html.includes(js)) throw new Error('inlined JS does not match the built bundle');

mkdirSync('release', { recursive: true });
const out = join('release', 'HighSchoolMemory.html');
writeFileSync(out, html);
console.log(`wrote ${out} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB)`);
