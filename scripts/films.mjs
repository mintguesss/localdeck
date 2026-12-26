// Writes the small films of the guide as pictures for the README: node scripts/films.mjs
// They are the same drawings (web/movies.js) with fixed colours on a card of their own.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILM_IDS, film } from '../web/movies.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'films'); fs.mkdirSync(OUT, { recursive: true });
const V = { pop: '#2b2542', page: '#171228', accent: '#d6ccff', good: '#22b14c', warning: '#fbb315' };
const css = fs.readFileSync(new URL('../web/guide.css', import.meta.url), 'utf8').split('\n').filter((l) => /^\.mv-/.test(l)).join(' ')
  .replace(/color-mix\(in srgb, var\(--pop\), rgb\(var\(--ink\)\) 7%\)/g, '#3a3450').replace(/color-mix\(in srgb, var\(--pop\), rgb\(var\(--ink\)\) 13%\)/g, '#473f62').replace(/color-mix\(in srgb, var\(--page\), rgb\(var\(--shade\)\) 22%\)/g, '#120e20').replace(/var\(--ink\)/g, '255, 255, 255').replace(/var\(--(\w+)\)/g, (_, k) => V[k]).replace(/\.mv \./g, '.');
for (const id of FILM_IDS) { const inner = film(id).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, ''); fs.writeFileSync(path.join(OUT, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><style>${css}</style><defs><radialGradient id="bg" cx=".5" cy="0" r=".9"><stop stop-color="#3b3358"/><stop offset="1" stop-color="#1d1830"/></radialGradient></defs><rect width="320" height="180" rx="14" fill="url(#bg)"/>${inner}</svg>\n`); }
console.log(`${FILM_IDS.length} films in ${path.relative(process.cwd(), OUT)}`);
