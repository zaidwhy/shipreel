// Parse unified diffs from the PR files endpoint and pick the "signature hunk".
import type { ChangedFile, Hunk } from './types.js';
import { fileKind, KIND_WEIGHT, titleMatches, titleWords, type FileKind } from './classify.js';
import { matchesAny, parseHunkChoice, type PickOptions } from './steer.js';

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

// Split one file's unified-diff patch into structured hunks. The title, when
// given, feeds the "touches what the PR is about" signal in the score.
export function parseHunks(file: ChangedFile, title = ''): Hunk[] {
  if (!file.patch) return [];
  const lines = file.patch.split('\n');
  const hunks: Hunk[] = [];
  let current: Hunk | null = null;

  for (const line of lines) {
    const m = HUNK_HEADER_RE.exec(line);
    if (m) {
      if (current) hunks.push(current);
      current = {
        file: file.filename,
        header: line,
        oldStart: Number(m[1]),
        newStart: Number(m[3]),
        before: [],
        after: [],
        beforeChanged: [],
        afterChanged: [],
        addedCount: 0,
        removedCount: 0,
        score: 0,
      };
      continue;
    }
    if (!current) continue; // preamble before first hunk
    const tag = line[0];
    const body = line.slice(1);
    if (tag === '+') {
      current.after.push(body);
      current.afterChanged.push(true);
      current.addedCount++;
    } else if (tag === '-') {
      current.before.push(body);
      current.beforeChanged.push(true);
      current.removedCount++;
    } else if (tag === ' ') {
      current.before.push(body);
      current.after.push(body);
      current.beforeChanged.push(false);
      current.afterChanged.push(false);
    }
    // lines starting with '\' (e.g. "No newline at end of file") are ignored
  }
  if (current) hunks.push(current);

  const ctx = { kind: fileKind(file.filename), title: titleWords(title) };
  for (const h of hunks) Object.assign(h, scoreHunk(h, ctx));
  return hunks;
}

// A changed line that carries meaning: not blank, not a comment or doc text,
// not an import, not a lone closing brace. Block comments are tracked across
// the hunk, including one the hunk opens partway through (a "*/" with no
// opener means everything above it was comment).
export function meaningfulLines(lines: string[]): boolean[] {
  const out = lines.map(() => false);
  let inBlock: string | null = null; // the closer we are waiting for
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (inBlock) {
      if (t.includes(inBlock)) inBlock = null;
      continue;
    }
    if (!t) continue;
    if (t.startsWith('/*')) {
      if (!t.slice(2).includes('*/')) inBlock = '*/';
      continue;
    }
    if (t.startsWith('<!--')) {
      if (!t.includes('-->')) inBlock = '-->';
      continue;
    }
    if (/^("""|\'\'\')/.test(t)) {
      const q = t.slice(0, 3);
      if (!t.slice(3).includes(q)) inBlock = q;
      continue;
    }
    if (t === '*/' || (t.endsWith('*/') && !t.includes('/*'))) {
      // the hunk started inside a block comment
      for (let j = 0; j < i; j++) out[j] = false;
      continue;
    }
    if (isCommentOrProse(t) || isLowSignal(t)) continue;
    out[i] = true;
  }
  return out;
}

function isCommentOrProse(t: string): boolean {
  if (/^(\/\/|\*|--\s|;;)/.test(t)) return true;
  if (
    t.startsWith('#') &&
    !t.includes('{') && // a CSS id selector
    !/^#(include|define|if|ifdef|ifndef|else|elif|endif|pragma|import|!)/.test(t)
  ) {
    return true;
  }
  // JSDoc / TSDoc tags in a comment whose opener sits above the hunk.
  if (/^@(param|returns?|example|see|throws|deprecated|default|type|typedef|template|link|since|remarks)\b/.test(t)) {
    return true;
  }
  // Prose: a sentence of six or more words with no code punctuation, as in
  // doc comments written without a leading "*".
  const words = t.match(/[A-Za-z]+/g) ?? [];
  return (
    words.length >= 6 &&
    !/[;{}=()[\]<>]/.test(t) &&
    !/[:,]$/.test(t) &&
    !/^(return|if|else|elif|for|while|raise|yield|await|with|assert|del|pass|not|and|or|lambda|case|when|then|do|end|unless|until|let|const|var|def|class|throw|echo|print)\b/.test(t)
  );
}

function isLowSignal(t: string): boolean {
  return (
    /^[\]\)\};,]+$/.test(t) ||
    /^(import\s|import\{|from\s+\S+\s+import\s|using\s+[\w.]+;|use\s+[\w:{}, ]+;|package\s|require\(|#include)/.test(t) ||
    /^(const|let|var)\s+[\w{}, ]+\s*=\s*require\(/.test(t) ||
    /^(export\s+(\*|\{[^}]*\})\s+from\s)/.test(t)
  );
}

// A changed line that declares or changes an API: a function, class, type or
// export. Covers the common shapes in JS/TS, Python, Go, Rust, Java/C#/Kotlin.
const SIGNATURE_RE = new RegExp(
  [
    '^(export\\s+)?(default\\s+)?(declare\\s+)?((public|private|protected|internal|static|abstract|async|override|final|pub(\\([a-z]+\\))?|unsafe|open)\\s+)*(function\\*?|class|interface|type|enum|struct|trait|impl|def|fn|func|module|namespace|fun|record)\\s',
    '^export\\s+(const|let|var|default)\\b',
    '^(const|let)\\s+\\w+\\s*=\\s*(async\\s*)?(\\([^)]*\\)|\\w+)\\s*=>',
    '^(public|private|protected|internal)\\s+[\\w<>\\[\\], ?]+\\s+\\w+\\s*\\(',
    '^module\\.exports\\b',
  ].join('|')
);

export function isSignatureLine(line: string): boolean {
  return SIGNATURE_RE.test(line.trim());
}

interface ScoreContext {
  kind: FileKind;
  title: Set<string>;
}

// score = size x kind x code share x title match x API change.
//  - size: square root of changed lines, with a bonus for a real before/after
//    edit; the root keeps a 30-line test insertion from drowning a 6-line fix.
//  - kind: source 1, config 0.5, tests 0.3, docs 0.25 (relative, so a PR that
//    is only tests still gets a test hunk).
//  - code share: changed lines that are comments, doc prose or imports count
//    for a quarter.
//  - title match: +25% per distinct PR-title word in the changed lines, the
//    hunk's function context or the path, up to three words.
//  - API change: x1.3 when a changed line declares a function, type or export.
function scoreHunk(h: Hunk, ctx: ScoreContext): { score: number; signals: string[] } {
  const changed = h.addedCount + h.removedCount;
  if (changed === 0) return { score: 0, signals: [] };
  const size = Math.sqrt(changed + Math.min(h.addedCount, h.removedCount) * 0.5);
  const kindWeight = ctx.kind === 'noise' ? 1 : KIND_WEIGHT[ctx.kind];

  const removed = pickChanged(h.before, h.beforeChanged, meaningfulLines(h.before));
  const added = pickChanged(h.after, h.afterChanged, meaningfulLines(h.after));
  const meaningful = removed.meaningful.length + added.meaningful.length;
  const codeShare = meaningful / changed;
  const codeWeight = 0.25 + 0.75 * codeShare;

  const context = h.header.replace(/^@@[^@]*@@/, '');
  const matched = titleMatches(
    ctx.title,
    [...removed.all, ...added.all, context, h.file].join('\n')
  );
  const titleBonus = 1 + 0.25 * Math.min(matched.length, 3);

  const api = [...removed.meaningful, ...added.meaningful].some(isSignatureLine);
  const apiBonus = api ? 1.3 : 1;

  const score = size * kindWeight * codeWeight * titleBonus * apiBonus;
  const signals = [`${ctx.kind} file`, `${Math.round(codeShare * 100)}% code`];
  if (matched.length) signals.push(`title words: ${matched.join(', ')}`);
  if (api) signals.push('changes a signature or export');
  return { score: Math.round(score * 1000) / 1000, signals };
}

function pickChanged(
  lines: string[],
  changed: boolean[],
  meaningful: boolean[]
): { all: string[]; meaningful: string[] } {
  const all: string[] = [];
  const kept: string[] = [];
  lines.forEach((l, i) => {
    if (!changed[i]) return;
    all.push(l);
    if (meaningful[i]) kept.push(l);
  });
  return { all, meaningful: kept };
}

// Every candidate hunk, best first (what --explain prints). Ignored files
// never take part; noise files only when the PR changes nothing else. Focus
// paths count double. The sort is stable, so ties keep the earlier file and hunk.
export function rankHunks(files: ChangedFile[], title = '', opts: PickOptions = {}): Hunk[] {
  const usable = files.filter((f) => f.patch && !matchesAny(f.filename, opts.ignore));
  const real = usable.filter((f) => fileKind(f.filename) !== 'noise');
  const pool = real.length ? real : usable;
  const all: Hunk[] = [];
  for (const f of pool) {
    const focused = matchesAny(f.filename, opts.focus);
    for (const h of parseHunks(f, title)) {
      if (focused) {
        h.score = Math.round(h.score * 2 * 1000) / 1000;
        h.signals = [...(h.signals ?? []), 'in a focus path'];
      }
      all.push(h);
    }
  }
  return all.sort((a, b) => b.score - a.score);
}

// The hunk named with --hunk "path" or "path:N". The path may be the full
// name or a unique ending of it ("body.ts"). A name that matches nothing is
// an error, so a typo never silently falls back to the rules.
function chosenHunk(files: ChangedFile[], title: string, choice: string): Hunk {
  const { file, index } = parseHunkChoice(choice);
  const exact = files.filter((f) => f.filename === file);
  const ends = exact.length ? exact : files.filter((f) => f.filename.endsWith(`/${file}`));
  if (ends.length !== 1) {
    const why = ends.length ? `matches ${ends.length} files (${ends.map((f) => f.filename).join(', ')})` : 'matches no changed file';
    throw new Error(`--hunk ${choice} ${why}`);
  }
  const hunks = parseHunks(ends[0], title);
  if (!hunks.length) throw new Error(`--hunk ${choice}: ${ends[0].filename} has no inline diff (binary or too large)`);
  let h: Hunk;
  if (index === null) {
    h = [...hunks].sort((a, b) => b.score - a.score)[0];
  } else {
    if (index < 1 || index > hunks.length) {
      throw new Error(`--hunk ${choice}: ${ends[0].filename} has ${hunks.length} hunk${hunks.length === 1 ? '' : 's'}`);
    }
    h = hunks[index - 1];
  }
  return { ...h, signals: [...(h.signals ?? []), 'chosen with --hunk'] };
}

// The single most representative hunk across every changed file, or the one
// --hunk names. See rankHunks for what takes part.
export function signatureHunk(files: ChangedFile[], title = '', opts: PickOptions = {}): Hunk | null {
  const best = opts.hunk ? chosenHunk(files, title, opts.hunk) : rankHunks(files, title, opts)[0];
  if (!best) return null;
  // Trim the displayed context to keep the before/after readable on screen.
  const before = trimContext(best.before, best.beforeChanged);
  const after = trimContext(best.after, best.afterChanged);
  return {
    ...best,
    before: before.lines,
    beforeChanged: before.changed,
    after: after.lines,
    afterChanged: after.changed,
  };
}

// Keep hunks readable: at most `max` lines, opening two lines above the first
// changed line (a long hunk whose edit sits low would otherwise show only
// context), with blank context dropped from both ends.
function trimContext(
  lines: string[],
  changed: boolean[],
  max = 14
): { lines: string[]; changed: boolean[] } {
  const first = changed.indexOf(true);
  let start = first > 2 ? first - 2 : 0;
  let end = Math.min(lines.length, start + max);
  while (start < end && !changed[start] && lines[start].trim() === '') start++;
  while (end > start && !changed[end - 1] && lines[end - 1].trim() === '') end--;
  return { lines: lines.slice(start, end), changed: changed.slice(start, end) };
}
