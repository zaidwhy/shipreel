// Build the self-contained HTML scene from an Analysis.
// The page exposes window.__seek(ms) for deterministic frame rendering and
// auto-plays on a rAF loop when opened directly in a browser (preview).
import type { Analysis, Hunk, TemplateKind } from './types.js';
import { langForFile } from './lang.js';
import { DEFAULT_THEME, type Theme } from './theme.js';

export const SCENE_DURATION_MS = 20000;

const LABELS: Record<TemplateKind, string> = {
  feature: 'NEW FEATURE',
  fix: 'BUG FIX',
  refactor: 'REFACTOR',
  docs: 'DOCS',
  release: 'RELEASE',
};

const SYSTEM_FONT = '-apple-system, system-ui, "Segoe UI", Roboto, sans-serif';

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hunkBlock(h: Hunk | null): string {
  if (!h) {
    return `<div class="hunk-empty">This change has no inline diff to show
      (binary or very large files).</div>`;
  }
  const before = h.before.map((l) => `<div class="ln rm">${esc(l) || '&nbsp;'}</div>`).join('');
  const after = h.after.map((l) => `<div class="ln ad">${esc(l) || '&nbsp;'}</div>`).join('');
  const file = esc(h.file);
  return `
    <div class="hunk-file">${file}</div>
    <div class="hunk-cols">
      <div class="hunk-col">
        <div class="hunk-tag rm-tag">before</div>
        <pre class="code">${before || '<div class="ln">&nbsp;</div>'}</pre>
      </div>
      <div class="hunk-col">
        <div class="hunk-tag ad-tag">after</div>
        <pre class="code">${after || '<div class="ln">&nbsp;</div>'}</pre>
      </div>
    </div>`;
}

function langBar(a: Analysis): string {
  const segs = a.languages
    .map(
      (l) =>
        `<span class="lang-seg" data-frac="${l.fraction}" style="background:${l.color}"></span>`
    )
    .join('');
  const legend = a.languages
    .map(
      (l) =>
        `<span class="legend-item"><span class="dot" style="background:${l.color}"></span>${esc(
          l.language
        )}</span>`
    )
    .join('');
  return `<div class="lang-bar">${segs}</div><div class="legend">${legend}</div>`;
}

function filesList(a: Analysis): string {
  return a.topFiles
    .map((f) => {
      const { color } = langForFile(f.filename);
      return `<li class="file-row">
        <span class="dot" style="background:${color}"></span>
        <span class="file-path">${esc(f.filename)}</span>
        <span class="file-stat"><span class="plus">+${f.additions}</span> <span class="minus">-${f.deletions}</span></span>
      </li>`;
    })
    .join('');
}

export function buildScene(
  a: Analysis,
  opts: { width: number; height: number; durationMs?: number; theme?: Theme } = {
    width: 1920,
    height: 1080,
  }
): string {
  const theme = opts.theme ?? DEFAULT_THEME;
  const label = LABELS[a.template];
  const font = theme.font ? `${theme.font}, ${SYSTEM_FONT}` : SYSTEM_FONT;
  const duration = opts.durationMs ?? SCENE_DURATION_MS;
  const stateBadge = a.merged ? 'merged' : a.state;
  const avatar = a.authorAvatar
    ? `<img class="avatar" src="${esc(a.authorAvatar)}" alt="" />`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>ShipReel - ${esc(a.repoFull)} #${a.ref.number}</title>
<style>
  :root { --accent: ${theme.accent[a.template]}; --w: ${opts.width}px; --h: ${opts.height}px;
    --bg: ${theme.background}; --surface: ${theme.surface}; --border: ${theme.border};
    --text: ${theme.text}; --muted: ${theme.muted}; --added: ${theme.added}; --removed: ${theme.removed}; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: var(--w); height: var(--h); background: var(--bg); overflow: hidden; }
  body {
    font-family: ${font};
    color: var(--text);
    -webkit-font-smoothing: antialiased;
  }
  .stage { position: relative; width: var(--w); height: var(--h);
    background: radial-gradient(1200px 700px at 50% 18%, var(--surface) 0%, var(--bg) 70%); }
  .beat { position: absolute; inset: 0; display: flex; flex-direction: column;
    justify-content: center; padding: 9% 10%; opacity: 0; will-change: opacity, transform; }
  .kicker { font-size: 26px; font-weight: 800; letter-spacing: 6px;
    color: var(--accent); margin-bottom: 26px; }
  h1 { font-size: 78px; font-weight: 800; line-height: 1.08; letter-spacing: -1.5px; max-width: 95%; }
  .chips { display: flex; gap: 18px; margin-top: 48px; flex-wrap: wrap; }
  .chip { display: flex; align-items: center; gap: 12px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 999px; padding: 12px 22px; font-size: 28px; }
  .avatar { width: 40px; height: 40px; border-radius: 50%; }
  .mono { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; }

  /* beat 2 diffstat */
  .diffstat { font-size: 120px; font-weight: 800; letter-spacing: -2px; }
  .diffstat .plus { color: var(--added); }
  .diffstat .minus { color: var(--removed); }
  .substat { font-size: 36px; color: var(--muted); margin-top: 10px; }
  .lang-bar { display: flex; height: 26px; border-radius: 8px; overflow: hidden;
    margin-top: 54px; background: var(--border); width: 100%; }
  .lang-seg { width: 0; height: 100%; }
  .legend { display: flex; gap: 26px; margin-top: 26px; flex-wrap: wrap; font-size: 26px; color: var(--text); }
  .legend-item, .file-stat { display: flex; align-items: center; gap: 10px; }
  .dot { width: 16px; height: 16px; border-radius: 50%; display: inline-block; }

  /* beat 3 hunk */
  .section-title { font-size: 30px; font-weight: 700; letter-spacing: 3px; color: var(--accent);
    text-transform: uppercase; margin-bottom: 26px; }
  .hunk-file { font-size: 30px; color: var(--muted); margin-bottom: 20px; }
  .hunk-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  .hunk-col { background: var(--bg); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  .hunk-tag { font-size: 22px; font-weight: 700; letter-spacing: 2px; padding: 12px 18px;
    text-transform: uppercase; }
  .rm-tag { color: var(--removed); background: color-mix(in srgb, var(--removed) 8%, transparent); }
  .ad-tag { color: var(--added); background: color-mix(in srgb, var(--added) 8%, transparent); }
  .code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 22px;
    line-height: 1.5; padding: 16px 18px; white-space: pre-wrap; word-break: break-word; }
  .ln { white-space: pre-wrap; }
  .ln.rm { color: var(--removed); } .ln.ad { color: var(--added); }
  .hunk-empty { font-size: 34px; color: var(--muted); }

  /* beat 4 files */
  .file-list { list-style: none; margin-top: 8px; }
  .file-row { display: flex; align-items: center; gap: 18px; font-size: 34px;
    padding: 16px 0; border-bottom: 1px solid var(--border); }
  .file-path { font-family: ui-monospace, Consolas, monospace; flex: 1;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-stat { font-size: 28px; }
  .file-stat .plus { color: var(--added); } .file-stat .minus { color: var(--removed); }

  /* beat 5 why */
  .why-text { font-size: 56px; font-weight: 700; line-height: 1.2; max-width: 92%; }
  .why-foot { display: flex; align-items: center; gap: 16px; margin-top: 54px;
    font-size: 30px; color: var(--muted); }
  .badge { background: var(--accent); color: var(--bg); font-weight: 800; border-radius: 999px;
    padding: 8px 20px; font-size: 26px; text-transform: uppercase; letter-spacing: 1px; }

  .progress { position: absolute; left: 0; bottom: 0; height: 8px; width: 0; background: var(--accent); }
  .brand { position: absolute; right: 44px; bottom: 32px; font-size: 24px; color: var(--muted); opacity: 0.55;
    letter-spacing: 3px; font-weight: 700; }
</style>
</head>
<body>
<div class="stage">
  <!-- Beat 1: WHAT -->
  <section class="beat" data-beat="0">
    <div class="kicker">${label}</div>
    <h1>${esc(a.whatSentence)}</h1>
    <div class="chips">
      <div class="chip mono">${esc(a.repoFull)} #${a.ref.number}</div>
      <div class="chip">${avatar}<span>@${esc(a.author)}</span></div>
    </div>
  </section>

  <!-- Beat 2: diffstat -->
  <section class="beat" data-beat="1">
    <div class="diffstat"><span class="plus" data-count="${a.additions}">+0</span>
      <span class="minus" data-count="${a.deletions}">-0</span></div>
    <div class="substat"><span data-count="${a.changedFiles}">0</span> files changed
      across <span data-count="${a.commitCount}">0</span> commits</div>
    ${langBar(a)}
  </section>

  <!-- Beat 3: signature hunk -->
  <section class="beat" data-beat="2">
    <div class="section-title">The change</div>
    ${hunkBlock(a.signatureHunk)}
  </section>

  <!-- Beat 4: key files -->
  <section class="beat" data-beat="3">
    <div class="section-title">Key files</div>
    <ul class="file-list">${filesList(a)}</ul>
  </section>

  <!-- Beat 5: WHY -->
  <section class="beat" data-beat="4">
    <div class="section-title">Why</div>
    <div class="why-text">${esc(a.why)}</div>
    <div class="why-foot"><span class="badge">${esc(stateBadge)}</span>
      <span class="mono">${esc(a.repoFull)} #${a.ref.number}</span></div>
  </section>

  <div class="progress"></div>
  <div class="brand">${esc(theme.wordmark)}</div>
</div>

<script>
(function () {
  var DURATION = ${duration};
  // Beat windows in ms: [start, end]. Beat 3 gets extra time (dense).
  var WINDOWS = [
    [0, 4000],
    [4000, 8000],
    [8000, 13000],
    [13000, 16500],
    [16500, ${duration}]
  ];
  var beats = Array.prototype.slice.call(document.querySelectorAll('.beat'));
  var segs = Array.prototype.slice.call(document.querySelectorAll('.lang-seg'));
  var counters = Array.prototype.slice.call(document.querySelectorAll('[data-count]'));
  var progress = document.querySelector('.progress');

  function easeOut(x) { return 1 - Math.pow(1 - x, 3); }

  function seek(t) {
    t = Math.max(0, Math.min(DURATION, t));
    for (var i = 0; i < beats.length; i++) {
      var w = WINDOWS[i];
      var inAt = w[0], outAt = w[1];
      var fadeIn = 600, fadeOut = 450;
      var op = 0, ty = 24;
      if (t >= inAt && t <= outAt) {
        var p = Math.min(1, (t - inAt) / fadeIn);
        var q = Math.min(1, (outAt - t) / fadeOut);
        op = Math.min(easeOut(p), easeOut(q));
        ty = 24 * (1 - easeOut(p));
      }
      beats[i].style.opacity = op;
      beats[i].style.transform = 'translateY(' + ty + 'px)';
    }
    // beat 2 grow: language bar + count-up numbers
    var b2 = WINDOWS[1];
    var grow = 0;
    if (t >= b2[0]) grow = easeOut(Math.min(1, (t - b2[0]) / 1400));
    for (var s = 0; s < segs.length; s++) {
      var frac = parseFloat(segs[s].getAttribute('data-frac')) || 0;
      segs[s].style.width = (frac * 100 * grow) + '%';
    }
    for (var c = 0; c < counters.length; c++) {
      var el = counters[c];
      var target = parseInt(el.getAttribute('data-count'), 10) || 0;
      var val = Math.round(target * grow);
      var sign = el.className.indexOf('plus') >= 0 ? '+' :
                 el.className.indexOf('minus') >= 0 ? '-' : '';
      el.textContent = sign + val;
    }
    if (progress) progress.style.width = (t / DURATION * 100) + '%';
  }

  window.__seek = seek;        // deterministic frame hook (used by the renderer)
  window.__duration = DURATION;
  seek(0);

  // Auto-play loop for human preview (disabled when the renderer drives seek).
  if (!window.__manual) {
    var start = null;
    function tick(now) {
      if (start === null) start = now;
      var t = (now - start) % (DURATION + 800);
      seek(t);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
})();
</script>
</body>
</html>`;
}
