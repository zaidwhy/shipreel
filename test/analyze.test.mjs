// Offline tests against the compiled build (`npm test` builds first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, humanSentence, linkedIssue } from '../dist/analyze.js';
import { pickTemplate } from '../dist/template.js';
import { parseHunks, signatureHunk } from '../dist/diff.js';

const REF = { owner: 'sindresorhus', repo: 'ky', number: 881 };

const file = (filename, additions, deletions, patch) => ({
  filename, status: 'modified', additions, deletions,
  changes: additions + deletions, patch,
});

const raw = (title, body, files) => ({
  pr: { title, body, user: { login: 'alice', avatar_url: null }, merged: true, state: 'closed' },
  files,
  commitCount: 2,
});

test('closing keyword with #N gives a same-repo Closes line', () => {
  assert.deepEqual(linkedIssue('Fixes #12', REF), { ref: '#12', closes: true });
});

test('cross-repo and URL references keep the other repo, collapse our own', () => {
  assert.deepEqual(linkedIssue('Closes nodejs/undici#3001', REF), { ref: 'nodejs/undici#3001', closes: true });
  assert.deepEqual(linkedIssue('Resolves https://github.com/sindresorhus/ky/issues/40', REF), { ref: '#40', closes: true });
  assert.deepEqual(linkedIssue('fixes: https://github.com/a/b/issues/7', REF), { ref: 'a/b#7', closes: true });
});

test('a bare mention is Refs, not Closes', () => {
  assert.deepEqual(linkedIssue('Follow-up to the discussion in #55.', REF), { ref: '#55', closes: false });
  const a = analyze(REF, 'u', raw('Add retry jitter', 'Follow-up to #55.\n\nAdds jitter.', [file('src/a.ts', 5, 1)]));
  assert.match(a.why, /^Refs #55/);
});

test('references inside HTML comments and headings are ignored', () => {
  assert.equal(linkedIssue('<!-- Fixes #1 template hint -->\n## Summary', REF), null);
});

test('why does not repeat a body that is only the issue reference', () => {
  const a = analyze(REF, 'u', raw('fix: stop double retry', 'Closes #881', [file('src/a.ts', 2, 2)]));
  assert.equal(a.why, 'Closes #881');
});

test('no reference falls back to the first real body line', () => {
  const a = analyze(REF, 'u', raw('Tweak', '## What\n- [x] tests\nMakes timeouts configurable.', [file('src/a.ts', 3, 0)]));
  assert.equal(a.why, 'Makes timeouts configurable.');
  assert.equal(a.linkedIssue, null);
});

test('conventional prefix beats body wording', () => {
  const pick = pickTemplate('refactor: split client', 'Closes #12', [file('src/a.ts', 10, 40)]);
  assert.equal(pick.template, 'refactor');
});

test('templates from shape when there is no prefix', () => {
  assert.equal(pickTemplate('Update guide', '', [file('docs/a.md', 9, 2), file('README.md', 1, 1)]).template, 'docs');
  assert.equal(pickTemplate('Handle empty body', 'Fixes nodejs/undici#3', [file('src/a.ts', 3, 1)]).template, 'fix');
  assert.equal(pickTemplate('Drop legacy adapter', '', [file('src/a.ts', 5, 90)]).template, 'refactor');
  assert.equal(pickTemplate('Bump to 2.0.0', '', [file('package.json', 1, 1)]).template, 'release');
});

test('humanSentence strips the type prefix and ends with a period', () => {
  assert.equal(humanSentence('feat(api): add retry jitter'), 'Add retry jitter.');
  assert.equal(humanSentence('[core] Fix crash?'), 'Fix crash?');
});

test('signature hunk comes from a file with a patch; binary files are skipped', () => {
  const patch = '@@ -1,2 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n+const c = 4;';
  const files = [file('logo.png', 0, 0, undefined), file('src/a.ts', 2, 1, patch)];
  assert.equal(parseHunks(files[0]).length, 0);
  const h = signatureHunk(files);
  assert.equal(h.file, 'src/a.ts');
  assert.equal(h.addedCount, 2);
  assert.equal(h.removedCount, 1);
});
