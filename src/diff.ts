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
      current.addedCount++;
    } else if (tag === '-') {
      current.before.push(body);
      current.removedCount++;
    } else if (tag === ' ') {
      current.before.push(body);
      current.after.push(body);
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
  return {
    ...best,
    before: trimContext(best.before),
    after: trimContext(best.after),
  };
}

// Keep hunks readable: cap at 14 lines, drop leading/trailing blank context.
function trimContext(lines: string[], max = 14): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === '') start++;
  while (end > start && lines[end - 1].trim() === '') end--;
  const sliced = lines.slice(start, end);
  return sliced.length > max ? sliced.slice(0, max) : sliced;
}
