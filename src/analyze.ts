// Turn raw PR data into the structured Analysis the scene renders from.
import type { RawPr } from './github.js';
import type { Analysis, ChangedFile, LanguageSlice, PrRef } from './types.js';
import { signatureHunk } from './diff.js';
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

// First meaningful line of the PR body: skip headings, HTML comments,
// checklists and blank lines.
function firstBodyLine(body: string): string {
  if (!body) return '';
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
    if (text.length >= 3) return text;
  }
  return '';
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

export function analyze(ref: PrRef, url: string, raw: RawPr): Analysis {
  const { pr, files, commitCount } = raw;
  const topFiles = [...files]
    .sort((a, b) => b.changes - a.changes)
    .slice(0, 6);
  const issue = linkedIssue(pr.body || '', ref);
  const first = firstBodyLine(pr.body || '');
  // If the first body line is itself just the issue reference, don't repeat it.
  const firstIsRef =
    issue !== null &&
    new RegExp(
      `^(?:(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|refs?|see):?\\s+)?${ISSUE_REF}\\.?$`,
      'i'
    ).test(first.trim());
  const why = issue
    ? `${issue.closes ? 'Closes' : 'Refs'} ${issue.ref}${first && !firstIsRef ? ` - ${first}` : ''}`
    : first || 'No linked issue; see the PR description.';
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
    signatureHunk: signatureHunk(files),
    topFiles,
    linkedIssue: issue?.ref ?? null,
    why,
    template: pick.template,
    templateReason: pick.reason,
  };
}
