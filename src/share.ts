// Text that travels with a video: a post to paste where you share it, and
// captions for the silent clip (WebVTT or SRT), timed to the five beats.
import type { Analysis, TemplateKind } from './types.js';
import { BEAT_CUTS, CHANGE_TITLES, SCENE_DURATION_MS } from './scene.js';

const KIND_WORDS: Record<TemplateKind, string> = {
  feature: 'New feature',
  fix: 'Bug fix',
  refactor: 'Refactor',
  docs: 'Docs',
  release: 'Release',
};

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}

function sizeLine(a: Analysis): string {
  return `+${a.additions.toLocaleString('en-US')} / -${a.deletions.toLocaleString('en-US')} across ${plural(a.changedFiles, 'file')}`;
}

function sentenceList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

// A short post for LinkedIn, X, Slack or a changelog: what, size and
// highlights, why, link. Plain text, no markup, so it pastes anywhere.
export function postText(a: Analysis): string {
  const lines = [`${KIND_WORDS[a.template]} in ${a.repoFull} #${a.ref.number}: ${a.whatSentence}`, ''];
  const highlights = a.highlights.length ? `. ${sentenceList(a.highlights)}.` : '.';
  lines.push(`${sizeLine(a)}${highlights}`);
  if (!/^No linked issue/.test(a.why)) lines.push(a.why);
  lines.push('', a.url);
  return lines.join('\n') + '\n';
}

// One caption per beat, saying in words what the beat shows.
export function captionCues(a: Analysis): string[] {
  const h = a.signatureHunk;
  const files = a.topFiles.map((f) => f.filename);
  const shownFiles = files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : '');
  return [
    `${KIND_WORDS[a.template]}: ${a.whatSentence} (${a.repoFull} #${a.ref.number}${a.author && a.author !== 'unknown' ? ` by @${a.author}` : ''})`,
    `${sizeLine(a)} in ${plural(a.commitCount, 'commit')}.${a.highlights.length ? ` ${a.highlights.join('. ')}.` : ''}`,
    h ? `${CHANGE_TITLES[a.template]}, in ${h.file} (+${h.addedCount} / -${h.removedCount}).` : 'This change has no inline diff to show.',
    files.length ? `Key files: ${shownFiles}.` : 'No files to show.',
    `Why: ${a.why}`,
  ];
}

function stamp(ms: number, sep: '.' | ','): string {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
}

// format: 'vtt' (WebVTT, for the web and most players) or 'srt'.
export function captions(a: Analysis, format: 'vtt' | 'srt', durationMs = SCENE_DURATION_MS): string {
  const cues = captionCues(a);
  const ends = [...BEAT_CUTS.slice(1), durationMs];
  const sep = format === 'vtt' ? '.' : ',';
  // A cue ends at a blank line, and "-->" marks timing, so neither may appear in the text.
  const blocks = cues.map((raw, i) => {
    const text = raw.replace(/\s*\n\s*/g, ' ').replace(/-->/g, '->');
    const time = `${stamp(BEAT_CUTS[i], sep)} --> ${stamp(ends[i], sep)}`;
    return format === 'srt' ? `${i + 1}\n${time}\n${text}` : `${time}\n${text}`;
  });
  return (format === 'vtt' ? 'WEBVTT\n\n' : '') + blocks.join('\n\n') + '\n';
}

export function captionFormat(path: string): 'vtt' | 'srt' {
  if (/\.srt$/i.test(path)) return 'srt';
  if (/\.vtt$/i.test(path)) return 'vtt';
  throw new Error(`--captions needs a .vtt or .srt file name, got ${path}`);
}
