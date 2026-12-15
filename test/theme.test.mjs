// Offline theme tests against the compiled build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTheme, DEFAULT_THEME, contrast } from '../dist/theme.js';
import { buildScene } from '../dist/scene.js';
import { analyze } from '../dist/analyze.js';

const ref = { owner: 'acme', repo: 'widgets', number: 7 };
const analysis = analyze(ref, 'https://github.com/acme/widgets/pull/7', {
  pr: { title: 'fix: stop the retry loop', body: 'Fixes #3', user: { login: 'alice', avatar_url: null }, merged: true, state: 'closed' },
  files: [{ filename: 'src/retry.ts', status: 'modified', additions: 4, deletions: 2, changes: 6,
    patch: '@@ -1,2 +1,4 @@\n-old()\n+next()\n+more()' }],
  commitCount: 1,
});

test('empty theme is the built-in default', () => {
  assert.deepEqual(parseTheme('{}', 't.json'), DEFAULT_THEME);
});

test('a brand theme reaches the scene: colours, font, wordmark, per-kind accent', () => {
  const theme = parseTheme(JSON.stringify({
    background: '#FFFFFF', surface: '#f4f4f5', border: '#d4d4d8', text: '#18181b', muted: '#52525b',
    added: '#15803d', removed: '#b91c1c', accent: { feature: '#15803d', fix: '#c2410c', refactor: '#7e22ce', docs: '#1d4ed8', release: '#a16207' }, font: 'IBM Plex Sans, Helvetica',
    wordmark: 'ACME',
  }), 't.json');
  const html = buildScene(analysis, { width: 1920, height: 1080, theme });
  assert.match(html, /--accent: #c2410c;/);
  assert.match(html, /--bg: #ffffff;/);
  assert.match(html, /font-family: "IBM Plex Sans", "Helvetica", -apple-system/);
  assert.match(html, /<div class="brand">ACME<\/div>/);
});

test('a partial accent map keeps the default for the other kinds', () => {
  const theme = parseTheme('{"accent":{"fix":"#ff7a00"}}', 't.json');
  assert.equal(theme.accent.fix, '#ff7a00');
  assert.equal(theme.accent.docs, DEFAULT_THEME.accent.docs);
});

test('one accent string applies to every kind', () => {
  const theme = parseTheme('{"accent":"#ff7a00"}', 't.json');
  assert.deepEqual(new Set(Object.values(theme.accent)), new Set(['#ff7a00']));
});

test('unreadable palettes are refused with the failing pair and ratio', () => {
  assert.throws(() => parseTheme('{"text":"#1a1a1a"}', 't.json'),
    /theme\.text #1a1a1a on background #0d1117 has contrast 1\.\d\d:1, needs at least 4\.5:1/);
  assert.throws(() => parseTheme('{"background":"#ffffff"}', 't.json'), /theme\.text #e6edf3/);
});

test('anything that is not a closed grammar is refused before it reaches CSS', () => {
  assert.throws(() => parseTheme('{"background":"red;} body{display:none"}', 't.json'), /theme\.background must be a hex colour/);
  assert.throws(() => parseTheme('{"font":"x\\"; } * { color: red"}', 't.json'), /theme\.font must be comma-separated/);
  assert.throws(() => parseTheme('{"backgroud":"#000"}', 't.json'), /unknown theme key\(s\) backgroud/);
  assert.throws(() => parseTheme('{"accent":{"bugfix":"#fff"}}', 't.json'), /accent\.bugfix is not a template kind/);
  assert.throws(() => parseTheme('[]', 't.json'), /must be a JSON object/);
  assert.throws(() => parseTheme(' '.repeat(9000) + '{}', 't.json'), /over 8192 bytes/);
});

test('wordmark is escaped into HTML', () => {
  const theme = parseTheme('{"wordmark":"<b>x</b>"}', 't.json');
  assert.match(buildScene(analysis, { width: 1920, height: 1080, theme }), /&lt;b&gt;x&lt;\/b&gt;/);
});

test('default palette passes its own contrast bar', () => {
  assert.ok(contrast(DEFAULT_THEME.text, DEFAULT_THEME.background) > 4.5);
});
