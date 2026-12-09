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

function linkedIssue(body: string): number | null {
  const m = /\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s+#(\d+)/i.exec(
    body || ''
  );
  if (m) return Number(m[1]);
  const anyRef = /(?:^|\s)#(\d+)\b/.exec(body || '');
  return anyRef ? Number(anyRef[1]) : null;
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
  const issue = linkedIssue(pr.body || '');
  const first = firstBodyLine(pr.body || '');
  // If the first body line is itself just the issue reference, don't repeat it.
  const firstIsRef =
    issue !== null &&
    /^(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\s+#\d+\.?$/i.test(first.trim());
  const why = issue
    ? `Closes #${issue}${first && !firstIsRef ? ` - ${first}` : ''}`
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
    linkedIssue: issue,
    why,
    template: pick.template,
    templateReason: pick.reason,
  };
}
