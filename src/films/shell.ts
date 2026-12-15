// The page every film shares: a 1920x1080 design stage fitted into the output
// size, a palette, grain, the wordmark, and the deterministic seek contract.
// Films draw from a seek(t) that is a pure function of t, authored on a 20s clock.
import type { Analysis, Hunk, TemplateKind } from '../types.js';
import { DEFAULT_THEME, luminance, type Theme } from '../theme.js';

export const FILM_CLOCK_MS = 20000;
export const DESIGN_W = 1920;
export const DESIGN_H = 1080;

const SYSTEM = '"Segoe UI Variable Display", -apple-system, "Segoe UI", system-ui, Roboto, sans-serif';
export const MONO = '"JetBrains Mono", "Cascadia Code", "SF Mono", ui-monospace, Consolas, monospace';

// The films were designed on near-black with one neon accent. A theme key left at
// GitHub's default takes the film's own colour; a key a brand theme sets wins.
const FILM_PALETTE = {
  background: '#050507',
  text: '#f2f2f5',
  muted: '#8a8a96',
  added: '#ff2e88',
  removed: '#ff5468',
  accent: '#ff2e88',
};

export interface Palette {
  bg: string;
  text: string;
  muted: string;
  add: string;
  del: string;
  accent: string;
  light: boolean; // additive glow washes out on a light ground, so films switch blend mode
}

export function palette(theme: Theme, kind: TemplateKind): Palette {
  const pick = (k: 'background' | 'text' | 'muted' | 'added' | 'removed') =>
    theme[k].toLowerCase() === DEFAULT_THEME[k].toLowerCase() ? FILM_PALETTE[k] : theme[k];
  const accent = theme.accent[kind].toLowerCase() === DEFAULT_THEME.accent[kind].toLowerCase()
    ? FILM_PALETTE.accent
    : theme.accent[kind];
  const bg = pick('background');
  return { bg, text: pick('text'), muted: pick('muted'), add: pick('added'), del: pick('removed'), accent, light: luminance(bg) > 0.4 };
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// PR text reaches a <script> block as JSON; escaping "<" keeps "</script>" in a title inert.
export function scriptJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => (c === '\u2028' ? '\\u2028' : '\\u2029'));
}

export function seedOf(a: Analysis): number {
  let h = 0x811c9dc5;
  const s = `${a.repoFull}#${a.ref.number}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx';
  text: string;
}

// One file patch split into hunks; tabs become two spaces so columns line up on canvas.
export function patchHunks(patch: string | undefined): DiffLine[][] {
  if (!patch) return [];
  const hunks: DiffLine[][] = [];
  let cur: DiffLine[] | null = null;
  for (const raw of patch.split('\n')) {
    if (raw.startsWith('@@')) {
      cur = [];
      hunks.push(cur);
      continue;
    }
    if (!cur || raw.startsWith('\\')) continue;
    const k = raw[0];
    const text = raw.slice(1).replace(/\t/g, '  ');
    cur.push({ kind: k === '+' ? 'add' : k === '-' ? 'del' : 'ctx', text });
  }
  return hunks;
}

// A caption cue for one of the five beats (0 WHAT, 1 SIZE, 2 CHANGE, 3 FILES, 4 WHY) and when
// the film shows it, on the 20s clock. Films list only the beats they show, in time order.
export type CueTime = [beat: number, ms: number];

export const KIND_LABEL: Record<TemplateKind, string> = {
  feature: 'NEW FEATURE',
  fix: 'BUG FIX',
  refactor: 'REFACTOR',
  docs: 'DOCS',
  release: 'RELEASE',
};

export function displayStack(theme: Theme): string {
  return theme.font ? `${theme.font}, ${SYSTEM}` : SYSTEM;
}

export interface HunkRow {
  text: string;
  on: boolean; // the changed line on this side of the hunk
}

// One side of the signature hunk cut to fit a code card: a window that starts just above the
// first changed line, and lines cut with an ellipsis rather than wrapped. A hunk that only
// removes has nothing to show on the after side, so it shows the before side.
export function hunkRows(h: Hunk, maxRows: number, maxChars: number): { side: 'after' | 'before'; rows: HunkRow[] } {
  const side = h.afterChanged.some(Boolean) ? 'after' : 'before';
  const lines = side === 'after' ? h.after : h.before;
  const changed = side === 'after' ? h.afterChanged : h.beforeChanged;
  const first = Math.max(0, changed.indexOf(true) - 2);
  const rows = lines.slice(first, first + maxRows).map((l, i) => {
    const text = l.replace(/\t/g, '  ');
    return { text: text.length > maxChars ? `${text.slice(0, maxChars - 1)}\u2026` : text, on: changed[first + i] };
  });
  return { side, rows };
}

export function stateWord(a: Analysis): string {
  return a.merged ? 'merged' : a.state;
}

export interface FilmPageOpts {
  a: Analysis;
  theme: Theme;
  style: string;
  width: number;
  height: number;
  durationMs: number;
  pal: Palette;
  data: unknown;
  js: string; // defines draw(t) on the 20s clock
  css?: string;
  body?: string; // DOM films put their stage here; canvas films leave it empty
  markAt?: number; // when the wordmark fades in, on the 20s clock
}

// A tall frame fits the 16:9 film into a band across the middle. The space above and below
// carries the PR as text, the way a landscape clip is reposted to a vertical feed, so a phone
// viewer reads what the film is about at a size that holds up. Wide and square frames have none.
const PORTRAIT_RATIO = 1.2;
const BAND_MIN = 0.12; // bands thinner than this share of the height stay empty

function portraitBands(o: FilmPageOpts, stageTop: number, stageBottom: number): { css: string; html: string } | null {
  if (o.height < o.width * PORTRAIT_RATIO || stageTop < o.height * BAND_MIN) return null;
  const a = o.a;
  const u = o.width / 1080; // band type is sized to the frame width
  const px = (n: number) => `${Math.round(n * u)}px`;
  const css = `
  .vband { position: absolute; left: 0; width: ${o.width}px; padding: 0 ${px(72)}; display: flex; flex-direction: column; gap: ${px(22)};
    background: ${o.pal.bg}; z-index: 30; }
  .vband > * { opacity: var(--o, 0); }
  .vtop { top: 0; height: ${stageTop}px; justify-content: flex-end; padding-bottom: ${px(56)}; }
  .vbot { top: ${stageBottom}px; height: ${o.height - stageBottom}px; justify-content: flex-start; padding-top: ${px(56)}; }
  .vkick { font: 700 ${px(26)} ${MONO}; letter-spacing: ${px(5)}; color: ${o.pal.accent}; text-transform: uppercase; }
  .vtitle { font-size: ${px(a.whatSentence.length > 70 ? 58 : 72)}; font-weight: 800; letter-spacing: -0.02em; line-height: 1.06;
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .vnum { font: 800 ${px(96)} ${MONO}; letter-spacing: -0.04em; line-height: 1; white-space: nowrap; }
  .vnum .p { color: ${o.pal.add}; } .vnum .m { color: ${o.pal.del}; }
  .vmeta { font: 500 ${px(26)} ${MONO}; color: ${o.pal.muted}; letter-spacing: ${px(2)}; }
  .vwhy { font-size: ${px(40)}; font-weight: 600; line-height: 1.25; color: ${o.pal.text};
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }`;
  const files = `${a.changedFiles} ${a.changedFiles === 1 ? 'FILE' : 'FILES'} &middot; ${a.commitCount} ${a.commitCount === 1 ? 'COMMIT' : 'COMMITS'} &middot; ${esc(stateWord(a).toUpperCase())}`;
  const html = `<div class="vband vtop"><div class="vkick">${esc(a.repoFull)} #${a.ref.number}</div><div class="vtitle">${esc(a.whatSentence)}</div></div>
<div class="vband vbot"><div class="vnum"><span class="p">+${a.additions}</span> <span class="m">&minus;${a.deletions}</span></div><div class="vmeta">${files}</div>${a.why ? `<div class="vwhy">${esc(a.why)}</div>` : ''}</div>`;
  return { css, html };
}

export function filmPage(o: FilmPageOpts): string {
  const k = Math.min(o.width / DESIGN_W, o.height / DESIGN_H);
  const ox = (o.width - DESIGN_W * k) / 2;
  const oy = (o.height - DESIGN_H * k) / 2;
  const bands = portraitBands(o, Math.floor(oy), Math.ceil(oy + DESIGN_H * k));
  const display = displayStack(o.theme);
  const rt = {
    W: DESIGN_W, H: DESIGN_H, VW: o.width, VH: o.height, K: k, OX: ox, OY: oy,
    CLOCK: FILM_CLOCK_MS, DUR: o.durationMs, SEED: seedOf(o.a), MARK: o.markAt ?? 17200,
    C: o.pal, FD: display, FM: MONO,
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ShipReel - ${esc(o.a.repoFull)} #${o.a.ref.number}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${o.width}px; height: ${o.height}px; overflow: hidden; background: ${o.pal.bg}; }
  body { font-family: ${display}; color: ${o.pal.text}; -webkit-font-smoothing: antialiased; }
  #cv { position: absolute; left: 0; top: 0; width: ${o.width}px; height: ${o.height}px; }
  .fit { position: absolute; left: ${ox}px; top: ${oy}px; width: ${DESIGN_W}px; height: ${DESIGN_H}px;
    transform: scale(${k}); transform-origin: 0 0; overflow: hidden; }
  .mark { position: absolute; right: ${Math.round(56 * k + ox)}px; bottom: ${Math.round(44 * k + oy)}px; font: 700 ${Math.round(18 * k)}px ${MONO};
    letter-spacing: ${(5 * k).toFixed(1)}px; color: ${o.pal.muted}; opacity: 0; z-index: 40; }
  .grain { position: absolute; inset: -128px; pointer-events: none; opacity: ${o.pal.light ? 0.04 : 0.06}; z-index: 50;
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='256' height='256' filter='url(%23n)'/></svg>"); }
  ${o.css ?? ''}${bands?.css ?? ''}
</style>
</head>
<body class="s-${o.style}">
${o.body ?? '<canvas id="cv"></canvas>'}
${bands?.html ?? ''}
<div class="mark">${esc(o.theme.wordmark)}</div>
<div class="grain"></div>
<script>
(function () {
  var RT = ${scriptJson(rt)}, DATA = ${scriptJson(o.data)};
  var W = RT.W, H = RT.H, K = RT.K, C = RT.C, FD = RT.FD, FM = RT.FM, SEED = RT.SEED;
  var DPR = window.devicePixelRatio || 1;
  var GLOW = C.light ? 'source-over' : 'lighter';
  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function ease(x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function outExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  function outCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function inCubic(x) { return x * x * x; }
  function outBack(x) { var c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  function prog(t, a, d) { return clamp((t - a) / d); }
  function track(k, t) { if (t <= k[0][0]) return k[0][1]; for (var i = 1; i < k.length; i++) if (t <= k[i][0]) return lerp(k[i - 1][1], k[i][1], ease((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]))); return k[k.length - 1][1]; }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hex(h) { h = h.replace('#', ''); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function rgba(h, a) { var c = hex(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mix(h1, h2, p) { var a = hex(h1), b = hex(h2); return 'rgb(' + Math.round(lerp(a[0], b[0], p)) + ',' + Math.round(lerp(a[1], b[1], p)) + ',' + Math.round(lerp(a[2], b[2], p)) + ')'; }
  function wrap(ctx, text, max) { var words = text.split(' '), out = [], cur = ''; for (var i = 0; i < words.length; i++) { var s = cur ? cur + ' ' + words[i] : words[i]; if (ctx.measureText(s).width > max && cur) { out.push(cur); cur = words[i]; } else cur = s; } if (cur) out.push(cur); return out; }
  var cv = document.getElementById('cv'), cx = null;
  if (cv) { cv.width = Math.round(RT.VW * DPR); cv.height = Math.round(RT.VH * DPR); cx = cv.getContext('2d'); }
  // design-stage transform: films draw in 1920x1080 units whatever the output size
  function base() { cx.setTransform(DPR * K, 0, 0, DPR * K, DPR * RT.OX, DPR * RT.OY); }
  function begin() { cx.setTransform(DPR, 0, 0, DPR, 0, 0); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over'; cx.fillStyle = C.bg; cx.fillRect(0, 0, RT.VW, RT.VH); base(); }

${o.js}

  var mark = document.querySelector('.mark'), grain = document.querySelector('.grain');
  var vtop = document.querySelector('.vtop'), vbot = document.querySelector('.vbot');
  function seek(ms) {
    var t = ms * RT.CLOCK / RT.DUR;
    draw(t);
    mark.style.opacity = outCubic(prog(t, RT.MARK, 700)) * 0.9;
    if (vtop) { vtop.style.setProperty('--o', outCubic(prog(t, 300, 900))); vbot.style.setProperty('--o', outCubic(prog(t, 2400, 900))); }
    var f = Math.floor(ms / 1000 * 24);
    grain.style.transform = 'translate(' + ((f * 73) % 128) + 'px,' + ((f * 151) % 128) + 'px)';
  }
  window.__seek = seek;
  window.__duration = RT.DUR;
  seek(0);
  if (!window.__manual) {
    var start = null;
    requestAnimationFrame(function tick(now) {
      if (start === null) start = now;
      seek((now - start) % (RT.DUR + 800));
      requestAnimationFrame(tick);
    });
  }
})();
</script>
</body>
</html>`;
}
