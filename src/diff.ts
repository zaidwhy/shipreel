// Parse unified diffs from the PR files endpoint and pick the "signature hunk".
import type { ChangedFile, Hunk } from './types.js';

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

// Split one file's unified-diff patch into structured hunks.
export function parseHunks(file: ChangedFile): Hunk[] {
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

  for (const h of hunks) h.score = scoreHunk(h);
  return hunks;
}

// Size-first, with a bonus for hunks that are a real before/after edit
// (both added and removed lines) rather than a pure insertion. This makes the
// before/after beat meaningful and is what "most-central changed hunk" buys us.
function scoreHunk(h: Hunk): number {
  const changed = h.addedCount + h.removedCount;
  const balanceBonus = Math.min(h.addedCount, h.removedCount) * 0.5;
  return changed + balanceBonus;
}

// The single most representative hunk across every changed file.
export function signatureHunk(files: ChangedFile[]): Hunk | null {
  let best: Hunk | null = null;
  for (const f of files) {
    for (const h of parseHunks(f)) {
      if (!best || h.score > best.score) best = h;
    }
  }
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
