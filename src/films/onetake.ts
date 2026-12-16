// Film "onetake": the whole PR is laid out as cards on one large world, and one camera
// move with no cuts reads it: the title, the numbers, the code (the changed lines type
// themselves while the camera follows the cursor), the files, the reason, then a pull back
// to the whole map and a stamp with the PR's state.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { KIND_LABEL, MONO, displayStack, esc, filmPage, hunkRows, palette, stageSize, stateWord, type CueTime } from './shell.js';

const CODE_ROWS = 12;
const CODE_CHARS = 92;
const TALL_CODE_CHARS = 72;
const MAX_FILES = 5;

export const ONETAKE_CUES: CueTime[] = [[0, 0], [1, 3600], [2, 5600], [3, 10600], [4, 13000]];

const JS = `
  var world = document.getElementById('world'), stamp = document.getElementById('stamp'), code = document.getElementById('code');
  var lns = [].slice.call(document.querySelectorAll('.ln.on')), cur = document.getElementById('cur');
  var fls = [].slice.call(document.querySelectorAll('.files .f'));
  var whyEl = document.getElementById('why'), wy = whyEl.offsetTop + whyEl.offsetHeight / 2, wx = whyEl.offsetLeft + Math.min(whyEl.offsetWidth, 1100) / 2;
  var TOTAL = DATA.total, ERASE = DATA.erase, PORT = H > W;
  // [t, value] tracks: x, y = world point at the centre of the stage, z = zoom, r = roll, tx = tilt.
  // A wide stage lays the cards out across the world; a tall one stacks them and the camera travels down.
  var X = PORT ? [[0, 480]] : [[0, 700], [1900, 760], [3600, 760], [4500, 2050], [5600, 2050], [6400, 900], [10600, 900], [11400, 2300], [13000, 2300], [13800, wx], [15400, wx], [16400, 1500]];
  var Y = PORT ? [[0, 150], [1900, 200], [3600, 200], [4500, 600], [5600, 600], [6400, 1060], [10600, 1060], [11400, 1640], [13000, 1640], [13800, wy], [15400, wy], [16400, 1180]] : [[0, 170], [1900, 190], [3600, 190], [4500, 190], [5600, 190], [6400, 880], [10600, 880], [11400, 880], [13000, 880], [13800, wy], [15400, wy], [16400, 900]];
  var Z = PORT ? [[0, .85], [1900, 1], [3600, 1], [4500, 1.04], [5600, 1.04], [6400, .98], [10600, .98], [11400, 1], [13000, 1], [13800, 1], [15400, 1], [16400, .74]] : [[0, .82], [1900, 1], [3600, 1], [4500, 1.25], [5600, 1.25], [6400, TOTAL ? .95 : 1.15], [10600, TOTAL ? .95 : 1.15], [11400, 1.1], [13000, 1.1], [13800, 1.05], [15400, 1.05], [16400, .47]];
  var R = [[0, -3], [1900, 0], [6400, 0], [10600, 1], [11400, 0], [16400, -1.5]];
  var TX = [[0, 0], [15400, 0], [16400, 26]];
  function draw(t) {
    var x = track(X, t), y = track(Y, t), z = track(Z, t), r = track(R, t), tx = track(TX, t);
    var typed = TOTAL * prog(t, 7000, 3400), head = null;
    for (var i = 0; i < lns.length; i++) {
      var el = lns[i], s = +el.dataset.s, n = +el.dataset.n, txt = el.querySelector('.tx');
      var k = Math.max(0, Math.min(n, Math.floor(typed - s)));
      txt.textContent = ERASE ? txt.dataset.full.slice(0, n - k) : txt.dataset.full.slice(0, k);
      el.classList.toggle('lit', k > 0);
      if (typed >= s && typed < s + n + 1) head = el;
    }
    if (head && t < 10600) { head.querySelector('.tx').appendChild(cur); cur.style.opacity = 1; } else cur.style.opacity = 0;
    if (head) {
      var hy = code.offsetTop + 70 + head.offsetTop, hx = code.offsetLeft + (PORT ? 460 : 560), w = prog(t, 6400, 700) * (1 - prog(t, 10600, 600));
      x = lerp(x, hx, ease(w)); y = lerp(y, hy, ease(w)); z = lerp(z, PORT ? 1.2 : 1.7, ease(w));
    }
    world.style.transform = 'translate(' + W / 2 + 'px,' + H / 2 + 'px) rotateX(' + tx + 'deg) rotate(' + r + 'deg) scale(' + z + ') translate(' + (-x) + 'px,' + (-y) + 'px)';
    for (var f = 0; f < fls.length; f++) { var q = outExpo(prog(t, 11000 + f * 160, 600)); fls[f].style.opacity = q; fls[f].style.transform = 'translateX(' + (60 * (1 - q)) + 'px)'; }
    whyEl.style.opacity = outCubic(prog(t, 13500, 700));
    var sp = prog(t, 16700, 500);
    stamp.style.opacity = sp > 0 ? 1 : 0;
    stamp.style.transform = 'translate(-50%,-50%) scale(' + (2.6 - 1.6 * outBack(sp)) + ') rotate(-8deg)';
  }
`;

export function buildOneTake(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const display = displayStack(o.theme);
  const h = a.signatureHunk;
  const tall = stageSize(o.width, o.height).portrait;
  let total = 0;
  let erase = false;
  let codeBody: string;
  if (h) {
    const { side, rows } = hunkRows(h, CODE_ROWS, tall ? TALL_CODE_CHARS : CODE_CHARS);
    erase = side === 'before';
    codeBody = rows
      .map((r) => {
        const start = total;
        if (r.on) total += r.text.length + 1;
        const g = r.on ? (erase ? '-' : '+') : '';
        return `<div class="ln ${r.on ? 'on' : 'ctx'}" data-s="${start}" data-n="${r.on ? r.text.length : 0}"><span class="g">${g}</span><span class="tx" data-full="${esc(r.text)}">${r.on ? (erase ? esc(r.text) : '') : esc(r.text) || ' '}</span></div>`;
      })
      .join('');
  } else {
    codeBody = `<div class="fig"><span class="p">+${a.additions}</span><span class="m">&minus;${a.deletions}</span></div>`;
  }
  const files = a.topFiles
    .slice(0, MAX_FILES)
    .map((f) => `<div class="f"><span>${esc(f.filename)}</span><b>+${f.additions}</b><i>-${f.deletions}</i></div>`)
    .join('');
  const why = a.why || `${a.changedFiles} ${a.changedFiles === 1 ? 'file' : 'files'} changed.`;
  const tint = erase ? pal.del : pal.add;
  const css = `
  .view { position: absolute; inset: 0; perspective: 1800px; }
  .world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
  .card { position: absolute; }
  .kick { font: 700 22px ${MONO}; letter-spacing: 8px; color: ${pal.accent}; }
  .title { left: 0; top: 0; width: 1500px; }
  .title h1 { font-size: 104px; font-weight: 800; letter-spacing: -3px; line-height: 1.02; margin-top: 26px;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .stats { left: 1750px; top: 60px; font-family: ${MONO}; }
  .stats .n { font-size: 150px; font-weight: 800; letter-spacing: -6px; line-height: 1; white-space: nowrap; }
  .p { color: ${pal.add}; } .m { color: ${pal.del}; }
  .stats .c { font-size: 26px; color: ${pal.muted}; margin-top: 16px; letter-spacing: 2px; }
  .code { left: 120px; top: 620px; width: 1560px; border: 1px solid #26262f; border-radius: 20px; background: #0b0b10; overflow: hidden;
    box-shadow: 0 60px 140px -40px #000, 0 0 0 1px rgba(255,255,255,.03) inset; }
  .code .hd { font: 500 22px ${MONO}; color: #9a9aab; padding: 22px 30px; border-bottom: 1px solid #1e1e26; }
  .code .bd { padding: 18px 0 26px; font: 400 25px/1.62 ${MONO}; }
  .ln { display: flex; white-space: pre; padding-right: 30px; } .ln .g { width: 56px; text-align: center; color: ${tint}; flex: none; }
  .ln.ctx { color: #5d5d6e; } .ln.on { color: #f2f2f5; }
  .ln.on.lit { background: linear-gradient(90deg, ${tint}2e, ${tint}0a); }
  .fig { display: flex; justify-content: center; gap: 80px; font: 800 200px ${MONO}; letter-spacing: -8px; padding: 40px 0; }
  .cur { display: inline-block; width: .6em; height: 1.05em; background: ${pal.accent}; vertical-align: -.15em; box-shadow: 0 0 18px ${pal.accent}; }
  .files { left: 1850px; top: 700px; width: 900px; font-family: ${MONO}; }
  .files .f { display: flex; gap: 22px; font-size: 30px; padding: 16px 0; border-bottom: 1px solid ${pal.light ? '#0000001a' : '#1c1c24'}; opacity: 0; }
  .files .f span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .files b { color: ${pal.add}; font-weight: 500; } .files i { color: ${pal.del}; font-style: normal; }
  .why { left: 1850px; top: 1380px; width: 1100px; opacity: 0; }
  .why .w { font-size: ${why.length <= 14 ? 120 : 60}px; font-weight: 800; letter-spacing: ${why.length <= 14 ? -4 : -1}px; line-height: 1.08; margin-top: 20px;
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .stamp { position: absolute; left: 50%; top: 50%; font: 800 150px ${display}; letter-spacing: 10px; color: ${pal.accent}; text-transform: uppercase;
    border: 8px solid ${pal.accent}; padding: 10px 50px; transform: translate(-50%,-50%); opacity: 0; white-space: nowrap;
    text-shadow: 0 0 40px ${pal.accent}; box-shadow: 0 0 60px ${pal.accent}55, 0 0 60px ${pal.accent}55 inset; }
  `;
  const tallCss = tall
    ? `
  .title { width: 960px; } .title h1 { font-size: 88px; -webkit-line-clamp: 4; }
  .stats { left: 0; top: 470px; } .stats .n { font-size: 130px; }
  .code { left: 0; top: 800px; width: 1000px; } .code .bd { font-size: 21px; }
  .files { left: 0; top: 1500px; width: 1000px; }
  .why { left: 0; top: 1860px; width: 1000px; }
  .stamp { font-size: 110px; }`
    : '';
  const body = `<div class="fit"><div class="view"><div class="world" id="world">
    <div class="card title"><div class="kick">${KIND_LABEL[a.template]} &nbsp;/&nbsp; ${esc(a.repoFull)} #${a.ref.number}</div><h1>${esc(a.whatSentence)}</h1></div>
    <div class="card stats"><div class="n"><span class="p">+${a.additions}</span> <span class="m">&minus;${a.deletions}</span></div>
      <div class="c">${a.changedFiles} FILES &middot; ${a.commitCount} ${a.commitCount === 1 ? 'COMMIT' : 'COMMITS'} &middot; ${esc(a.author.toUpperCase())}</div></div>
    <div class="card code" id="code"><div class="hd">${h ? esc(h.file) : 'lines changed'}</div><div class="bd">${codeBody}</div></div>
    <div class="card files">${files}</div>
    <div class="card why" id="why"><div class="kick">WHY</div><div class="w">${esc(why)}</div></div>
  </div><div class="stamp" id="stamp">${esc(stateWord(a))}</div></div></div><span class="cur" id="cur"></span>`;
  return filmPage({ a, theme: o.theme, style: 'onetake', width: o.width, height: o.height, durationMs: o.durationMs, pal, data: { total, erase }, js: JS, css: css + tallCss, body, markAt: 17600 });
}
