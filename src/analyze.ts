// Turn raw PR data into the structured Analysis the scene renders from.
import type { RawPr } from './github.js';
import type { Analysis, ChangedFile, LanguageSlice, PrRef } from './types.js';
import { signatureHunk } from './diff.js';
import { gatherInsights, highlightChips } from './insights.js';
import { matchesAny, type PickOptions } from './steer.js';
import { fileKind, KIND_WEIGHT, titleMatches, titleWords, type FileKind } from './classify.js';
import { langForFile } from './lang.js';
import { pickTemplate } from './template.js';

// Normalise a PR title into a plain human sentence.
export function humanSentence(title: string): string {
  let s = title.trim();
  // drop a conventional-commit prefix like "feat(api):" or "fix:"
  s = s.replace(/^(\w+)(\([^)]*\))?!?:\s*/, '');
  // drop a leading "[area]" tag
  s = s.replace(/^\[[^\]]+\]\s*/, '');
  s = s.trim();
  if (!s) return title.trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

// An issue reference in any of GitHub's three spellings: #12, owner/repo#12,
// or a full issues/pull URL. Same-repo URLs collapse to #12.
const ISSUE_REF =
  '(?:https://github\\.com/([\\w.-]+)/([\\w.-]+)/(?:issues|pull)/(\\d+)|(?:([\\w.-]+)/([\\w.-]+))?#(\\d+))';
const CLOSING = new RegExp(
  `\\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?):?\\s+${ISSUE_REF}`,
  'i'
);
const MENTION = new RegExp(`(?:^|[\\s(])${ISSUE_REF}\\b`);

function refText(m: RegExpExecArray, ref: PrRef): string {
  const owner = m[1] ?? m[4];
  const repo = m[2] ?? m[5];
  const num = m[3] ?? m[6];
  const sameRepo =
    !owner ||
    (owner.toLowerCase() === ref.owner.toLowerCase() &&
      repo.toLowerCase() === ref.repo.toLowerCase());
  return sameRepo ? `#${num}` : `${owner}/${repo}#${num}`;
}

// Only a closing keyword makes it "Closes"; a bare mention is "Refs", since
// the PR may only discuss that issue.
export function linkedIssue(
  body: string,
  ref: PrRef
): { ref: string; closes: boolean } | null {
  const text = (body || '').replace(/<!--[\s\S]*?-->/g, '');
  const closing = CLOSING.exec(text);
  if (closing) return { ref: refText(closing, ref), closes: true };
  const mention = MENTION.exec(text);
  return mention ? { ref: refText(mention, ref), closes: false } : null;
}

// Meaningful lines of the PR body: skip headings, HTML comments,
// checklists and blank lines.
function bodyLines(body: string): string[] {
  const out: string[] = [];
  if (!body) return out;
  const cleaned = body.replace(/<!--[\s\S]*?-->/g, '');
  for (const raw of cleaned.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) continue;
    if (/^[-*]\s*\[[ xX]\]/.test(line)) continue; // checklist item
    if (/^(---|===|\*\*\*)$/.test(line)) continue;
    // strip simple markdown emphasis / links
    const text = line
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`>]/g, '')
      .trim();
    if (text.length >= 3) out.push(text);
  }
  return out;
}

// An issue title as plain words: no markdown emphasis or code ticks.
function plainTitle(title: string | null | undefined): string {
  return (title || '').replace(/[*_`>]/g, '').replace(/\s+/g, ' ').trim();
}

function buildLanguages(files: ChangedFile[]): LanguageSlice[] {
  const byLang = new Map<string, { color: string; changes: number }>();
  let total = 0;
  for (const f of files) {
    const { language, color } = langForFile(f.filename);
    const changes = f.changes || f.additions + f.deletions;
    total += changes;
    const cur = byLang.get(language);
    if (cur) cur.changes += changes;
    else byLang.set(language, { color, changes });
  }
  if (total === 0) return [];
  const slices = [...byLang.entries()]
    .map(([language, v]) => ({
      language,
      color: v.color,
      changes: v.changes,
      fraction: v.changes / total,
    }))
    .sort((a, b) => b.changes - a.changes);
  // Keep the top 6 languages; fold the rest into "Other".
  if (slices.length <= 6) return slices;
  const top = slices.slice(0, 6);
  const restChanges = slices.slice(6).reduce((s, x) => s + x.changes, 0);
  top.push({
    language: 'Other',
    color: '#8b949e',
    changes: restChanges,
    fraction: restChanges / total,
  });
  return top;
}

// Up to `max` files that best explain the PR, in the order the key-files beat
// shows them. The signature hunk's file leads. The rest are ranked by
// kind weight x sqrt(changes) x title-word match in the path, and each pick
// discounts later files of the same kind (x0.8 per file already picked), so
// six test files cannot crowd out the source. Lock, generated, vendored,
// minified and snapshot files only appear when there is room left over.
export function pickKeyFiles(
  files: ChangedFile[],
  title: string,
  signatureFile: string | null,
  max = 6,
  opts: PickOptions = {}
): ChangedFile[] {
  const words = titleWords(title);
  const scored = files.filter((f) => !matchesAny(f.filename, opts.ignore)).map((f, i) => {
    const kind = fileKind(f.filename);
    const changes = f.changes || f.additions + f.deletions;
    const matched = titleMatches(words, f.filename).length;
    const base =
      (kind === 'noise' ? 0 : KIND_WEIGHT[kind]) *
      Math.sqrt(Math.max(changes, 1)) *
      (1 + 0.25 * Math.min(matched, 2)) *
      (matchesAny(f.filename, opts.focus) ? 2 : 1);
    return { f, i, kind, base };
  });
  const picked: typeof scored = [];
  const lead = signatureFile ? scored.find((s) => s.f.filename === signatureFile) : undefined;
  if (lead) picked.push(lead);
  const perKind = new Map<FileKind, number>();
  if (lead) perKind.set(lead.kind, 1);
  const rest = scored.filter((s) => s !== lead);
  while (picked.length < max && rest.length) {
    let bestIdx = 0;
    let bestVal = -1;
    rest.forEach((s, idx) => {
      const val = s.base * Math.pow(0.8, perKind.get(s.kind) ?? 0);
      // Ties keep the file GitHub listed first, so the pick is deterministic.
      if (val > bestVal) {
        bestVal = val;
        bestIdx = idx;
      }
    });
    const [s] = rest.splice(bestIdx, 1);
    picked.push(s);
    perKind.set(s.kind, (perKind.get(s.kind) ?? 0) + 1);
  }
  return picked.map((s) => s.f);
}

export function analyze(ref: PrRef, url: string, raw: RawPr, opts: PickOptions = {}): Analysis {
  const { pr, files, commitCount } = raw;
  const hunk = signatureHunk(files, pr.title || '', opts);
  const topFiles = pickKeyFiles(files, pr.title || '', hunk?.file ?? null, 6, opts);
  const issue = linkedIssue(pr.body || '', ref);
  const lines = bodyLines(pr.body || '');
  const first = lines[0] ?? '';
  // A line that is just the issue reference ("Fixes #878") says nothing new.
  const isRefOnly = (line: string) =>
    issue !== null &&
    new RegExp(
      `^(?:(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|refs?|see):?\\s+)?${ISSUE_REF}\\.?$`,
      'i'
    ).test(line.trim());
  // The author's own words explain best; when the body is only the issue
  // reference, the issue's title says what was wrong.
  const issueTitle = issue ? plainTitle(raw.issueTitle) || null : null;
  const detail = lines.find((l) => !isRefOnly(l)) ?? issueTitle;
  const why = issue
    ? `${issue.closes ? 'Closes' : 'Refs'} ${issue.ref}${detail ? ` - ${detail}` : ''}`
    : first || 'No linked issue; see the PR description.';
  // Ignored paths stay in the diffstat and language bar, which report the
  // whole PR, but say nothing in the highlights.
  const insights = gatherInsights(
    files.filter((f) => !matchesAny(f.filename, opts.ignore)),
    pr.title || '',
    pr.body || ''
  );
  const pick = pickTemplate(pr.title || '', pr.body || '', files);

  return {
    ref,
    url,
    title: pr.title || '',
    whatSentence: humanSentence(pr.title || ''),
    author: pr.user?.login || 'unknown',
    authorAvatar: pr.user?.avatar_url || null,
    repoFull: `${ref.owner}/${ref.repo}`,
    merged: Boolean(pr.merged),
    state: pr.state || 'open',
    commitCount,
    additions: pr.additions ?? files.reduce((s, f) => s + f.additions, 0),
    deletions: pr.deletions ?? files.reduce((s, f) => s + f.deletions, 0),
    changedFiles: pr.changed_files ?? files.length,
    languages: buildLanguages(files),
    insights,
    highlights: highlightChips(insights),
    signatureHunk: hunk,
    topFiles,
    linkedIssue: issue?.ref ?? null,
    issueTitle,
    why,
    template: pick.template,
    templateReason: pick.reason,
  };
}
