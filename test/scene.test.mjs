// Offline tests for the hunk window, the scene and the quality presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signatureHunk } from '../dist/diff.js';
import { buildScene } from '../dist/scene.js';
import { analyze } from '../dist/analyze.js';
import { QUALITY, QUALITIES, frameCount } from '../dist/render.js';

const patchFile = (patch) => ({ filename: 'src/a.ts', status: 'modified', additions: 1, deletions: 1, changes: 2, patch });

test('changed and context lines are told apart on both sides', () => {
  const h = signatureHunk([patchFile('@@ -1,3 +1,3 @@\n keep()\n-old()\n+next()\n tail()')]);
  assert.deepEqual(h.before, ['keep()', 'old()', 'tail()']);
  assert.deepEqual(h.beforeChanged, [false, true, false]);
  assert.deepEqual(h.after, ['keep()', 'next()', 'tail()']);
  assert.deepEqual(h.afterChanged, [false, true, false]);
});

test('a hunk whose edit sits low opens two lines above it, not at the top', () => {
  const ctx = Array.from({ length: 30 }, (_, i) => ` ctx${i}`).join('\n');
  const h = signatureHunk([patchFile(`@@ -1,31 +1,31 @@\n${ctx}\n-old()\n+next()`)]);
  assert.equal(h.after[0], 'ctx28');
  assert.ok(h.afterChanged.includes(true));
  assert.ok(h.after.length <= 14);
});

const analysis = analyze({ owner: 'acme', repo: 'w', number: 1 }, 'u', {
  pr: { title: 'feat: add export', body: 'Closes #3', user: { login: 'a', avatar_url: null }, merged: true, state: 'closed' },
  files: [patchFile('@@ -1,1 +1,1 @@\n-old()\n+next()')],
  commitCount: 1,
});

test('the scene never animates number text: the final values are in the markup', () => {
  const html = buildScene(analysis, { width: 1920, height: 1080 });
  assert.doesNotMatch(html, /data-count/);
  assert.match(html, /data-a="word" data-d="\d+">\+1</);
});

test('every look keeps the grain that hides gradient banding', () => {
  for (const style of ['cinematic', 'editorial', 'terminal', 'poster']) {
    assert.match(buildScene(analysis, { width: 1920, height: 1080, style }), /<div class="grain"><\/div>/);
  }
});

test('quality levels rise in frame work from draft to max', () => {
  const work = QUALITIES.map((q) => frameCount(20000, QUALITY[q].fps, QUALITY[q]) * QUALITY[q].pixelScale ** 2);
  assert.deepEqual(work, [...work].sort((a, b) => a - b));
  assert.equal(frameCount(20000, 60, QUALITY.max), 3600);
});

import { resolveStyle } from '../dist/scene.js';
import { parseTheme, STYLES } from '../dist/theme.js';

test('style precedence: --style beats the theme, the theme beats the default', () => {
  assert.equal(resolveStyle('a/b'), 'cinematic');
  assert.equal(resolveStyle('a/b', undefined, 'poster'), 'poster');
  assert.equal(resolveStyle('a/b', 'terminal', 'poster'), 'terminal');
});

test('auto gives one repo the same look every time, and different repos different looks', () => {
  assert.equal(resolveStyle('Sindresorhus/Ky', 'auto'), resolveStyle('sindresorhus/ky', 'auto'));
  const looks = new Set(['a/one', 'b/two', 'c/three', 'd/four', 'e/five', 'f/six', 'g/seven', 'h/eight']
    .map((r) => resolveStyle(r, 'auto')));
  assert.ok(looks.size >= 3, `only ${[...looks]} across eight repos`);
});

test('every look builds and tags the page with its class', () => {
  for (const style of STYLES) {
    assert.match(buildScene(analysis, { width: 1920, height: 1080, style }), new RegExp(`<body class="s-${style}">`));
  }
});

test('a repo theme can pin a look, and a made-up look is refused', () => {
  assert.equal(parseTheme('{"style":"editorial"}', 't.json').style, 'editorial');
  assert.throws(() => parseTheme('{"style":"vaporwave"}', 't.json'), /theme\.style must be one of auto, cinematic/);
});
