// What a service is for, the breaks it had, and the guide: every step it names is there in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aboutOf, aboutProject, firstLine, short } from '../src/about.js';

const web = (f) => fs.readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8');
test('what a service is for: own words first, then known programs, then the project itself', () => {
  assert.deepEqual(aboutOf({ id: 'x', about: 'Records when the internet drops', project: '/nowhere' }), { zh: 'Records when the internet drops', en: 'Records when the internet drops' }); assert.match(aboutOf({ id: 'ollama' }).en, /language models/); assert.match(aboutOf({ id: 'a', name: 'ComfyUI' }).zh, /產圖/); assert.equal(aboutOf({ id: 'mystery' }), null); assert.equal(aboutOf({ id: 'mystery', project: path.join(os.tmpdir(), 'ld-not-there') }), null);
  assert.equal(firstLine('# App\n\n<p align="center"><img src="x.png"></p>\n[![ci](a)](b)\n| a | b |\n\n**Turns lectures into notes.** And more after that.\n'), 'Turns lectures into notes'); assert.equal(firstLine('# 標題\n\n```\nnpm install something here\n```\n把上課錄音變成逐字稿。還有別的。'), '把上課錄音變成逐字稿'); assert.equal(firstLine('# Only a title\n\n- a list item that is long\n'), ''); assert.equal(short('x'.repeat(200)).length, 90);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ld-about-')); try { fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ description: 'A small tool. It does things.' })); fs.writeFileSync(path.join(d, 'README.zh-TW.md'), '# 工具\n\n一個很小很好用的工具，什麼都能做。\n'); assert.deepEqual(aboutProject(d), { zh: '一個很小很好用的工具，什麼都能做', en: 'A small tool' }); fs.writeFileSync(path.join(d, 'package.json'), '{ broken'); assert.equal(aboutProject(d).en, 'A small tool', 'kept for a while'); assert.equal(aboutProject(d, Date.now() + 3600000).en, '一個很小很好用的工具，什麼都能做'); } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('the guide: every topic has its words in both languages, and points at something that exists', () => {
  const src = web('guide.js'); const words = web('i18n.js'); const list = [...src.matchAll(/\{ id: '(\w+)',.*?steps: (\d+)(?:, go: \['([^']*)', '([^']*)'\])?(?:, more: (\d+))?/g)]; assert.ok(list.length >= 9); const twice = (k) => assert.equal((words.match(new RegExp(`^  ${k}: `, 'gm')) || []).length, 2, k); const all = fs.readdirSync(new URL('../web/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'guide.js').map(web).join('\n');
  for (const [, id, steps, , sel, more] of list) { for (const k of [`gd_${id}`, `gd_${id}_w`, ...Array.from({ length: +steps }, (_, i) => `gd_${id}_${i + 1}`), ...Array.from({ length: +(more || 0) }, (_, i) => `gd_${id}_x${i + 1}`)]) twice(k); assert.ok(!new RegExp(`^  gd_${id}_${+steps + 1}: `, 'm').test(words), `${id}: a step that never shows`); if (sel?.startsWith('#')) assert.ok(all.includes(`id="${sel.slice(1)}"`) || web('index.html').includes(`id="${sel.slice(1)}"`), sel); }
  for (const [, id] of all.matchAll(/howBtn\('(\w+)'\)/g)) assert.ok(list.some((x) => x[1] === id), id); for (const [, k] of words.matchAll(/^  (gd_\w+|bq_\w+|sv_\w+|tw_\w+): /gm)) twice(k);
});
