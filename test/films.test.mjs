// Offline tests for the film styles: what each takes from the PR, and what it refuses to invent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../dist/analyze.js';
import { buildScene } from '../dist/scene.js';
import { DEFAULT_THEME, parseTheme } from '../dist/theme.js';
import { pickRewriteHunk } from '../dist/films/rewrite.js';
import { frontPageCopy } from '../dist/films/frontpage.js';
import { cityDistricts } from '../dist/films/city.js';
import { strands } from '../dist/films/fingerprint.js';
import { penTitle } from '../dist/films/pen.js';
import { captions } from '../dist/share.js';
import { palette } from '../dist/films/shell.js';

const FILMS = ['rewrite', 'city', 'fingerprint', 'frontpage', 'onetake', 'pen', 'depth'];
const file = (filename, patch, additions = 1, deletions = 1) => ({ filename, status: 'modified', additions, deletions, changes: additions + deletions, patch });
const pr = (files, title = 'fix: handle empty bodies', body = 'Closes #3') =>
  analyze({ owner: 'acme', repo: 'w', number: 7 }, 'u', {
    pr: { title, body, user: { login: 'dev', avatar_url: null }, merged: true, state: 'closed' },
    files,
    commitCount: 2,
  });

test('rewrite follows the signature hunk, and prefers a balanced hunk when there is none', () => {
  const lopsided = file('a.ts', '@@ -1,10 +1,2 @@\n keep()\n-a()\n-b()\n-c()\n-d()\n-e()\n-f()\n-g()\n-h()\n-i()\n+j()', 1, 9);
  const balanced = file('b.ts', '@@ -1,4 +1,4 @@\n keep()\n-if (x) {\n-  go(x);\n-}\n+const y = x ?? z;\n+go(y);\n+done();', 3, 3);
  const a = pr([lopsided, balanced]);
  assert.equal(pickRewriteHunk(a).file, a.signatureHunk.file);
  const other = a.signatureHunk.file === 'a.ts' ? 'b.ts' : 'a.ts';
  const steered = analyze({ owner: 'acme', repo: 'w', number: 7 }, 'u', {
    pr: { title: 'fix: handle empty bodies', body: 'Closes #3', user: { login: 'dev', avatar_url: null }, merged: true, state: 'closed' },
    files: [lopsided, balanced],
    commitCount: 2,
  }, { hunk: other });
  assert.equal(pickRewriteHunk(steered).file, other);
  const pick = pickRewriteHunk({ ...a, signatureHunk: null });
  assert.equal(pick.file, 'b.ts');
  assert.deepEqual(pick.before.map((l) => l.kind), ['ctx', 'del', 'del', 'del']);
  assert.deepEqual(pick.after.map((l) => l.kind), ['ctx', 'add', 'add', 'add']);
});

test('rewrite folds a long line at a comma instead of running off the stage', () => {
  const long = `call(${Array.from({ length: 12 }, (_, i) => `argumentNumber${i}`).join(', ')});`;
  const pick = pickRewriteHunk(pr([file('a.ts', `@@ -1,1 +1,1 @@\n-${long}\n+short();`)]));
  assert.ok(pick.before.length > 1);
  assert.ok(pick.before.every((l) => l.text.length <= 62), pick.before.map((l) => l.text.length).join(','));
});

test('a title cannot close the script block it is embedded in', () => {
  const a = pr([file('a.ts', '@@ -1,1 +1,1 @@\n-a()\n+b()')], 'fix: </script><img src=x onerror=alert(1)>');
  for (const style of FILMS) {
    const html = buildScene(a, { width: 1920, height: 1080, style });
    assert.equal(html.match(/<\/script>/g).length, 1, style);
    assert.doesNotMatch(html, /<img src=x/, style);
  }
});

test('every film builds without any patch text, from the counts alone', () => {
  const a = pr([file('big.bin', undefined, 30, 4)]);
  for (const style of FILMS) assert.match(buildScene(a, { width: 1280, height: 720, style }), /window\.__seek = seek/, style);
  assert.equal(pickRewriteHunk(a), null);
  const [d] = cityDistricts(a);
  assert.equal(d.lines.filter((l) => l.k === 'add').length, 30);
  assert.equal(d.lines.filter((l) => l.k === 'del').length, 4);
  assert.equal(strands(a).length, 34);
});

test('fingerprint caps strands so a huge PR still draws inside a frame', () => {
  const body = Array.from({ length: 900 }, (_, i) => `+line${i}()`).join('\n');
  assert.equal(strands(pr([file('a.ts', `@@ -0,0 +1,900 @@\n${body}`, 900, 0)])).length, 420);
});

test('the front page prints facts and added prose, never code or filler', () => {
  const copy = frontPageCopy(pr([
    file('readme.md', '@@ -1,1 +1,2 @@\n-old words here\n+When an empty response body stream completes, the callback receives an empty chunk.', 1, 1),
    file('src/x.ts', '@@ -1,1 +1,2 @@\n+const totalBytes = Math.max(totalBytes, transferredBytes);\n+// The total size may be zero for an empty transfer of any kind.', 2, 0),
  ]));
  assert.equal(copy[0], 'dev opened pull request #7 against acme/w.');
  assert.ok(copy.includes('When an empty response body stream completes, the callback receives an empty chunk.'));
  assert.ok(copy.includes('The total size may be zero for an empty transfer of any kind.'));
  assert.ok(!copy.some((s) => s.includes('Math.max')));
  assert.ok(!copy.some((s) => /lorem/i.test(s)));
});

test('films keep their own neon on the default theme and follow a brand theme that sets colours', () => {
  assert.equal(palette(DEFAULT_THEME, 'fix').accent, '#ff2e88');
  assert.equal(palette(DEFAULT_THEME, 'fix').bg, '#050507');
  const brand = parseTheme('{"background":"#101820","accent":"#ffd166","added":"#7ae582"}', 't.json');
  const p = palette(brand, 'fix');
  assert.deepEqual([p.bg, p.accent, p.add], ['#101820', '#ffd166', '#7ae582']);
  assert.equal(p.del, '#ff5468'); // left at default, so the film's own removed colour stays
});

test('films fit a non-16:9 size inside the frame instead of cropping', () => {
  const html = buildScene(pr([file('a.ts', '@@ -1,1 +1,1 @@\n-a()\n+b()')]), { width: 1080, height: 1080, style: 'frontpage' });
  assert.match(html, /transform: scale\(0\.5625\)/);
});

test('pen brings the branch back into main only for a merged PR', () => {
  const files = [file('a.ts', '@@ -1,1 +1,1 @@\n-a()\n+b()')];
  const merged = buildScene(pr(files), { width: 1920, height: 1080, style: 'pen' });
  const open = buildScene(
    analyze({ owner: 'acme', repo: 'w', number: 7 }, 'u', {
      pr: { title: 'feat: draft', body: '', user: { login: 'dev', avatar_url: null }, merged: false, state: 'open' },
      files,
      commitCount: 1,
    }),
    { width: 1920, height: 1080, style: 'pen' },
  );
  assert.match(merged, /L 1340 540 C 1490 540 1490 760 1620 760/);
  assert.match(merged, />MERGED</);
  assert.doesNotMatch(open, /1490 760 1620 760/);
  assert.match(open, />OPEN</);
});

test('pen keeps a long title to three lines and marks the cut', () => {
  const lines = penTitle('add a very long feature title that keeps going well past anything that fits on three short lines of the frame');
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => l.length <= 26), lines.join('|'));
  assert.match(lines[2], /\u2026$/);
});

test('onetake erases the removed lines of a hunk that only deletes', () => {
  const a = pr([file('a.ts', '@@ -1,3 +1,1 @@\n keep()\n-gone()\n-alsoGone()', 0, 2)]);
  const html = buildScene(a, { width: 1920, height: 1080, style: 'onetake' });
  assert.match(html, /"erase":true/);
  assert.match(html, /data-full="gone\(\)">gone\(\)</);
});

test('captions follow the film on screen, not the five-beat cuts', () => {
  const a = pr([file('a.ts', '@@ -1,1 +1,1 @@\n-a()\n+b()')]);
  const look = captions(a, 'vtt', 20000, 'cinematic');
  const film = captions(a, 'vtt', 20000, 'fingerprint');
  assert.match(look, /^00:00:00\.000 --> 00:00:04\.175$/m);
  assert.match(film, /^00:00:12\.400 --> 00:00:13\.500\nBug fix: /m);
  assert.match(look, /The fix, in a\.ts/);
  assert.doesNotMatch(film, /The fix, in/);
  const noPatch = captions(pr([file('big.bin', undefined, 3, 1)]), 'srt', 20000, 'depth');
  assert.doesNotMatch(noPatch, /no inline diff/);
});

test('a tall frame gets a 1080x1920 stage that each film lays out for; wide and square keep 1920x1080', () => {
  const a = pr([file('a.ts', '@@ -1,1 +1,1 @@\n-a()\n+b()')]);
  for (const style of FILMS) {
    assert.match(buildScene(a, { width: 1080, height: 1920, style }), /"W":1080,"H":1920/, style);
    assert.match(buildScene(a, { width: 1080, height: 1350, style }), /"W":1080,"H":1920/, style);
    assert.match(buildScene(a, { width: 1080, height: 1080, style }), /"W":1920,"H":1080/, style);
  }
  assert.match(buildScene(a, { width: 1080, height: 1920, style: 'pen' }), /M 200 620 C 200 720 440 720 440 820/);
  assert.match(buildScene(a, { width: 1920, height: 1080, style: 'pen' }), /M 300 760 C 430 760 430 540 580 540/);
});
