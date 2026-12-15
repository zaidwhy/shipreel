// Build the self-contained HTML scene from an Analysis.
// The page exposes window.__seek(ms) for deterministic frame rendering and
// auto-plays on a rAF loop when opened directly in a browser (preview).
// Every motion is a pure function of t: no CSS transitions or keyframes,
// so frame N renders identically on every run and at every frame rate.
import type { Analysis, Hunk, TemplateKind } from './types.js';
import { langForFile } from './lang.js';
import { DEFAULT_THEME, luminance, type Theme } from './theme.js';

export const SCENE_DURATION_MS = 20000;

const LABELS: Record<TemplateKind, string> = {
  feature: 'NEW FEATURE',
  fix: 'BUG FIX',
  refactor: 'REFACTOR',
  docs: 'DOCS',
  release: 'RELEASE',
};

const CHAPTERS = ['WHAT', 'SIZE', 'CHANGE', 'FILES', 'WHY'];

const SYSTEM_FONT = '-apple-system, "Segoe UI Variable Display", "Segoe UI", system-ui, Roboto, sans-serif';
const MONO_FONT = 'ui-monospace, "Cascadia Code", "SF Mono", Consolas, monospace';

// Long titles and reasons would take seconds to type out word by word; past
// this many words the rest arrive together.
const MAX_WORD_STAGGER = 16;
const MAX_LINE_STAGGER = 14;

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

// Masked word reveal: each word rises out of its own clipping box.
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

export function buildScene(
  a: Analysis,
  opts: { width: number; height: number; durationMs?: number; theme?: Theme; grain?: boolean } = {
    width: 1920,
    height: 1080,
  }
): string {
  const theme = opts.theme ?? DEFAULT_THEME;
  const label = LABELS[a.template];
  const font = theme.font ? `${theme.font}, ${SYSTEM_FONT}` : SYSTEM_FONT;
  const duration = opts.durationMs ?? SCENE_DURATION_MS;
  const stateBadge = a.merged ? 'merged' : a.state;
  // A black vignette reads as depth on a dark ground and as dirt on a light one.
  const vignette = luminance(theme.background) > 0.4 ? 0.1 : 0.42;
  const avatar = a.authorAvatar ? `<img class="avatar" src="${esc(a.authorAvatar)}" alt="" />` : '';
  const titleWords = a.whatSentence.split(/\s+/).filter(Boolean).length;
  const chipsAt = 450 + Math.min(titleWords, MAX_WORD_STAGGER) * 60 + 250;
  const whyWords = a.why.split(/\s+/).filter(Boolean).length;
  // A short reason ("Closes #878") at body size leaves the frame empty; size it like a headline.
  const whyClass = a.why.length <= 28 ? 'why-text why-short' : 'why-text';
  const whyFootAt = 450 + Math.min(whyWords, MAX_WORD_STAGGER) * 50 + 300;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ShipReel - ${esc(a.repoFull)} #${a.ref.number}</title>
<style>
  :root { --accent: ${theme.accent[a.template]}; --w: ${opts.width}px; --h: ${opts.height}px;
    --bg: ${theme.background}; --surface: ${theme.surface}; --border: ${theme.border};
    --text: ${theme.text}; --muted: ${theme.muted}; --added: ${theme.added}; --removed: ${theme.removed};
    --mono: ${MONO_FONT}; }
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
    padding: 0 10.5%; visibility: hidden; will-change: transform, opacity, filter; transform-origin: 50% 55%; }
  .mask { display: inline-block; overflow: hidden; vertical-align: top; padding-bottom: 0.08em; margin-bottom: -0.08em; }
  .mask > span { display: inline-block; will-change: transform; }

  .kicker { display: flex; align-items: center; gap: 22px; font-size: 24px; font-weight: 700;
    letter-spacing: 7px; color: var(--accent); margin-bottom: 34px; }
  .kick-line { width: 72px; height: 3px; background: var(--accent); border-radius: 2px; }
  h1 { font-size: 86px; font-weight: 800; line-height: 1.06; letter-spacing: -2.4px; max-width: 94%; }
  .chips { display: flex; gap: 16px; margin-top: 52px; flex-wrap: wrap; }
  .chip { display: flex; align-items: center; gap: 12px; padding: 12px 24px 12px 20px; font-size: 26px;
    border-radius: 999px; border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
    background: color-mix(in srgb, var(--surface) 75%, transparent); backdrop-filter: blur(12px); }
  .chip .hash { color: var(--accent); }
  .avatar { width: 38px; height: 38px; border-radius: 50%; }

  .section-title { display: flex; align-items: center; gap: 18px; font-size: 22px; font-weight: 700;
    letter-spacing: 6px; color: var(--muted); text-transform: uppercase; margin-bottom: 38px; }
  .section-title b { color: var(--accent); font-weight: 700; }

  /* size */
  .stats { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; column-gap: 96px; }
  .stat-num { font-size: 124px; font-weight: 800; letter-spacing: -4px; line-height: 1; }
  .stat-num.plus { color: var(--added); } .stat-num.minus { color: var(--removed); }
  .stat-cap { font-size: 24px; color: var(--muted); margin-top: 14px; letter-spacing: 1px; }
  .lang-bar { display: flex; gap: 4px; height: 14px; margin-top: 76px; width: 100%; }
  .lang-seg { height: 100%; border-radius: 4px; min-width: 6px; }
  .legend { display: flex; gap: 34px; margin-top: 26px; flex-wrap: wrap; font-size: 24px; }
  .legend-item { display: flex; align-items: center; gap: 12px; }
  .legend-pct { color: var(--muted); font-family: var(--mono); font-size: 21px; }
  .dot { width: 14px; height: 14px; border-radius: 50%; display: inline-block; flex: none; }

  /* change */
  .panel { border-radius: 18px; overflow: hidden; border: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 70%, var(--bg));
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
  .why-text { font-size: 64px; font-weight: 750; line-height: 1.14; letter-spacing: -1.4px; max-width: 90%; }
  .why-short { font-size: 132px; font-weight: 800; letter-spacing: -4px; line-height: 1.02; }
  .why-foot { display: flex; align-items: center; gap: 20px; margin-top: 56px; font-size: 28px; color: var(--muted); }
  .badge { background: var(--accent); color: var(--bg); font-weight: 800; border-radius: 999px;
    padding: 9px 22px; font-size: 22px; text-transform: uppercase; letter-spacing: 2px; }

  /* overlay chrome */
  .hud { position: absolute; font-family: var(--mono); font-size: 19px; color: var(--muted); letter-spacing: 2px; }
  .hud-tl { left: 64px; top: 54px; }
  .hud-tr { right: 64px; top: 54px; display: flex; gap: 14px; }
  .hud-tr .chap-num { color: var(--text); }
  .hud-tr .chap-name { color: var(--accent); min-width: 110px; text-align: right; }
  .segs { position: absolute; left: 64px; bottom: 58px; display: flex; gap: 8px; }
  .seg { width: 64px; height: 3px; border-radius: 2px; overflow: hidden;
    background: color-mix(in srgb, var(--text) 14%, transparent); }
  .seg i { display: block; height: 100%; width: 0; background: var(--accent); }
  .brand { position: absolute; right: 64px; bottom: 48px; font-size: 20px; color: var(--muted);
    letter-spacing: 5px; font-weight: 700; opacity: 0.7; }
  .vignette { position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(ellipse 85% 80% at 50% 45%, transparent 55%, rgba(0,0,0,${vignette}) 100%); }
  /* grain hides gradient banding after h264 and gives the frame a filmed texture */
  .grain { position: absolute; inset: -128px; pointer-events: none; opacity: 0.07; mix-blend-mode: soft-light;
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.4 -0.2'/></filter><rect width='256' height='256' filter='url(%23n)'/></svg>");
    background-size: 256px 256px; }
</style>
</head>
<body>
<div class="stage">
  <div class="glow g1"></div>
  <div class="glow g2"></div>
  <div class="grid"></div>

  <section class="beat" data-beat="0">
    <div class="kicker"><span class="kick-line" data-a="wipe" data-d="150"></span><span class="mask"><span data-a="word" data-d="250">${label}</span></span></div>
    <h1>${words(a.whatSentence, 450, 60)}</h1>
    <div class="chips">
      <div class="chip mono" data-a="rise" data-d="${chipsAt}">${esc(a.repoFull)}<span class="hash">#${a.ref.number}</span></div>
      <div class="chip" data-a="rise" data-d="${chipsAt + 110}">${avatar}<span>@${esc(a.author)}</span></div>
    </div>
  </section>

  <section class="beat" data-beat="1">
    <div class="section-title" data-a="rise" data-d="100"><b>02</b>Size of the change</div>
    <div class="stats">
      ${statCell(`+${num(a.additions)}`, 'lines added', 'plus', 250)}
      ${statCell(`&minus;${num(a.deletions)}`, 'lines removed', 'minus', 380)}
      ${statCell(num(a.changedFiles), a.changedFiles === 1 ? 'file' : 'files', '', 510)}
      ${statCell(num(a.commitCount), a.commitCount === 1 ? 'commit' : 'commits', '', 640)}
    </div>
    ${langBar(a)}
  </section>

  <section class="beat" data-beat="2">
    <div class="section-title" data-a="rise" data-d="100"><b>03</b>The change</div>
    ${hunkBlock(a.signatureHunk)}
  </section>

  <section class="beat" data-beat="3">
    <div class="section-title" data-a="rise" data-d="100"><b>04</b>Key files</div>
    <ul class="file-list">${filesList(a)}</ul>
  </section>

  <section class="beat" data-beat="4">
    <div class="section-title" data-a="rise" data-d="100"><b>05</b>Why</div>
    <div class="${whyClass}">${words(a.why, 450, 50)}</div>
    <div class="why-foot" data-a="rise" data-d="${whyFootAt}"><span class="badge">${esc(stateBadge)}</span>
      <span class="mono">${esc(a.repoFull)} #${a.ref.number}</span><span>by @${esc(a.author)}</span></div>
  </section>

  <div class="hud hud-tl">${esc(a.repoFull)}</div>
  <div class="hud hud-tr"><span class="chap-num">01</span><span>/ 05</span><span class="chap-name">${CHAPTERS[0]}</span></div>
  <div class="segs"><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div><div class="seg"><i></i></div></div>
  <div class="brand">${esc(theme.wordmark)}</div>
  <div class="vignette"></div>
  ${opts.grain === false ? '' : '<div class="grain"></div>'}
</div>

<script>
(function () {
  var DURATION = ${duration};
  var CHAPTERS = ${JSON.stringify(CHAPTERS)};
  // Beat windows [in, out] in ms. Each overlaps the next by 250 ms so the
  // outgoing beat is still dissolving when the incoming one starts to build.
  var WINDOWS = [[0, 4300], [4050, 8300], [8050, 13300], [13050, 16800], [16550, DURATION]];
  var EXIT = 520;
  var DUR = { rise: 780, word: 760, slide: 560, wipe: 900 };

  var beats = [].slice.call(document.querySelectorAll('.beat'));
  var anims = [].slice.call(document.querySelectorAll('[data-a]')).map(function (el) {
    return { el: el, a: el.getAttribute('data-a'), d: +el.getAttribute('data-d') || 0,
      beat: +el.closest('.beat').getAttribute('data-beat') };
  });
  var segs = [].slice.call(document.querySelectorAll('.seg i'));
  var chapNum = document.querySelector('.chap-num');
  var chapName = document.querySelector('.chap-name');
  var g1 = document.querySelector('.g1'), g2 = document.querySelector('.g2');
  var grid = document.querySelector('.grid'), grain = document.querySelector('.grain');

  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function outQuint(x) { return 1 - Math.pow(1 - x, 5); }
  function outExpo(x) { return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  function inOutSine(x) { return -(Math.cos(Math.PI * x) - 1) / 2; }
  function inCubic(x) { return x * x * x; }

  function apply(o, p) {
    var s = o.el.style;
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
    } else if (o.a === 'wipe') {
      var c = outExpo(p);
      s.clipPath = 'inset(0 ' + (1 - c) * 100 + '% 0 0 round 6px)';
    }
  }

  function seek(t) {
    t = Math.max(0, Math.min(DURATION, t));
    var current = 0;
    for (var i = 0; i < beats.length; i++) {
      var w = WINDOWS[i], b = beats[i].style;
      if (t < w[0] || t > w[1]) { b.visibility = 'hidden'; continue; }
      if (t >= w[0]) current = i;
      var len = w[1] - w[0];
      var push = 1 + 0.028 * inOutSine(clamp((t - w[0]) / len));
      var q = i === beats.length - 1 ? 0 : inCubic(clamp((t - (w[1] - EXIT)) / EXIT));
      b.visibility = 'visible';
      b.opacity = 1 - q;
      b.filter = q > 0.001 ? 'blur(' + q * 14 + 'px)' : 'none';
      b.transform = 'translateY(' + -q * 34 + 'px) scale(' + push * (1 - 0.025 * q) + ')';
    }
    for (var k = 0; k < anims.length; k++) {
      var o = anims[k], win = WINDOWS[o.beat];
      if (t < win[0] || t > win[1]) continue;
      apply(o, clamp((t - win[0] - o.d) / DUR[o.a]));
    }
    for (var s = 0; s < segs.length; s++) {
      var sw = WINDOWS[s];
      segs[s].style.width = clamp((t - sw[0]) / (sw[1] - sw[0])) * 100 + '%';
    }
    if (chapNum.textContent !== '0' + (current + 1)) {
      chapNum.textContent = '0' + (current + 1);
      chapName.textContent = CHAPTERS[current];
    }
    var u = t / 1000;
    g1.style.transform = 'translate(' + (-380 + Math.sin(u * 0.35) * 160) + 'px,' + (-620 + Math.cos(u * 0.27) * 110) + 'px)';
    g2.style.transform = 'translate(' + (900 + Math.cos(u * 0.22) * 180) + 'px,' + (120 + Math.sin(u * 0.31) * 120) + 'px)';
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
