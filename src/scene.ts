// Build the self-contained HTML scene from an Analysis.
// The page exposes window.__seek(ms) for deterministic frame rendering and
// auto-plays on a rAF loop when opened directly in a browser (preview).
// Every motion is a pure function of t and a per-PR seed: no CSS transitions
// or keyframes, so frame N renders identically on every run and frame rate.
import type { Analysis, Hunk, TemplateKind } from './types.js';
import { langForFile } from './lang.js';
import { CITY_CUES, buildCity } from './films/city.js';
import { buildDepth, depthCues } from './films/depth.js';
import { FINGERPRINT_CUES, buildFingerprint } from './films/fingerprint.js';
import { FRONTPAGE_CUES, buildFrontPage } from './films/frontpage.js';
import { ONETAKE_CUES, buildOneTake } from './films/onetake.js';
import { PEN_CUES, buildPen } from './films/pen.js';
import { REWRITE_CUES, buildRewrite } from './films/rewrite.js';
import { KIND_LABEL, type CueTime } from './films/shell.js';
import { DEFAULT_THEME, STYLES, luminance, type SceneStyle, type StyleChoice, type Theme } from './theme.js';

export const SCENE_DURATION_MS = 20000;
// When each of the five beats starts (ms). Captions use the same cuts.
export const BEAT_CUTS = [0, 4175, 8175, 13175, 16675] as const;

type FilmStyle = 'rewrite' | 'city' | 'fingerprint' | 'frontpage' | 'onetake' | 'pen' | 'depth';
type FilmBuilder = (a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }) => string;
const FILMS: Record<FilmStyle, FilmBuilder> = {
  rewrite: buildRewrite,
  city: buildCity,
  fingerprint: buildFingerprint,
  frontpage: buildFrontPage,
  onetake: buildOneTake,
  pen: buildPen,
  depth: buildDepth,
};

// When each caption's beat is on screen. The looks cut at BEAT_CUTS; each film shows the
// same facts in its own order and time, and lists only the ones it shows.
export function cueTimes(style: SceneStyle, a: Analysis): CueTime[] {
  switch (style) {
    case 'rewrite': return REWRITE_CUES;
    case 'city': return CITY_CUES;
    case 'fingerprint': return FINGERPRINT_CUES;
    case 'frontpage': return FRONTPAGE_CUES;
    case 'onetake': return ONETAKE_CUES;
    case 'pen': return PEN_CUES;
    case 'depth': return depthCues(a);
    default: return BEAT_CUTS.map((ms, beat): CueTime => [beat, ms]);
  }
}

const CHAPTERS = ['WHAT', 'SIZE', 'CHANGE', 'FILES', 'WHY'];

// Beat 3's heading says what kind of change the viewer is looking at.
export const CHANGE_TITLES: Record<TemplateKind, string> = {
  feature: 'The new code',
  fix: 'The fix',
  refactor: 'The refactor',
  docs: 'The docs change',
  release: 'The release',
};

const SYSTEM_FONT = '-apple-system, "Segoe UI Variable Display", "Segoe UI", system-ui, Roboto, sans-serif';
const MONO_FONT = 'ui-monospace, "Cascadia Code", "SF Mono", Consolas, monospace';

// The headline face each look uses when the theme names no font.
const DISPLAY_FONT: Record<Exclude<SceneStyle, FilmStyle>, string> = {
  cinematic: SYSTEM_FONT,
  editorial: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  terminal: MONO_FONT,
  poster: '"Segoe UI Variable Display", "Segoe UI Black", "Arial Black", system-ui, sans-serif',
};

// Long titles and reasons would take seconds to type out word by word; past
// this many words the rest arrive together.
const MAX_WORD_STAGGER = 16;
const MAX_LINE_STAGGER = 14;

// FNV-1a: a stable 32-bit seed, so a repo or PR always gets the same variation.
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// --style beats the theme's style, which beats the default. 'auto' maps the
// repo name to a look, so one repo keeps its identity across every PR.
export function resolveStyle(repoFull: string, cli?: StyleChoice, theme?: StyleChoice | null): SceneStyle {
  const choice = cli ?? theme ?? 'cinematic';
  if (choice !== 'auto') return choice;
  return STYLES[hash(repoFull.toLowerCase()) % STYLES.length];
}

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function num(n: number): string {
  return n.toLocaleString('en-US');
}

// Masked word reveal: each word enters inside its own clipping box.
function words(text: string, startMs: number, stepMs: number): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map(
      (w, i) =>
        `<span class="mask"><span data-a="word" data-d="${startMs + Math.min(i, MAX_WORD_STAGGER) * stepMs}">${esc(w)}</span></span>`
    )
    .join(' ');
}

function sectionTitle(n: number, text: string): string {
  return `<div class="section-title" data-a="rise" data-d="100"><b>0${n}</b><span>${text}</span></div>`;
}

function codeColumn(lines: string[], changed: boolean[], side: 'rm' | 'ad', startMs: number): string {
  if (!lines.length) return '<div class="ln ctx"><span class="gut"></span>&nbsp;</div>';
  const mark = side === 'rm' ? '-' : '+';
  return lines
    .map((l, i) => {
      const hit = changed[i];
      return `<div class="ln ${hit ? side : 'ctx'}" data-a="slide" data-d="${startMs + Math.min(i, MAX_LINE_STAGGER) * 45}"><span class="gut">${hit ? mark : ''}</span><span class="src">${esc(l) || '&nbsp;'}</span></div>`;
    })
    .join('');
}

function hunkBlock(h: Hunk | null): string {
  if (!h) {
    return `<div class="hunk-empty" data-a="rise" data-d="300">This change has no inline diff to show
      (binary or very large files).</div>`;
  }
  const { color } = langForFile(h.file);
  return `
    <div class="panel" data-a="rise" data-d="250">
      <div class="panel-head">
        <span class="dot" style="background:${color}"></span>
        <span class="mono panel-file">${esc(h.file)}</span>
        <span class="mono panel-stat"><span class="plus">+${h.addedCount}</span>
          <span class="minus">&minus;${h.removedCount}</span></span>
      </div>
      <div class="hunk-cols">
        <div class="hunk-col">
          <div class="hunk-tag rm-tag">Before</div>
          <div class="code">${codeColumn(h.before, h.beforeChanged, 'rm', 550)}</div>
        </div>
        <div class="hunk-col">
          <div class="hunk-tag ad-tag">After</div>
          <div class="code">${codeColumn(h.after, h.afterChanged, 'ad', 850)}</div>
        </div>
      </div>
    </div>`;
}

function langBar(a: Analysis): string {
  const segs = a.languages
    .map((l) => `<span class="lang-seg" style="flex:${l.fraction};background:${l.color}"></span>`)
    .join('');
  const legend = a.languages
    .map(
      (l, i) =>
        `<span class="legend-item" data-a="rise" data-d="${1300 + i * 90}"><span class="dot" style="background:${l.color}"></span>${esc(
          l.language
        )}<span class="legend-pct">${Math.round(l.fraction * 100)}%</span></span>`
    )
    .join('');
  return `<div class="lang-bar" data-a="wipe" data-d="1000">${segs}</div><div class="legend">${legend}</div>`;
}

// Chips under the diffstat: what the PR adds, changes or removes, tests and
// breaking changes. Nothing is drawn when there is nothing to say.
function highlightsRow(a: Analysis): string {
  const chips = a.highlights ?? [];
  if (!chips.length) return '';
  return `<div class="chips highlights">${chips
    .map(
      (c, i) =>
        `<div class="chip hl${c === 'Breaking change' ? ' hl-break' : ''}" data-a="rise" data-d="${1650 + i * 110}"><span class="mono">${esc(c)}</span></div>`
    )
    .join('')}</div>`;
}

function statCell(value: string, caption: string, cls: string, delay: number): string {
  return `<div class="stat">
    <div class="stat-num ${cls}"><span class="mask"><span data-a="word" data-d="${delay}">${value}</span></span></div>
    <div class="stat-cap" data-a="rise" data-d="${delay + 180}">${caption}</div>
  </div>`;
}

function filesList(a: Analysis): string {
  const max = Math.max(1, ...a.topFiles.map((f) => f.additions + f.deletions));
  return a.topFiles
    .map((f, i) => {
      const { color } = langForFile(f.filename);
      const total = f.additions + f.deletions;
      const addPct = total ? (f.additions / total) * 100 : 0;
      const d = 300 + i * 110;
      return `<li class="file-row" data-a="slide" data-d="${d}">
        <span class="file-idx mono">${String(i + 1).padStart(2, '0')}</span>
        <span class="dot" style="background:${color}"></span>
        <span class="file-path mono">${esc(f.filename)}</span>
        <span class="file-bar-track"><span class="file-bar" data-a="wipe" data-d="${d + 250}" style="width:${(total / max) * 100}%">
          <span class="fb-add" style="width:${addPct}%"></span><span class="fb-rm"></span></span></span>
        <span class="file-stat mono"><span class="plus">+${num(f.additions)}</span> <span class="minus">&minus;${num(f.deletions)}</span></span>
      </li>`;
    })
    .join('');
}

const CURSOR = '<span class="cursor"></span>';

export function buildScene(
  a: Analysis,
  opts: {
    width: number;
    height: number;
    durationMs?: number;
    theme?: Theme;
    style?: SceneStyle;
  } = { width: 1920, height: 1080 }
): string {
  const theme = opts.theme ?? DEFAULT_THEME;
  const style = opts.style ?? 'cinematic';
  const film = FILMS[style as FilmStyle];
  if (film) return film(a, { width: opts.width, height: opts.height, durationMs: opts.durationMs ?? SCENE_DURATION_MS, theme });
  const label = KIND_LABEL[a.template];
  const font = style === 'terminal' ? MONO_FONT : theme.font ? `${theme.font}, ${SYSTEM_FONT}` : SYSTEM_FONT;
  const look = style as Exclude<SceneStyle, FilmStyle>;
  const display = theme.font ? `${theme.font}, ${DISPLAY_FONT[look]}` : DISPLAY_FONT[look];
  const duration = opts.durationMs ?? SCENE_DURATION_MS;
  const seed = hash(`${a.repoFull}#${a.ref.number}`);
  const stateBadge = a.merged ? 'merged' : a.state;
  // A black vignette reads as depth on a dark ground and as dirt on a light one.
  const vignette = luminance(theme.background) > 0.4 ? 0.1 : 0.42;
  const avatar = a.authorAvatar ? `<img class="avatar" src="${esc(a.authorAvatar)}" alt="" />` : '';
  const titleWords = a.whatSentence.split(/\s+/).filter(Boolean).length;
  const chipsAt = 450 + Math.min(titleWords, MAX_WORD_STAGGER) * 60 + 250;
  const whyWords = a.why.split(/\s+/).filter(Boolean).length;
  // A short reason ("Closes #878") at body size leaves the frame empty; size it like a headline.
  const whyClass = a.why.length <= 28 ? 'why-text why-short' : 'why-text';
  const titleClass = a.whatSentence.length > 60 ? 'long' : '';
  const whyFootAt = 450 + Math.min(whyWords, MAX_WORD_STAGGER) * 50 + 300;
  const bignum = (n: number) => `<div class="bignum">0${n}</div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ShipReel - ${esc(a.repoFull)} #${a.ref.number}</title>
<style>
  :root { --accent: ${theme.accent[a.template]}; --w: ${opts.width}px; --h: ${opts.height}px;
    --bg: ${theme.background}; --surface: ${theme.surface}; --border: ${theme.border};
    --text: ${theme.text}; --muted: ${theme.muted}; --added: ${theme.added}; --removed: ${theme.removed};
    --mono: ${MONO_FONT}; --display: ${display}; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: var(--w); height: var(--h); background: var(--bg); overflow: hidden; }
  body { font-family: ${font}; color: var(--text); -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision; font-feature-settings: "tnum" 1, "ss01" 1; }
  .mono { font-family: var(--mono); }
  .stage { position: relative; width: var(--w); height: var(--h); overflow: hidden; background: var(--bg); }

  /* background: two slow light sources and a fading dot grid */
  .glow { position: absolute; width: 1500px; height: 1500px; border-radius: 50%; left: 0; top: 0;
    will-change: transform; pointer-events: none; }
  .g1 { background: radial-gradient(closest-side, color-mix(in srgb, var(--accent) 22%, transparent), transparent); }
  .g2 { background: radial-gradient(closest-side, color-mix(in srgb, var(--surface) 90%, transparent), transparent); }
  .grid { position: absolute; inset: -60px;
    background-image: radial-gradient(color-mix(in srgb, var(--text) 10%, transparent) 1.2px, transparent 1.6px);
    background-size: 38px 38px;
    -webkit-mask-image: radial-gradient(ellipse 70% 60% at 50% 45%, #000 10%, transparent 75%);
    will-change: transform; }

  .beat { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
    padding: 0 10.5%; visibility: hidden; isolation: isolate; will-change: transform, opacity, filter;
    transform-origin: 50% 55%; }
  .mask { display: inline-block; overflow: hidden; vertical-align: top;
    padding: 0.06em 0 0.08em; margin: -0.06em 0 -0.08em; }
  .mask > span { display: inline-block; will-change: transform; }
  .bignum, .cursor, .scan { display: none; }

  .kicker { display: flex; align-items: center; gap: 22px; font-size: 24px; font-weight: 700;
    letter-spacing: 7px; color: var(--accent); margin-bottom: 34px; }
  .kick-line { width: 72px; height: 3px; background: var(--accent); border-radius: 2px; }
  h1 { font-family: var(--display); font-size: 86px; font-weight: 800; line-height: 1.06;
    letter-spacing: -2.4px; max-width: 94%; }
  .chips { display: flex; gap: 16px; margin-top: 52px; flex-wrap: wrap; }
  .chip { display: flex; align-items: center; gap: 12px; padding: 12px 24px 12px 20px; font-size: 26px;
    border-radius: 999px; border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
    background: color-mix(in srgb, var(--surface) 75%, transparent); }
  .chip .hash { color: var(--accent); }
  .avatar { width: 38px; height: 38px; border-radius: 50%; }

  .section-title { display: flex; align-items: center; gap: 18px; font-size: 22px; font-weight: 700;
    letter-spacing: 6px; color: var(--muted); text-transform: uppercase; margin-bottom: 38px; }
  .section-title b { color: var(--accent); font-weight: 700; }

  /* size */
  .stats { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; column-gap: 96px; }
  .stat-num { font-family: var(--display); font-size: 124px; font-weight: 800; letter-spacing: -4px; line-height: 1; }
  .stat-num.plus { color: var(--added); } .stat-num.minus { color: var(--removed); }
  .stat-cap { font-size: 24px; color: var(--muted); margin-top: 14px; letter-spacing: 1px; }
  .lang-bar { display: flex; gap: 4px; height: 14px; margin-top: 76px; width: 100%; }
  .lang-seg { height: 100%; border-radius: 4px; min-width: 6px; }
  .legend { display: flex; gap: 34px; margin-top: 26px; flex-wrap: wrap; font-size: 24px; }
  .legend-item { display: flex; align-items: center; gap: 12px; }
  .highlights { margin-top: 40px; }
  .chip.hl { font-size: 24px; padding: 10px 22px; }
  .chip.hl-break { border-color: var(--removed); color: var(--removed); }
  .legend-pct { color: var(--muted); font-family: var(--mono); font-size: 21px; }
  .dot { width: 14px; height: 14px; border-radius: 50%; display: inline-block; flex: none; }

  /* change */
  .panel { border-radius: 18px; overflow: hidden; border: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 70%, var(--bg)); color: var(--text);
    box-shadow: 0 40px 90px -30px rgba(0,0,0,0.55), 0 0 0 1px color-mix(in srgb, var(--text) 4%, transparent) inset; }
  .panel-head { display: flex; align-items: center; gap: 14px; padding: 18px 26px; font-size: 22px;
    border-bottom: 1px solid var(--border); background: color-mix(in srgb, var(--surface) 90%, var(--bg)); }
  .panel-file { color: var(--text); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .panel-stat { font-size: 20px; }
  .plus { color: var(--added); } .minus { color: var(--removed); }
  .hunk-cols { display: grid; grid-template-columns: 1fr 1fr; }
  .hunk-col + .hunk-col { border-left: 1px solid var(--border); }
  .hunk-tag { font-size: 17px; font-weight: 700; letter-spacing: 3px; padding: 14px 26px 6px;
    text-transform: uppercase; }
  .rm-tag { color: var(--removed); } .ad-tag { color: var(--added); }
  .code { font-family: var(--mono); font-size: 21px; line-height: 1.6; padding: 6px 0 20px; tab-size: 4; }
  .ln { display: flex; white-space: pre-wrap; word-break: break-word; padding-right: 22px; }
  .gut { flex: none; width: 46px; text-align: center; opacity: 0.9; }
  .src { flex: 1; }
  .ln.ctx { color: var(--muted); }
  .ln.rm { background: color-mix(in srgb, var(--removed) 13%, transparent); box-shadow: 3px 0 0 var(--removed) inset; }
  .ln.ad { background: color-mix(in srgb, var(--added) 13%, transparent); box-shadow: 3px 0 0 var(--added) inset; }
  .ln.rm .gut { color: var(--removed); } .ln.ad .gut { color: var(--added); }
  .hunk-empty { font-size: 34px; color: var(--muted); }

  /* files */
  .file-list { list-style: none; }
  .file-row { display: flex; align-items: center; gap: 20px; font-size: 30px; padding: 20px 4px;
    border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent); }
  .file-idx { color: var(--muted); font-size: 20px; width: 34px; }
  .file-path { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-bar-track { width: 260px; height: 10px; display: flex; flex: none; }
  .file-bar { display: flex; height: 100%; border-radius: 5px; overflow: hidden; min-width: 8px; }
  .fb-add { background: var(--added); height: 100%; } .fb-rm { background: var(--removed); flex: 1; height: 100%; }
  .file-stat { font-size: 24px; width: 210px; text-align: right; flex: none; }

  /* why */
  .why-text { font-family: var(--display); font-size: 64px; font-weight: 750; line-height: 1.14;
    letter-spacing: -1.4px; max-width: 90%; }
  .why-short { font-size: 132px; font-weight: 800; letter-spacing: -4px; line-height: 1.02; }
  .why-foot { display: flex; align-items: center; gap: 20px; margin-top: 56px; font-size: 28px; color: var(--muted); }
  .badge { background: var(--accent); color: var(--bg); font-weight: 800; border-radius: 999px;
    padding: 9px 22px; font-size: 22px; text-transform: uppercase; letter-spacing: 2px; }

  /* overlay chrome */
  .hud { position: absolute; z-index: 20; font-family: var(--mono); font-size: 19px; color: var(--muted); letter-spacing: 2px; }
  .hud-tl { left: 64px; top: 54px; }
  .hud-tr { right: 64px; top: 54px; display: flex; gap: 14px; }
  .hud-tr .chap-num { color: var(--text); }
  .hud-tr .chap-name { color: var(--accent); min-width: 110px; text-align: right; }
  .segs { position: absolute; z-index: 20; left: 64px; bottom: 58px; display: flex; gap: 8px; }
  .seg { width: 64px; height: 3px; border-radius: 2px; overflow: hidden;
    background: color-mix(in srgb, var(--text) 14%, transparent); }
  .seg i { display: block; height: 100%; width: 0; background: var(--accent); }
  .brand { position: absolute; z-index: 20; right: 64px; bottom: 48px; font-size: 20px; color: var(--muted);
    letter-spacing: 5px; font-weight: 700; opacity: 0.7; }
  .vignette { position: absolute; z-index: 21; inset: 0; pointer-events: none;
    background: radial-gradient(ellipse 95% 90% at 50% 45%, transparent 35%,
      rgba(0,0,0,${(vignette * 0.3).toFixed(3)}) 65%, rgba(0,0,0,${(vignette * 0.75).toFixed(3)}) 90%, rgba(0,0,0,${vignette}) 115%); }
  /* grain hides gradient banding after h264 and gives the frame a filmed texture */
  .grain { position: absolute; z-index: 22; inset: -128px; pointer-events: none; opacity: 0.07; mix-blend-mode: soft-light;
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.4 -0.2'/></filter><rect width='256' height='256' filter='url(%23n)'/></svg>");
    background-size: 256px 256px; }

  /* ---------- editorial: a magazine spread. Serif display, hairline rules,
     a giant outlined chapter numeral, beats wiped away left to right. ---------- */
  .s-editorial .glow, .s-editorial .grid { display: none; }
  .s-editorial h1 { font-weight: 600; letter-spacing: -1.5px; font-size: 94px; line-height: 1.04; }
  .s-editorial .why-text { font-weight: 600; letter-spacing: -1px; font-style: italic; }
  .s-editorial .why-short { font-style: normal; }
  .s-editorial .stat-num { font-weight: 500; letter-spacing: -2px; }
  .s-editorial .kick-line { height: 1px; width: 140px; }
  .s-editorial .kicker { font-size: 20px; letter-spacing: 9px; font-weight: 600; }
  .s-editorial .section-title { border-top: 1px solid var(--border); padding-top: 20px; width: 100%;
    letter-spacing: 7px; font-size: 19px; }
  .s-editorial .chip { border-radius: 3px; background: transparent; }
  .s-editorial .panel { border-radius: 3px; box-shadow: none; }
  .s-editorial .badge { border-radius: 3px; }
  .s-editorial .lang-seg, .s-editorial .file-bar { border-radius: 0; }
  .s-editorial .lang-bar { height: 6px; }
  .s-editorial .bignum { display: block; position: absolute; right: 5%; top: 50%; z-index: -1;
    font-family: var(--display); font-size: 600px; font-weight: 500; line-height: 0.8; color: transparent;
    -webkit-text-stroke: 2px color-mix(in srgb, var(--text) 13%, transparent); will-change: transform; }
  .s-editorial .vignette { opacity: 0.5; }

  /* ---------- terminal: a session log. Monospace, typed-in reveals, a
     blinking block cursor, scanlines, hard glitch cuts between beats. ---------- */
  .s-terminal .glow.g2, .s-terminal .grid { display: none; }
  .s-terminal .g1 { opacity: 0.45; }
  .s-terminal h1 { font-size: 66px; font-weight: 700; letter-spacing: 0; line-height: 1.2;
    text-shadow: 0 0 22px color-mix(in srgb, var(--text) 22%, transparent); }
  .s-terminal .why-text { font-size: 58px; font-weight: 700; letter-spacing: 0; line-height: 1.22; }
  .s-terminal .why-short { font-size: 112px; }
  .s-terminal .stat-num { font-weight: 700; letter-spacing: -2px; font-size: 112px; }
  .s-terminal .kick-line { display: none; }
  .s-terminal .kicker { letter-spacing: 3px; }
  .s-terminal .kicker .mask > span::before { content: "[ "; } .s-terminal .kicker .mask > span::after { content: " ]"; }
  .s-terminal .section-title { text-transform: lowercase; letter-spacing: 1px; font-size: 28px; color: var(--text); }
  .s-terminal .section-title b { display: none; }
  .s-terminal .section-title span::before { content: "$ shipreel --"; color: var(--accent); }
  .s-terminal .cursor { display: inline-block; width: 0.55em; height: 0.92em; margin-left: 0.18em;
    background: var(--accent); vertical-align: -0.1em; }
  .s-terminal .chip, .s-terminal .panel, .s-terminal .badge, .s-terminal .lang-seg, .s-terminal .file-bar,
    .s-terminal .seg { border-radius: 0; }
  .s-terminal .chip { border-style: dashed; background: transparent; }
  .s-terminal .panel { box-shadow: none; }
  .s-terminal .badge::before { content: "["; } .s-terminal .badge::after { content: "]"; }
  .s-terminal .scan { display: block; position: absolute; z-index: 21; inset: 0; pointer-events: none;
    background: repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0 1px, transparent 1px 4px); }

  /* ---------- poster: Swiss poster. Heavy uppercase, full-bleed accent
     panels that sweep over the previous beat, a solid giant numeral. ---------- */
  .s-poster .glow, .s-poster .grid { display: none; }
  .s-poster .beat { background: var(--bg); }
  .s-poster .beat.on-accent { background: var(--accent); color: var(--bg); }
  .s-poster h1 { font-size: 118px; font-weight: 900; text-transform: uppercase; letter-spacing: -3px;
    line-height: 0.96; max-width: 88%; }
  .s-poster h1.long { font-size: 92px; }
  .s-poster .why-text { font-size: 80px; font-weight: 900; text-transform: uppercase; letter-spacing: -2px; line-height: 1; }
  .s-poster .why-short { font-size: 176px; letter-spacing: -6px; }
  .s-poster .stat-num { font-weight: 900; font-size: 150px; letter-spacing: -6px; }
  .s-poster .on-accent .kicker, .s-poster .on-accent .why-foot, .s-poster .on-accent .section-title,
    .s-poster .on-accent .section-title b { color: var(--bg); }
  .s-poster .on-accent .kick-line { background: var(--bg); }
  .s-poster .on-accent .chip { background: transparent; border-color: var(--bg); color: var(--bg); }
  .s-poster .on-accent .chip .hash { color: var(--bg); }
  .s-poster .on-accent .badge { background: var(--bg); color: var(--accent); }
  .s-poster .section-title { font-size: 26px; font-weight: 900; letter-spacing: 4px; color: var(--text); }
  .s-poster .chip, .s-poster .badge { border-radius: 0; }
  .s-poster .chip { border-width: 2px; font-weight: 700; }
  .s-poster .panel { border-radius: 0; border-width: 2px; }
  .s-poster .kick-line { height: 6px; width: 96px; border-radius: 0; }
  .s-poster.hud-inverse .hud, .s-poster.hud-inverse .hud-tr .chap-num, .s-poster.hud-inverse .hud-tr .chap-name,
    .s-poster.hud-inverse .brand { color: var(--bg); }
  .s-poster.hud-inverse .seg { background: color-mix(in srgb, var(--bg) 25%, transparent); }
  .s-poster.hud-inverse .seg i { background: var(--bg); }
  .sweep { display: none; position: absolute; z-index: 19; top: 0; bottom: 0; width: 26px; margin-left: -13px;
    background: var(--accent); will-change: transform; }
  .s-poster .sweep.on { display: block; }
  .sweep.alt { background: var(--text); }
  .s-poster .bignum { display: block; position: absolute; right: -1.5%; bottom: -12%; z-index: -1;
    font-family: var(--display); font-size: 560px; font-weight: 900; line-height: 1; letter-spacing: -30px;
    color: color-mix(in srgb, currentColor 9%, transparent); will-change: transform; }
</style>
</head>
<body class="s-${style}">
<div class="stage">
  <div class="glow g1"></div>
  <div class="glow g2"></div>
  <div class="grid"></div>

  <section class="beat on-accent" data-beat="0">
    ${bignum(1)}
    <div class="kicker"><span class="kick-line" data-a="wipe" data-d="150"></span><span class="mask"><span data-a="word" data-d="250">${label}</span></span></div>
    <h1 class="${titleClass}">${words(a.whatSentence, 450, 60)}${CURSOR}</h1>
    <div class="chips">
      <div class="chip mono" data-a="rise" data-d="${chipsAt}">${esc(a.repoFull)}<span class="hash">#${a.ref.number}</span></div>
      <div class="chip" data-a="rise" data-d="${chipsAt + 110}">${avatar}<span>@${esc(a.author)}</span></div>
    </div>
  </section>

  <section class="beat" data-beat="1">
    ${bignum(2)}
    ${sectionTitle(2, 'Size of the change')}
    <div class="stats">
      ${statCell(`+${num(a.additions)}`, 'lines added', 'plus', 250)}
      ${statCell(`&minus;${num(a.deletions)}`, 'lines removed', 'minus', 380)}
      ${statCell(num(a.changedFiles), a.changedFiles === 1 ? 'file' : 'files', '', 510)}
      ${statCell(num(a.commitCount), a.commitCount === 1 ? 'commit' : 'commits', '', 640)}
    </div>
    ${langBar(a)}
    ${highlightsRow(a)}
  </section>

  <section class="beat" data-beat="2">
    ${bignum(3)}
    ${sectionTitle(3, CHANGE_TITLES[a.template])}
    ${hunkBlock(a.signatureHunk)}
  </section>

  <section class="beat" data-beat="3">
    ${bignum(4)}
    ${sectionTitle(4, 'Key files')}
    <ul class="file-list">${filesList(a)}</ul>
  </section>

  <section class="beat on-accent" data-beat="4">
    ${bignum(5)}
    ${sectionTitle(5, 'Why')}
    <div class="${whyClass}">${words(a.why, 450, 50)}${CURSOR}</div>
    <div class="why-foot" data-a="rise" data-d="${whyFootAt}"><span class="badge">${esc(stateBadge)}</span>
      <span class="mono">${esc(a.repoFull)} #${a.ref.number}</span><span>by @${esc(a.author)}</span></div>
  </section>

  <div class="sweep"></div>
  <div class="hud hud-tl">${esc(a.repoFull)}</div>
  <div class="hud hud-tr"><span class="chap-num">01</span><span>/ 05</span><span class="chap-name">${CHAPTERS[0]}</span></div>
  <div class="segs"><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div></div>
  <div class="brand">${esc(theme.wordmark)}</div>
  <div class="scan"></div>
  <div class="vignette"></div>
  <div class="grain"></div>
</div>

<script>
(function () {
  var DURATION = ${duration};
  var STYLE = ${JSON.stringify(style)};
  var SEED = ${seed};
  var CHAPTERS = ${JSON.stringify(CHAPTERS)};

  // How each look moves between beats.
  //   overlap: ms the incoming beat starts before the outgoing one ends
  //   enter:   'cover' sweeps the new beat over the old one, else elements build alone
  //   exit:    'blur' dissolve, 'wipe' left-to-right erase, 'glitch' hard cut, 'hold' stay under the cover
  //   push:    slow camera push-in over a beat
  var LOOKS = {
    cinematic: { overlap: 250, enter: 'none', exit: 'blur', exitMs: 520, push: 0.028 },
    editorial: { overlap: 300, enter: 'none', exit: 'wipe', exitMs: 620, push: 0.012 },
    terminal: { overlap: 0, enter: 'none', exit: 'glitch', exitMs: 200, push: 0 },
    poster: { overlap: 650, enter: 'cover', exit: 'hold', exitMs: 0, push: 0.018 }
  };
  var LOOK = LOOKS[STYLE];

  // Cut points between beats; each window widens by half the overlap on each side.
  var CUTS = ${JSON.stringify(BEAT_CUTS)}.concat([DURATION]);
  var WINDOWS = [];
  for (var w = 0; w < 5; w++) {
    WINDOWS.push([w === 0 ? 0 : CUTS[w] - LOOK.overlap / 2, w === 4 ? DURATION : CUTS[w + 1] + LOOK.overlap / 2]);
  }

  // A small seeded generator: the same PR always varies the same way.
  function rand(i) { var x = Math.sin(SEED * 0.0001 + i * 12.9898) * 43758.5453; return x - Math.floor(x); }

  var DUR = { rise: 780, word: 760, slide: 560, wipe: 900 };
  if (STYLE === 'editorial') DUR = { rise: 900, word: 1000, slide: 700, wipe: 1100 };
  if (STYLE === 'poster') DUR = { rise: 700, word: 640, slide: 560, wipe: 700 };

  var beats = [].slice.call(document.querySelectorAll('.beat'));
  var anims = [].slice.call(document.querySelectorAll('[data-a]')).map(function (el) {
    return { el: el, a: el.getAttribute('data-a'), d: +el.getAttribute('data-d') || 0,
      beat: +el.closest('.beat').getAttribute('data-beat') };
  });
  var bignums = beats.map(function (b) { return b.querySelector('.bignum'); });
  var cursors = [].slice.call(document.querySelectorAll('.cursor'));
  var segs = [].slice.call(document.querySelectorAll('.seg i'));
  var chapNum = document.querySelector('.chap-num');
  var chapName = document.querySelector('.chap-name');
  var g1 = document.querySelector('.g1'), g2 = document.querySelector('.g2');
  var grid = document.querySelector('.grid'), grain = document.querySelector('.grain');
  var sweep = document.querySelector('.sweep'), body = document.body;
  var onAccent = beats.map(function (b) { return b.classList.contains('on-accent'); });
  var W = ${opts.width};
  var coverFromLeft = beats.map(function (_, i) { return rand(i + 1) < 0.5; });
  var glowX = -700 + rand(7) * 700, glowY = -800 + rand(8) * 500, phase = rand(9) * 6.28;
  var numShift = beats.map(function (_, i) { return (rand(i + 20) - 0.5) * 160; });

  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function outCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function outQuint(x) { return 1 - Math.pow(1 - x, 5); }
  function outExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  function outBack(x) { var c1 = 1.25, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  function inOutSine(x) { return -(Math.cos(Math.PI * x) - 1) / 2; }
  function inOutCubic(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function inCubic(x) { return x * x * x; }

  function cinematic(o, p, s) {
    if (o.a === 'rise') {
      var e = outQuint(p);
      s.opacity = e; s.transform = 'translateY(' + (1 - e) * 38 + 'px)';
      s.filter = e > 0.995 ? 'none' : 'blur(' + (1 - e) * 10 + 'px)';
    } else if (o.a === 'word') {
      var w = outExpo(p);
      s.transform = 'translateY(' + (1 - w) * 108 + '%)'; s.opacity = Math.min(1, p * 2.5);
    } else if (o.a === 'slide') {
      var l = outQuint(p);
      s.opacity = l; s.transform = 'translateX(' + (1 - l) * -18 + 'px)';
    } else {
      s.clipPath = 'inset(0 ' + (1 - outExpo(p)) * 100 + '% 0 0)';
    }
  }

  function editorial(o, p, s) {
    var e = outCubic(p);
    if (o.a === 'word') {
      s.transform = 'translateY(' + (1 - e) * 55 + '%)'; s.opacity = e;
    } else if (o.a === 'rise') {
      s.opacity = e; s.transform = 'translateY(' + (1 - e) * 16 + 'px)';
    } else if (o.a === 'slide') {
      s.opacity = e; s.transform = 'translateX(' + (1 - e) * -10 + 'px)';
    } else {
      s.clipPath = 'inset(0 ' + (1 - inOutCubic(p)) * 100 + '% 0 0)';
    }
  }

  // Terminal output does not ease: it is either printed or not.
  function terminal(o, p, s) {
    if (o.a === 'wipe') {
      s.clipPath = 'inset(0 ' + (1 - Math.floor(p * 16) / 16) * 100 + '% 0 0)';
    } else {
      s.opacity = p > 0 ? 1 : 0; s.transform = 'none';
    }
  }

  function poster(o, p, s) {
    if (o.a === 'word') {
      s.transform = 'translateY(' + (1 - outBack(p)) * 105 + '%)'; s.opacity = p > 0 ? 1 : 0;
    } else if (o.a === 'rise') {
      s.opacity = clamp(p * 3); s.transform = 'translateY(' + (1 - outBack(p)) * 60 + 'px)';
    } else if (o.a === 'slide') {
      s.opacity = clamp(p * 3); s.transform = 'translateX(' + (1 - outBack(p)) * -48 + 'px)';
    } else {
      s.clipPath = 'inset(0 ' + (1 - outExpo(p)) * 100 + '% 0 0)';
    }
  }

  var MOVE = { cinematic: cinematic, editorial: editorial, terminal: terminal, poster: poster }[STYLE];

  function beatFrame(i, t) {
    var w = WINDOWS[i], b = beats[i].style, len = w[1] - w[0], lt = t - w[0];
    var last = i === beats.length - 1;
    var push = 1 + LOOK.push * inOutSine(clamp(lt / len));
    var q = last || !LOOK.exitMs ? 0 : clamp((t - (w[1] - LOOK.exitMs)) / LOOK.exitMs);
    var tf = 'scale(' + push + ')', op = 1, filter = 'none', clip = 'none';
    if (LOOK.exit === 'blur' && q > 0) {
      var e = inCubic(q);
      op = 1 - e; filter = 'blur(' + e * 14 + 'px)';
      tf = 'translateY(' + -e * 34 + 'px) scale(' + push * (1 - 0.025 * e) + ')';
    } else if (LOOK.exit === 'wipe' && q > 0) {
      clip = 'inset(0 0 0 ' + inOutCubic(q) * 100 + '%)';
    } else if (LOOK.exit === 'glitch' && q > 0) {
      var step = Math.min(3, Math.floor(q * 4));
      tf = 'translateX(' + [14, -22, 9, -30][step] + 'px) skewX(' + (step % 2 ? -3 : 2) + 'deg)';
      op = step >= 3 ? 0 : step === 2 ? 0.45 : 1;
    }
    if (LOOK.enter === 'cover' && i > 0) {
      var c = inOutCubic(clamp(lt / LOOK.overlap));
      if (c < 1) clip = coverFromLeft[i] ? 'inset(0 ' + (1 - c) * 100 + '% 0 0)' : 'inset(0 0 0 ' + (1 - c) * 100 + '%)';
    }
    b.visibility = 'visible'; b.zIndex = i + 1;
    b.opacity = op; b.filter = filter; b.clipPath = clip; b.transform = tf;
    var n = bignums[i];
    if (n) {
      n.style.transform = STYLE === 'editorial'
        ? 'translate(' + (numShift[i] - lt * 0.02) + 'px, -50%)'
        : 'translate(' + (numShift[i] * 0.5 - lt * 0.012) + 'px, 0)';
    }
  }

  function seek(t) {
    t = Math.max(0, Math.min(DURATION, t));
    var current = 0, edge = -1, edgeAlt = false;
    for (var i = 0; i < beats.length; i++) {
      var w = WINDOWS[i];
      if (t < w[0] || t > w[1]) { beats[i].style.visibility = 'hidden'; continue; }
      current = i;
      beatFrame(i, t);
      if (LOOK.enter === 'cover' && i > 0) {
        var c = inOutCubic(clamp((t - w[0]) / LOOK.overlap));
        // the band leads the cover; on an accent beat it takes the text colour so it still reads
        if (c > 0 && c < 1) { edge = coverFromLeft[i] ? c * W : (1 - c) * W; edgeAlt = onAccent[i] || onAccent[i - 1]; }
      }
    }
    sweep.classList.toggle('on', edge >= 0);
    sweep.classList.toggle('alt', edgeAlt);
    if (edge >= 0) sweep.style.transform = 'translateX(' + edge + 'px)';
    body.classList.toggle('hud-inverse', onAccent[current]);
    for (var k = 0; k < anims.length; k++) {
      var o = anims[k], win = WINDOWS[o.beat];
      if (t < win[0] || t > win[1]) continue;
      MOVE(o, clamp((t - win[0] - o.d) / DUR[o.a]), o.el.style);
    }
    for (var s = 0; s < segs.length; s++) {
      var sw = WINDOWS[s];
      segs[s].style.width = clamp((t - sw[0]) / (sw[1] - sw[0])) * 100 + '%';
    }
    if (chapNum.textContent !== '0' + (current + 1)) {
      chapNum.textContent = '0' + (current + 1);
      chapName.textContent = CHAPTERS[current];
    }
    for (var c = 0; c < cursors.length; c++) {
      // opacity, not visibility: a visible child would show through its hidden beat
      cursors[c].style.opacity = Math.floor(t / 530) % 2 ? 0 : 1;
    }
    var u = t / 1000;
    g1.style.transform = 'translate(' + (glowX + Math.sin(u * 0.35 + phase) * 160) + 'px,' + (glowY + Math.cos(u * 0.27 + phase) * 110) + 'px)';
    g2.style.transform = 'translate(' + (900 + Math.cos(u * 0.22 + phase) * 180) + 'px,' + (120 + Math.sin(u * 0.31) * 120) + 'px)';
    grid.style.transform = 'translate(' + (-(u * 6) % 38) + 'px,' + (-(u * 3) % 38) + 'px)';
    if (grain) {
      // grain jumps at 24 steps a second, like film, whatever the output frame rate
      var f = Math.floor(u * 24);
      grain.style.transform = 'translate(' + ((f * 73) % 128) + 'px,' + ((f * 151) % 128) + 'px)';
    }
  }

  window.__seek = seek;        // deterministic frame hook (used by the renderer)
  window.__duration = DURATION;
  seek(0);

  // Auto-play loop for human preview (disabled when the renderer drives seek).
  if (!window.__manual) {
    var start = null;
    function tick(now) {
      if (start === null) start = now;
      seek((now - start) % (DURATION + 800));
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
})();
</script>
</body>
</html>`;
}
