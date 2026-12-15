// Offline tests for highlights (API changes, tests, breaking changes), the
// issue title in the WHY beat, the beat-3 heading and the --raw / --explain CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { declName, gatherInsights, highlightChips, isTestCaseLine } from '../dist/insights.js';
import { analyze } from '../dist/analyze.js';
import { buildScene } from '../dist/scene.js';

const REF = { owner: 'acme', repo: 'web', number: 7 };
const file = (filename, patch) => ({ filename, status: 'modified', additions: 1, deletions: 1, changes: 2, patch });
const raw = (title, body, files, issueTitle) => ({
  pr: { title, body, user: { login: 'a', avatar_url: null }, merged: true, state: 'closed' },
  files,
  commitCount: 1,
  issueTitle,
});
const fixture = () => JSON.parse(readFileSync(new URL('./fixtures/ky-881.json', import.meta.url), 'utf8'));

test('declaration names across languages', () => {
  const cases = {
    'export async function retry(options) {': 'retry()',
    'export default class Client {': 'Client',
    'export interface Options {': 'Options',
    'export type Hook = () => void;': 'Hook',
    'export const timeout = 10_000;': 'timeout',
    'export const parseJson = (text: string) => JSON.parse(text);': 'parseJson()',
    'const withProgress = (stream: ReadableStream<Uint8Array>, totalBytes: number, on': 'withProgress()',
    'def fetch(url, timeout=10):': 'fetch()',
    'pub fn parse(input: &str) -> Result<Ast> {': 'parse()',
    'func (c *Client) Do(req *Request) error {': 'Do()',
    'public static String render(Template t) {': 'render()',
    'return fetch(url);': null,
    'const x = compute();': null,
  };
  for (const [line, name] of Object.entries(cases)) assert.equal(declName(line), name, line);
});

test('test-case lines in the common frameworks', () => {
  for (const l of ["test('works', t => {", "it('adds', () => {", "  test.serial('x', async t => {",
    "defaultBrowsersTest('empty body', async (t, page) => {", 'def test_retry(client):',
    'func TestRetry(t *testing.T) {', '#[test]', '@Test']) {
    assert.ok(isTestCaseLine(l), l);
  }
  for (const l of ["describe('suite', () => {", 'const testValue = 1;', 'expect(test).toBe(1);']) {
    assert.ok(!isTestCaseLine(l), l);
  }
});

test('new, changed and removed declarations are told apart', () => {
  const patch = [
    '@@ -1,6 +1,6 @@',
    '-export function go(a) {',
    '+export function go(a, b) {',
    '-export function legacy() {}',
    '+export function retry(n) {}',
    '+// export function commentedOut() {}',
    ' const x = 1;',
  ].join('\n');
  const ins = gatherInsights([file('src/api.ts', patch)], 'Add retry', '');
  assert.deepEqual(ins.added, ['retry()']);
  assert.deepEqual(ins.changed, ['go()']);
  assert.deepEqual(ins.removed, ['legacy()']);
  assert.equal(ins.breaking, 'removes export legacy()');
});

test('declarations in tests and lockfiles are not API changes', () => {
  const ins = gatherInsights(
    [file('test/a.test.ts', '@@ -1,1 +1,2 @@\n x\n+export function makeServer() {}'),
      file('dist/index.js', '@@ -1,1 +1,2 @@\n x\n+export function built() {}')],
    '', ''
  );
  assert.deepEqual([ins.added, ins.changed, ins.removed], [[], [], []]);
});

test('breaking changes from the title "!" or a BREAKING CHANGE note', () => {
  const f = [file('src/a.ts', '@@ -1,1 +1,1 @@\n-a();\n+b();')];
  assert.match(gatherInsights(f, 'feat(api)!: drop node 16', '').breaking, /title/);
  assert.match(gatherInsights(f, 'Drop node 16', 'BREAKING CHANGE: needs node 18').breaking, /description/);
  assert.equal(gatherInsights(f, 'Drop node 16', '<!-- BREAKING CHANGE: template hint -->').breaking, null);
});

test('chips put a breaking change first and stop at four', () => {
  const chips = highlightChips({
    added: ['a()', 'b()', 'c()'], changed: ['d()'], removed: ['e()'], touched: [], testsAdded: 2,
    breaking: 'removes export e()',
  });
  assert.deepEqual(chips, ['Breaking change', 'New: a(), b() +1', 'Changed: d()', 'Removed: e()']);
  assert.deepEqual(highlightChips({ added: [], changed: [], removed: [], touched: ['f()'], testsAdded: 1, breaking: null }),
    ['Inside f()', '1 new test']);
});

test('ky#881: the fix sits inside withProgress() and adds three tests', () => {
  const a = analyze(REF, 'u', fixture());
  assert.deepEqual(a.highlights, ['Inside withProgress()', '3 new tests']);
});

test('a body that is only the issue reference gets the issue title in the WHY', () => {
  const a = analyze(REF, 'u', fixture());
  assert.equal(a.why, 'Closes #878 - onDownloadProgress never emits percent: 1 for empty response bodies');
  assert.equal(a.issueTitle, 'onDownloadProgress never emits percent: 1 for empty response bodies');
});

test("the author's own first line still wins over the issue title", () => {
  const a = analyze(REF, 'u', raw('Fix x', 'Fixes #3\n\nStops the double retry.', [file('src/a.ts', '@@ -1 +1 @@\n-a\n+b')], 'Retry fires twice'));
  assert.equal(a.why, 'Closes #3 - Stops the double retry.');
});

test('without a linked issue the issue title is ignored', () => {
  const a = analyze(REF, 'u', raw('Tweak', 'Makes it faster.', [file('src/a.ts', '@@ -1 +1 @@\n-a\n+b')], 'stray'));
  assert.equal(a.why, 'Makes it faster.');
  assert.equal(a.issueTitle, null);
});

test('the scene shows the highlights and names beat 3 after the kind of PR', () => {
  const html = buildScene(analyze(REF, 'u', fixture()), { width: 1920, height: 1080 });
  assert.match(html, /class="chip hl"[^>]*><span class="mono">Inside withProgress\(\)<\/span>/);
  assert.match(html, /<span>The fix<\/span>/);
  const quiet = buildScene(analyze(REF, 'u', raw('Tweak', '', [file('README.md', '@@ -1 +1 @@\n-a\n+b')])), { width: 1920, height: 1080 });
  assert.doesNotMatch(quiet, /chips highlights/);
});

test('--raw runs offline from saved PR data, and --explain lists the candidates', () => {
  const cli = fileURLToPath(new URL('../dist/index.js', import.meta.url));
  const fx = fileURLToPath(new URL('./fixtures/ky-881.json', import.meta.url));
  const out = execFileSync(process.execPath, [cli, '--raw', fx, '--no-render', '--explain'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const a = JSON.parse(out);
  assert.equal(a.repoFull, 'sindresorhus/ky');
  assert.equal(a.signatureHunk.file, 'source/utils/body.ts');
});
