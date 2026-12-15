// Offline tests for steering the picks (--ignore, --focus, --hunk and the
// theme's ignore/focus), the share text and captions, and many PRs in one run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { matchGlob, matchesAny, parseHunkChoice, validateGlobs } from '../dist/steer.js';
import { rankHunks, signatureHunk } from '../dist/diff.js';
import { analyze } from '../dist/analyze.js';
import { parseTheme } from '../dist/theme.js';
import { captionFormat, captions, postText } from '../dist/share.js';
import { BEAT_CUTS, SCENE_DURATION_MS } from '../dist/scene.js';

const REF = { owner: 'acme', repo: 'web', number: 7 };
const FIXTURE = fileURLToPath(new URL('./fixtures/ky-881.json', import.meta.url));
const CLI = fileURLToPath(new URL('../dist/index.js', import.meta.url));
const fixture = () => JSON.parse(readFileSync(FIXTURE, 'utf8'));
const kyAnalysis = (opts) => {
  const f = fixture();
  return analyze(f.ref, f.url, f, opts);
};
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('globs: ** crosses folders, * stays in one, bare names match at any depth', () => {
  const yes = [
    ['src/**', 'src/a/b/c.ts'],
    ['src/*.ts', 'src/a.ts'],
    ['**/*.snap', 'test/__snapshots__/x.snap'],
    ['*.snap', 'deep/x.snap'],
    ['CHANGELOG.md', 'packages/core/CHANGELOG.md'],
    ['docs/', 'docs/guide/intro.md'],
    ['./lib/*', 'lib/x.js'],
    ['file?.ts', 'src/file1.ts'],
  ];
  const no = [
    ['src/*.ts', 'src/a/b.ts'],
    ['src/**', 'lib/src/a.ts'],
    ['docs/', 'docsite/a.md'],
    ['a.ts', 'a.tsx'],
    ['[x].ts', 'x.ts'], // brackets are literal, not a character class
  ];
  for (const [g, p] of yes) assert.ok(matchGlob(g, p), `${g} should match ${p}`);
  for (const [g, p] of no) assert.ok(!matchGlob(g, p), `${g} should not match ${p}`);
  assert.equal(matchesAny('a.ts', []), false);
  assert.ok(matchGlob('**', 'a/b/c'));
  assert.ok(matchGlob('src/**/*.ts', 'src/x.ts'));
  assert.ok(matchGlob('src/**/*.ts', 'src/a/b/x.ts'));
  assert.ok(!matchGlob('src/**/*.ts', 'src/a/b/x.tsx'));
  assert.equal(matchesAny('a.ts', undefined), false);
});

test('a hostile glob from a repo file stays fast', () => {
  const glob = '**/a*'.repeat(30) + 'b';
  const path = 'a/'.repeat(60) + 'a'.repeat(60);
  const start = Date.now();
  assert.equal(matchGlob(glob.slice(0, 200), path), false);
  assert.ok(Date.now() - start < 1000, `took ${Date.now() - start} ms`);
});

test('glob lists are validated: strings only, not empty, bounded', () => {
  assert.deepEqual(validateGlobs(' a/** ', 'x'), ['a/**']);
  assert.deepEqual(validateGlobs(undefined, 'x'), []);
  assert.throws(() => validateGlobs([1], 'theme.ignore'), /theme\.ignore\[0\]/);
  assert.throws(() => validateGlobs([''], 'x'), /non-empty/);
  assert.throws(() => validateGlobs('a\nb', 'x'), /non-empty/);
  assert.throws(() => validateGlobs(Array(21).fill('a'), 'x'), /at most 20/);
  assert.throws(() => validateGlobs('x'.repeat(201), 'x'), /at most 200/);
});

test('--hunk choices: path, or path:N', () => {
  assert.deepEqual(parseHunkChoice('src/a.ts'), { file: 'src/a.ts', index: null });
  assert.deepEqual(parseHunkChoice('src/a.ts:3'), { file: 'src/a.ts', index: 3 });
  assert.deepEqual(parseHunkChoice('C:x'), { file: 'C:x', index: null });
});

test('ignore takes a file out of the hunk, key files and highlights, not the diffstat', () => {
  const plain = kyAnalysis();
  assert.equal(plain.signatureHunk.file, 'source/utils/body.ts');
  const steered = kyAnalysis({ ignore: ['source/utils/**'] });
  assert.notEqual(steered.signatureHunk.file, 'source/utils/body.ts');
  assert.ok(!steered.topFiles.some((f) => f.filename === 'source/utils/body.ts'));
  assert.ok(!steered.highlights.some((h) => /withProgress/.test(h)), steered.highlights.join(' | '));
  assert.equal(steered.additions, plain.additions);
  assert.equal(steered.changedFiles, plain.changedFiles);
});

test('ignoring everything leaves no hunk rather than crashing', () => {
  const a = kyAnalysis({ ignore: ['**'] });
  assert.equal(a.signatureHunk, null);
  assert.deepEqual(a.topFiles, []);
});

test('focus counts a path double and says so', () => {
  const f = fixture();
  const ranked = rankHunks(f.files, f.pr.title, { focus: ['test/browser.ts'] });
  assert.equal(ranked[0].file, 'test/browser.ts');
  assert.ok(ranked[0].signals.includes('in a focus path'));
  const a = kyAnalysis({ focus: ['test/**'] });
  assert.match(a.topFiles[0].filename, /^test\//);
});

test('--hunk names the hunk outright, by unique path ending and 1-based index', () => {
  const f = fixture();
  const h = signatureHunk(f.files, f.pr.title, { hunk: 'stream.ts:2' });
  assert.equal(h.file, 'test/stream.ts');
  assert.match(h.header, /@@ -517,/);
  assert.ok(h.signals.includes('chosen with --hunk'));
  assert.equal(signatureHunk(f.files, f.pr.title, { hunk: 'source/utils/body.ts' }).file, 'source/utils/body.ts');
  assert.throws(() => signatureHunk(f.files, f.pr.title, { hunk: 'nope.ts' }), /matches no changed file/);
  assert.throws(() => signatureHunk(f.files, f.pr.title, { hunk: 'browser.ts:9' }), /has 4 hunks/);
  assert.throws(() => signatureHunk(f.files, f.pr.title, { hunk: 'browser.ts:0' }), /has 4 hunks/);
  const twin = (filename) => ({ filename, status: 'modified', additions: 1, deletions: 0, changes: 1, patch: '@@ -1,1 +1,2 @@\n a\n+b' });
  assert.throws(() => signatureHunk([twin('src/a/index.ts'), twin('src/b/index.ts')], '', { hunk: 'index.ts' }), /matches 2 files/);
});

test('a theme can carry ignore and focus lists', () => {
  const t = parseTheme('{"ignore":["**/*.snap"],"focus":"src/"}', 't.json');
  assert.deepEqual(t.ignore, ['**/*.snap']);
  assert.deepEqual(t.focus, ['src/']);
  assert.throws(() => parseTheme('{"ignore":[true]}', 't.json'), /ignore\[0\]/);
});

test('post text: kind, sentence, size, highlights, why and link, in plain text', () => {
  const a = kyAnalysis();
  const text = postText(a);
  const lines = text.split('\n');
  assert.equal(lines[0], `Bug fix in sindresorhus/ky #881: ${a.whatSentence}`);
  assert.match(text, /\+92 \/ -27 across 5 files\. Inside withProgress\(\) and 3 new tests\./);
  assert.match(text, /Closes #878/);
  assert.ok(text.trimEnd().endsWith('https://github.com/sindresorhus/ky/pull/881'));
  assert.ok(!/[*_#`]{2}|<\//.test(text), 'no markup');
  const noIssue = analyze(REF, 'https://github.com/acme/web/pull/7', {
    pr: { title: 'feat: add retry', body: '', user: { login: 'a' }, merged: true, state: 'closed' },
    files: [{ filename: 'src/retry.ts', status: 'added', additions: 3, deletions: 0, changes: 3, patch: '@@ -0,0 +1,3 @@\n+export function retry() {\n+  return 1;\n+}' }],
    commitCount: 1,
  });
  assert.ok(!/No linked issue/.test(postText(noIssue)));
});

test('captions: one cue per beat, on the beat cuts, in WebVTT or SRT', () => {
  const a = kyAnalysis();
  const vtt = captions(a, 'vtt', SCENE_DURATION_MS);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.equal(vtt.match(/ --> /g).length, 5);
  assert.match(vtt, /^00:00:04\.175 --> 00:00:08\.175$/m);
  assert.match(vtt, /^00:00:16\.675 --> 00:00:20\.000$/m);
  assert.match(vtt, /The fix, in source\/utils\/body\.ts/);
  const srt = captions(a, 'srt', SCENE_DURATION_MS);
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:04,175\n/);
  assert.match(srt, /\n5\n00:00:16,675 --> 00:00:20,000\n/);
  assert.equal(BEAT_CUTS.length, 5);
  assert.equal(captionFormat('a.SRT'), 'srt');
  assert.throws(() => captionFormat('a.txt'), /\.vtt or \.srt/);
});

test('captions keep a cue to its block: no blank lines or arrows from PR text', () => {
  const a = kyAnalysis();
  const nasty = { ...a, whatSentence: 'Line one\n\nline two --> three', author: 'unknown' };
  const vtt = captions(nasty, 'vtt');
  assert.equal(vtt.match(/-->/g).length, 5);
  assert.match(vtt, /Line one line two -> three/);
  assert.ok(!/@unknown/.test(vtt));
});

test('CLI: writes the post and captions, and refuses bad options clearly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shipreel-'));
  const post = join(dir, 'post.txt');
  const cap = join(dir, 'c.vtt');
  execFileSync(process.execPath, [CLI, '--raw', FIXTURE, '--no-render', '--post', post, '--captions', cap], { stdio: 'pipe' });
  assert.match(readFileSync(post, 'utf8'), /^Bug fix in sindresorhus\/ky #881/);
  assert.match(readFileSync(cap, 'utf8'), /^WEBVTT/);

  assert.equal(run(['--help']).status, 0);
  for (const [args, msg] of [
    [['--raw', FIXTURE, '--bogus'], /unknown option --bogus/],
    [['--raw'], /--raw needs a value/],
    [['--raw', FIXTURE, '--out', '--no-render'], /--out needs a value/],
    [['--raw', FIXTURE, '--fps', '0'], /--fps must be a whole number/],
    [['--raw', FIXTURE, '--size', 'big'], /--size must look like/],
    [['--raw', FIXTURE, '--captions', 'c.txt'], /\.vtt or \.srt/],
    [['--raw', FIXTURE, '--hunk', 'nope.ts', '--no-render'], /matches no changed file/],
  ]) {
    const r = run(args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, msg);
  }
});

test('CLI: --ignore and --focus steer the pick from the command line', () => {
  const r = run(['--raw', FIXTURE, '--no-render', '--ignore', 'source/**']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(JSON.parse(r.stdout).signatureHunk.file, /^test\//);
});

test('CLI: many PRs in one run, one set of files each, and one failure does not stop the rest', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'shipreel-')), 'reels');
  const r = run(['--raw', FIXTURE, '--raw', join(dir, 'missing.json'), '--no-render', '--out-dir', dir]);
  assert.equal(r.status, 1);
  const results = JSON.parse(r.stdout);
  assert.equal(results.length, 1);
  assert.match(r.stderr, /1 of 2 done/);
  assert.deepEqual(readdirSync(dir).sort(), ['sindresorhus-ky-881.json', 'sindresorhus-ky-881.txt', 'sindresorhus-ky-881.vtt']);
  assert.ok(!existsSync(join(dir, 'sindresorhus-ky-881.mp4')));

  const clash = run(['--raw', FIXTURE, '--raw', join(dir, 'x.json'), '--json', 'a.json']);
  assert.equal(clash.status, 1);
  assert.match(clash.stderr, /--json write one file; with several PRs use --out-dir/);
  assert.match(run(['--raw', FIXTURE, '--raw', join(dir, 'x.json')]).stderr, /need --out-dir/);
});
