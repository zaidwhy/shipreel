// Film "depth": the PR in 3D space. The title's words come out of the distance and fly
// through the lens; the hunk stands as two layers, the code before it behind the code
// after it, and the camera orbits them while the new lines light up. Then the layers sink
// and the numbers, the files and the reason come forward. A PR without a patch skips the
// layers and reaches the numbers early.
import type { Analysis, Hunk } from '../types.js';
import type { Theme } from '../theme.js';
import { KIND_LABEL, MONO, displayStack, esc, filmPage, palette, stageSize, type CueTime } from './shell.js';

const PANEL_ROWS = 14;
const PANEL_CHARS = 80;
const MAX_FILES = 4;
const FILE_CHARS = 28;
const NO_HUNK_SHIFT = 6500;

function panelRows(lines: string[], changed: boolean[], kind: 'ad' | 'rm'): string {
  const first = Math.max(0, changed.indexOf(true) - 2);
  return lines
    .slice(first, first + PANEL_ROWS)
    .map((raw, i) => {
      const l = raw.replace(/\t/g, '  ');
      const text = l.length > PANEL_CHARS ? `${l.slice(0, PANEL_CHARS - 1)}…` : l;
      const on = changed[first + i];
      return `<div class="ln ${on ? kind : 'ctx'}"><span class="g">${on ? (kind === 'ad' ? '+' : '-') : ''}</span>${esc(text) || ' '}</div>`;
    })
    .join('');
}

function panels(h: Hunk): string {
  return `<div class="panel ghost"><div class="hd">BEFORE &middot; ${esc(h.file)}</div><div class="bd">${panelRows(h.before, h.beforeChanged, 'rm')}</div></div>
    <div class="panel front"><div class="hd">AFTER &middot; ${esc(h.file)}</div><div class="bd">${panelRows(h.after, h.afterChanged, 'ad')}</div></div>`;
}

export function depthCues(a: Analysis): CueTime[] {
  const s = a.signatureHunk ? 0 : NO_HUNK_SHIFT;
  const change: CueTime[] = a.signatureHunk ? [[2, 4600]] : [];
  return [[0, 0], ...change, [1, 12000 - s], [3, 13400 - s], [4, 15000 - s]];
}

const JS = `
  var SPLIT = H > W ? [-110, -90] : [-260, -70]; // where the before layer slides to, out from behind the after layer
  var q = function (s) { return document.querySelector(s); }, all = function (s) { return [].slice.call(document.querySelectorAll(s)); };
  var rig = q('.rig'), tws = all('.tw'), title = q('.title'), kick = q('.kick'), num = q('.num'), floor = q('.floor'), why = q('.why');
  var ghost = q('.ghost'), front = q('.front'), fls = all('.fi');
  var flns = front ? all('.front .ln') : [], glns = ghost ? all('.ghost .ln') : [];
  var S = DATA.shift;
  function draw(t) {
    for (var i = 0; i < tws.length; i++) {
      var e = outExpo(prog(t, 200 + i * 110, 1100));
      tws[i].style.transform = 'translateZ(' + (-1600 * (1 - e)) + 'px) rotateX(' + (40 * (1 - e)) + 'deg)'; tws[i].style.opacity = e;
    }
    var fly = prog(t, 4200, 700), fe = fly * fly * fly;
    title.style.transform = 'translateZ(' + (1300 * fe) + 'px)'; title.style.opacity = 1 - clamp((fly - .6) / .4);
    kick.style.opacity = (1 - fly) * prog(t, 0, 600);
    if (front) {
      var ce = outExpo(prog(t, 4600, 1000)), on = t >= 4600;
      var yaw = track([[4600, -30], [6000, -16], [11500, 10]], t), pitch = track([[4600, 14], [11500, 6]], t), split = ease(prog(t, 6000, 1400));
      var out = ease(prog(t, 11500, 700)), sink = ' translateY(' + (380 * out) + 'px) translateZ(' + (-700 * out) + 'px)';
      var orbit = 'rotateY(' + yaw + 'deg) rotateX(' + pitch + 'deg) ';
      front.style.opacity = on ? 1 - out : 0; ghost.style.opacity = on ? .9 * (1 - out) : 0;
      front.style.transform = orbit + 'translateZ(' + (-900 * (1 - ce) + 60) + 'px)' + sink;
      ghost.style.transform = orbit + 'translate3d(' + (SPLIT[0] * split) + 'px,' + (SPLIT[1] * split) + 'px,' + (-900 * (1 - ce) - 160 - 380 * split) + 'px)' + sink;
      for (var k = 0; k < flns.length; k++) {
        var le = outExpo(prog(t, 4900 + k * 60, 600));
        flns[k].style.transform = 'translateZ(' + (-200 * (1 - le)) + 'px)'; flns[k].style.opacity = le;
        flns[k].classList.toggle('lit', flns[k].classList.contains('ad') && t > 7400 + k * 120);
      }
      for (var g = 0; g < glns.length; g++) glns[g].style.opacity = prog(t, 4900 + g * 60, 600);
    }
    var n = prog(t, 12000 - S, 900), ne = outBack(n);
    num.style.opacity = clamp(n * 3); num.style.transform = 'translateZ(' + (900 * (1 - ne)) + 'px) rotateX(' + (-25 * (1 - ne)) + 'deg)';
    for (var f = 0; f < fls.length; f++) {
      var fe2 = outExpo(prog(t, 13400 - S + f * 150, 800));
      fls[f].style.opacity = fe2; fls[f].style.transform = 'translateZ(' + (-600 * (1 - fe2)) + 'px)';
    }
    var w = outExpo(prog(t, 15000 - S, 900)); why.style.opacity = w; why.style.transform = 'translateZ(' + (-400 * (1 - w)) + 'px)';
    rig.style.transform = 'translateY(' + (-30 * ease(t / 20000)) + 'px)';
    floor.style.opacity = prog(t, 4400, 1000) * .9; floor.style.backgroundPosition = '0 ' + (-t * .04) + 'px';
  }
`;

export function buildDepth(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const display = displayStack(o.theme);
  const h = a.signatureHunk;
  const words = a.whatSentence.split(/\s+/).filter(Boolean).map((w) => `<span class="tw">${esc(w)}</span>`).join(' ');
  const files = a.topFiles
    .slice(0, MAX_FILES)
    .map((f) => {
      const name = f.filename.length > FILE_CHARS ? `…${f.filename.slice(f.filename.length - FILE_CHARS + 1)}` : f.filename;
      return `<span class="fi">${esc(name)} <b>+${f.additions}</b> <i>-${f.deletions}</i></span>`;
    })
    .join('');
  const grid = pal.light ? '#00000014' : '#ffffff10';
  const css = `
  .stage { position: absolute; inset: 0; perspective: 1400px; perspective-origin: 50% 45%; }
  .rig { position: absolute; inset: 0; transform-style: preserve-3d; will-change: transform; }
  .title { position: absolute; left: 180px; top: 330px; width: 1560px; font-size: ${a.whatSentence.length <= 50 ? 110 : a.whatSentence.length <= 90 ? 84 : 64}px; font-weight: 800; letter-spacing: -3px; line-height: 1.02;
    transform-style: preserve-3d; overflow-wrap: anywhere; }
  .tw { display: inline-block; will-change: transform, opacity; }
  .kick { position: absolute; left: 180px; top: 280px; font: 700 22px ${MONO}; letter-spacing: 8px; color: ${pal.accent}; }
  .panel { position: absolute; left: 380px; top: 190px; width: 1160px; border-radius: 18px; font: 400 22px/1.6 ${MONO}; overflow: hidden;
    border: 1px solid #2a2a34; background: rgba(12,12,18,.92); transform-style: preserve-3d; color: #f2f2f5; }
  .panel .hd { font-size: 20px; padding: 18px 26px; color: #9a9aab; border-bottom: 1px solid #1f1f28; letter-spacing: 2px; }
  .panel .bd { padding: 14px 0 22px; }
  .ghost { background: rgba(12,12,18,.55); border-color: ${pal.del}40; } .ghost .hd { color: ${pal.del}; }
  .ln { white-space: pre; padding-right: 26px; display: flex; } .ln .g { width: 50px; text-align: center; flex: none; }
  .ctx { color: #5d5d6e; } .ad .g { color: ${pal.add}; } .rm { color: #d8c0c4; } .rm .g { color: ${pal.del}; }
  .ad.lit { background: linear-gradient(90deg, ${pal.add}38, transparent 80%); box-shadow: 3px 0 0 ${pal.add} inset; }
  .num { position: absolute; left: 0; right: 0; top: 330px; text-align: center; font: 800 230px ${display}; letter-spacing: -10px; opacity: 0; white-space: nowrap; }
  .num .p { color: ${pal.add}; } .num .m { color: ${pal.del}; }
  .files { position: absolute; left: 0; right: 0; top: 650px; display: flex; justify-content: center; gap: 56px; font: 500 28px ${MONO}; color: ${pal.text}; transform-style: preserve-3d; }
  .fi { opacity: 0; white-space: nowrap; } .fi b { color: ${pal.add}; font-weight: 500; } .fi i { color: ${pal.del}; font-style: normal; }
  .why { position: absolute; left: 260px; right: 260px; top: 770px; text-align: center; font-size: 46px; font-weight: 700; line-height: 1.2; color: ${pal.muted}; opacity: 0;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .floor { position: absolute; left: -50%; right: -50%; top: 62%; height: 1400px; transform: rotateX(82deg); transform-origin: 50% 0; opacity: 0;
    background-image: linear-gradient(${grid} 1px, transparent 1px), linear-gradient(90deg, ${grid} 1px, transparent 1px); background-size: 120px 120px;
    -webkit-mask-image: linear-gradient(#000, transparent 70%); }
  `;
  const tall = stageSize(o.width, o.height).portrait;
  const len = a.whatSentence.length;
  // a tall stage stacks everything in one column and sets the title and numbers to its width
  const tallCss = tall
    ? `
  .title { left: 80px; top: 640px; width: 920px; font-size: ${len <= 50 ? 96 : len <= 90 ? 78 : 60}px; }
  .kick { left: 80px; top: 580px; }
  .panel { left: 50px; top: 520px; width: 980px; font-size: 19px; }
  .num { top: 640px; font-size: ${Math.min(168, Math.floor(1500 / `+${a.additions} -${a.deletions}`.length))}px; letter-spacing: -6px; }
  .files { top: 920px; flex-direction: column; align-items: center; gap: 18px; }
  .why { left: 80px; right: 80px; top: 1180px; -webkit-line-clamp: 3; }
  .floor { top: 66%; }`
    : '';
  const body = `<div class="fit"><div class="stage"><div class="rig">
    <div class="floor"></div>
    <div class="kick">${KIND_LABEL[a.template]} &nbsp;/&nbsp; ${esc(a.repoFull)} #${a.ref.number}</div>
    <div class="title">${words}</div>
    ${h ? panels(h) : ''}
    <div class="num"><span class="p">+${a.additions}</span> <span class="m">&minus;${a.deletions}</span></div>
    <div class="files">${files}</div>
    <div class="why">${esc(a.why)}</div>
  </div></div></div>`;
  return filmPage({ a, theme: o.theme, style: 'depth', width: o.width, height: o.height, durationMs: o.durationMs, pal, data: { shift: h ? 0 : NO_HUNK_SHIFT }, js: JS, css: css + tallCss, body });
}
