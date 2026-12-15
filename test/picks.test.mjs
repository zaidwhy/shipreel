// Offline tests for how the signature hunk and key files are chosen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze, pickKeyFiles } from '../dist/analyze.js';
import { signatureHunk, parseHunks, meaningfulLines, isSignatureLine } from '../dist/diff.js';
import { fileKind, titleWords } from '../dist/classify.js';

const file = (filename, patch, additions = 1, deletions = 1) => ({
  filename, status: 'modified', additions, deletions, changes: additions + deletions, patch,
});

// A hunk of `n` added code lines.
const inserted = (n, prefix = 'line') =>
  `@@ -1,1 +1,${n + 1} @@\n keep();\n` +
  Array.from({ length: n }, (_, i) => `+${prefix}${i}(value);`).join('\n');

test('file kinds: lock, generated, test, docs, config and source', () => {
  const kinds = {
    'package-lock.json': 'noise',
    'yarn.lock': 'noise',
    'go.sum': 'noise',
    'dist/index.js': 'noise',
    'vendor/lib/a.go': 'noise',
    'static/app.min.js': 'noise',
    'test/__snapshots__/a.test.ts.snap': 'noise',
    'api/user_pb2.py': 'noise',
    'test/browser.ts': 'test',
    'src/a.test.ts': 'test',
    'pkg/server_test.go': 'test',
    'tests/test_api.py': 'test',
    'readme.md': 'docs',
    'docs/guide.html': 'docs',
    '.github/workflows/ci.yml': 'config',
    'package.json': 'config',
    'src/utils/body.ts': 'source',
    'cmd/main.go': 'source',
  };
  for (const [name, kind] of Object.entries(kinds)) assert.equal(fileKind(name), kind, name);
});

test('ky#881: the fix in source/utils/body.ts beats the bigger test hunk', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/ky-881.json', import.meta.url), 'utf8'));
  const a = analyze({ owner: 'sindresorhus', repo: 'ky', number: 881 }, 'u', raw);
  assert.equal(a.signatureHunk.file, 'source/utils/body.ts');
  assert.ok(a.signatureHunk.after.some((l) => l.includes('finalChunk')));
  assert.deepEqual(
    a.topFiles.map((f) => f.filename),
    ['source/utils/body.ts', 'source/types/options.ts', 'test/browser.ts', 'test/stream.ts', 'readme.md']
  );
});

test('a lockfile is never the signature while anything else changed', () => {
  const h = signatureHunk([
    file('package-lock.json', inserted(400, 'dep'), 400, 0),
    file('src/a.ts', '@@ -1,2 +1,2 @@\n keep();\n-old();\n+next();'),
  ]);
  assert.equal(h.file, 'src/a.ts');
});

test('a PR that only touches a lockfile still gets a hunk', () => {
  const h = signatureHunk([file('yarn.lock', inserted(3, 'dep'), 3, 0)]);
  assert.equal(h.file, 'yarn.lock');
});

test('source beats a test hunk five times its size, but a tests-only PR shows a test', () => {
  const src = file('src/a.ts', '@@ -1,3 +1,3 @@\n keep();\n-old();\n-older();\n+next();\n+nexter();', 2, 2);
  const big = file('test/a.test.ts', inserted(20), 20, 0);
  assert.equal(signatureHunk([big, src]).file, 'src/a.ts');
  assert.equal(signatureHunk([big]).file, 'test/a.test.ts');
});

test('a docs-only PR shows its docs', () => {
  const h = signatureHunk([
    file('docs/guide.md', '@@ -1,2 +1,2 @@\n # Guide\n-Old wording here.\n+New wording here.'),
  ]);
  assert.equal(h.file, 'docs/guide.md');
});

test('a comment-only hunk loses to a smaller hunk that changes code', () => {
  const comments =
    '@@ -1,4 +1,4 @@\n /**\n-  The old description of this option.\n-  It said something else.\n+  The new description of this option.\n+  It says something better.\n  */';
  const code = '@@ -10,2 +10,2 @@\n function f() {\n-  return a;\n+  return b;';
  const h = signatureHunk([file('src/a.ts', comments, 2, 2), file('src/b.ts', code)]);
  assert.equal(h.file, 'src/b.ts');
});

test('a hunk that opens inside a block comment counts that comment as comment', () => {
  const lines = ['The total size of the body, in bytes.', '@param chunk - data', '*/', 'const x = 1;'];
  assert.deepEqual(meaningfulLines(lines), [false, false, false, true]);
});

test('imports, blank lines and lone braces are not meaningful code', () => {
  assert.deepEqual(
    meaningfulLines(["import {a} from 'b';", '', '});', '// note', 'doThing(a);']),
    [false, false, false, false, true]
  );
});

test('words from the PR title break a tie between two equal hunks', () => {
  const patch = (fn) => `@@ -1,2 +1,2 @@\n keep();\n-${fn}(old);\n+${fn}(next);`;
  const files = [file('src/a.ts', patch('renderFrame')), file('src/b.ts', patch('parseRetryAfter'))];
  assert.equal(signatureHunk(files, '').file, 'src/a.ts'); // tie keeps the first file
  const h = signatureHunk(files, 'fix: honour Retry-After when parsing');
  assert.equal(h.file, 'src/b.ts');
  assert.ok(h.signals.some((s) => s.startsWith('title words:') && s.includes('retry')));
});

test('title words skip change verbs and fold plurals', () => {
  assert.deepEqual(
    [...titleWords('fix(core): Fix progress callbacks for empty bodies (#881)')].sort(),
    ['body', 'callback', 'empty', 'progress']
  );
});

test('a changed signature or export earns a bonus', () => {
  assert.ok(isSignatureLine('export function retry(options: Options): Promise<void> {'));
  assert.ok(isSignatureLine('def fetch(url, timeout=10):'));
  assert.ok(isSignatureLine('pub fn parse(input: &str) -> Result<Ast> {'));
  assert.ok(isSignatureLine('func (c *Client) Do(req *Request) error {'));
  assert.ok(!isSignatureLine('return fetch(url);'));
  const body = file('src/a.ts', '@@ -1,2 +1,2 @@\n keep();\n-const x = old();\n+const x = next();');
  const api = file('src/b.ts', '@@ -1,2 +1,2 @@\n keep();\n-export function go(a) {\n+export function go(a, b) {');
  const h = signatureHunk([body, api]);
  assert.equal(h.file, 'src/b.ts');
  assert.ok(h.signals.includes('changes a signature or export'));
});

test('key files lead with the signature file and mix kinds', () => {
  const tests = Array.from({ length: 8 }, (_, i) => file(`test/t${i}.test.ts`, undefined, 50, 10));
  const files = [
    ...tests,
    file('package-lock.json', undefined, 900, 300),
    file('src/core.ts', undefined, 6, 2),
    file('docs/usage.md', undefined, 12, 3),
  ];
  const picked = pickKeyFiles(files, 'Add core option', 'src/core.ts').map((f) => f.filename);
  assert.equal(picked.length, 6);
  assert.equal(picked[0], 'src/core.ts');
  assert.ok(picked.includes('docs/usage.md'));
  assert.ok(!picked.includes('package-lock.json'));
});

test('noise files fill key-file slots only when nothing else is left', () => {
  const picked = pickKeyFiles(
    [file('package-lock.json', undefined, 900, 300), file('src/a.ts', undefined, 1, 1)],
    '',
    null
  ).map((f) => f.filename);
  assert.deepEqual(picked, ['src/a.ts', 'package-lock.json']);
});

test('the same input always gives the same picks', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/ky-881.json', import.meta.url), 'utf8'));
  const ref = { owner: 'sindresorhus', repo: 'ky', number: 881 };
  assert.deepEqual(analyze(ref, 'u', raw), analyze(ref, 'u', raw));
  assert.equal(parseHunks(raw.files[2], raw.pr.title)[0].score, parseHunks(raw.files[2], raw.pr.title)[0].score);
});
