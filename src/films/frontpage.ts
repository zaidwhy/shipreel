// Film "frontpage": the PR spins in as a newspaper front page. The camera reads the
// headline, the code photo and the file table, then a stamp with the PR's state lands.
// Every word on the page is taken from the PR; none is filler.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { esc, filmPage, palette, patchHunks, stateWord, type CueTime } from './shell.js';

const MAX_QUOTES = 8;
const MAX_QUOTE = 220;
const DOC_FILE = /\.(md|mdx|rst|txt|adoc)$/i;
const COMMENT = /^\s*(\/\/|\*|#|\/\*\*?)\s?/;

// Added prose from docs and comments reads as the article body; code lines do not.
export function frontPageCopy(a: Analysis): string[] {
  const facts = [
    `${a.author} opened pull request #${a.ref.number} against ${a.repoFull}.`,
    `It changes ${a.changedFiles} ${a.changedFiles === 1 ? 'file' : 'files'}, adding ${a.additions} lines and removing ${a.deletions}, over ${a.commitCount} ${a.commitCount === 1 ? 'commit' : 'commits'}.`,
  ];
  const big = [...a.topFiles].sort((x, y) => y.changes - x.changes)[0];
  if (big) facts.push(`The largest change lands in ${big.filename}, with ${big.additions} lines added and ${big.deletions} removed.`);
  if (a.why) facts.push(/[.!?]$/.test(a.why) ? a.why : `${a.why}.`);
  facts.push(`The pull request is ${stateWord(a)}.`);
  const quotes: string[] = [];
  for (const f of a.topFiles) {
    const doc = DOC_FILE.test(f.filename);
    for (const l of patchHunks(f.patch).flat()) {
      if (l.kind !== 'add' || (!doc && !COMMENT.test(l.text))) continue;
      const s = l.text.replace(COMMENT, '').replace(/^[\s>*-]+/, '').replace(/`/g, '').trim();
      if (s.length > 30 && / [a-z]+ /.test(s) && !/[{};]$/.test(s)) quotes.push(s.slice(0, MAX_QUOTE));
      if (quotes.length >= MAX_QUOTES) break;
    }
  }
  return [...facts, ...quotes];
}

function headlineSize(title: string): number {
  if (title.length <= 45) return 150;
  if (title.length <= 80) return 124;
  return 96;
}

export const FRONTPAGE_CUES: CueTime[] = [[0, 3400], [1, 7400], [2, 10000], [3, 13200], [4, 14600]];

const JS = `
  var cam = document.getElementById('cam'), paper = document.getElementById('paper'), stamp = document.getElementById('stamp');
  function centre(id) { var e = document.getElementById(id); return e ? [700 - (e.offsetLeft + e.offsetWidth / 2), 950 - (e.offsetTop + e.offsetHeight / 2)] : [0, 0]; }
  var hd = centre('head'), ph = centre('photo'), bx = centre('cols');
  // [t, scale, x, y, roll, tilt]: the camera reads the page top to bottom, then steps back
  // a tall stage sees the whole page sooner and reads it closer to the page's own width
  var Z = H > W ? [.05, .7, .82, .78, .8, .68, .71] : [.05, .5, 1.12, 1.0, 1.05, .54, .57];
  var KF = [[0, Z[0], 0, 0, -900, 0], [2400, Z[1], 0, 0, -4, 0], [3400, Z[1], 0, 0, -4, 0], [6000, Z[2], hd[0], hd[1], -2, 0], [7400, Z[2], hd[0], hd[1], -2, 0],
    [10000, Z[3], ph[0], ph[1], -1, 0], [11400, Z[3], ph[0], ph[1], -1, 0], [13200, Z[4], bx[0], Math.max(bx[1], -560), -1.5, 0], [14600, Z[5], 0, -20, -3, 9], [20000, Z[6], 0, -20, -3, 9]];
  function at(t, i) {
    if (t <= KF[0][0]) return KF[0][i];
    for (var k = 1; k < KF.length; k++) if (t <= KF[k][0]) { var p = (t - KF[k - 1][0]) / (KF[k][0] - KF[k - 1][0]); return lerp(KF[k - 1][i], KF[k][i], k === 1 ? outCubic(p) : ease(p)); }
    return KF[KF.length - 1][i];
  }
  function draw(t) {
    var land = t > 2400 && t < 2800 ? Math.sin((t - 2400) / 400 * 28) * (1 - (t - 2400) / 400) * 10 : 0;
    var hit = t > 15000 && t < 15400 ? Math.sin((t - 15000) / 400 * 24) * (1 - (t - 15000) / 400) * 8 : 0;
    var blur = t < 2400 ? (1 - outCubic(t / 2400)) * 5 : 0;
    cam.style.transform = 'translate(' + (land + hit) + 'px,' + (land * .6) + 'px)';
    paper.style.transform = 'perspective(2400px) rotateX(' + at(t, 5) + 'deg) scale(' + at(t, 1) + ') rotate(' + at(t, 4) + 'deg) translate(' + at(t, 2) + 'px,' + at(t, 3) + 'px)';
    paper.style.filter = blur > .05 ? 'blur(' + blur.toFixed(2) + 'px)' : 'none';
    var st = prog(t, 14950, 260);
    stamp.style.opacity = st > 0 ? 1 : 0;
    stamp.style.transform = 'rotate(-14deg) scale(' + lerp(2.6, 1, outCubic(st)) + ')';
  }
`;

export function buildFrontPage(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const h = a.signatureHunk;
  const headFont = o.theme.font ? `${o.theme.font}, Bahnschrift, "Arial Narrow", sans-serif` : 'Bahnschrift, "Roboto Condensed", "Arial Narrow", sans-serif';
  const title = a.whatSentence.replace(/\.$/, '');
  const photo = h
    ? `<div class="photo code" id="photo">${h.after.map((l, i) => `<div class="${h.afterChanged[i] ? 'pa' : ''}">${esc(l.replace(/\t/g, '  ')) || '&nbsp;'}</div>`).join('')}</div>
       <div class="cap">${esc(h.file)}, from line ${h.newStart}. ${h.addedCount ? `The ${h.addedCount} new ${h.addedCount === 1 ? 'line' : 'lines'} at the heart of the change.` : 'The heart of the change.'}</div>`
    : `<div class="photo figure" id="photo"><span class="fa">+${a.additions}</span><span class="fd">&minus;${a.deletions}</span></div><div class="cap">The size of the change, in lines.</div>`;
  const rows = a.topFiles.slice(0, 6).map((f) => `<tr><td>${esc(f.filename)}</td><td>+${f.additions}</td><td>-${f.deletions}</td></tr>`).join('');
  const css = `
  .stage { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, ${pal.light ? '#ffffff' : '#1a1720'} 0%, ${pal.bg} 62%); }
  .cam { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
  .paper { position: absolute; left: -700px; top: -950px; width: 1400px; height: 1900px; overflow: hidden; background: #efe9dc; color: #141414;
    padding: 54px 64px; transform-origin: 700px 950px; box-shadow: 0 40px 120px rgba(0,0,0,.6); font-family: Georgia, 'Times New Roman', serif; }
  .paper:after { content: ''; position: absolute; inset: 0; opacity: .35; mix-blend-mode: multiply; pointer-events: none;
    background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><filter id='p'><feTurbulence type='fractalNoise' baseFrequency='.02' numOctaves='4'/><feColorMatrix values='0 0 0 0 .55 0 0 0 0 .5 0 0 0 0 .42 0 0 0 .6 0'/></filter><rect width='400' height='400' filter='url(%23p)'/></svg>"); }
  .top { display: flex; justify-content: space-between; font: 700 20px Georgia, serif; letter-spacing: 3px; text-transform: uppercase; border-bottom: 2px solid #141414; padding-bottom: 12px; }
  .mast { font-family: 'Old English Text MT', 'UnifrakturCook', Georgia, serif; font-size: 150px; text-align: center; line-height: 1.05; margin: 18px 0 6px; }
  .rule2 { border-top: 5px double #141414; margin-bottom: 26px; }
  .head { font-family: ${headFont}; font-stretch: condensed; font-weight: 700; font-size: ${headlineSize(title)}px; line-height: .92;
    text-transform: uppercase; letter-spacing: -1px; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .deck { font: italic 40px Georgia, serif; margin: 26px 0 30px; line-height: 1.25; }
  .photo { background: #111; color: #d8d8d8; height: 470px; overflow: hidden; position: relative; filter: grayscale(1) contrast(1.15); }
  .photo.code { font: 22px "JetBrains Mono", "Cascadia Code", Consolas, monospace; padding: 28px 36px; line-height: 1.42; white-space: pre; }
  .photo .pa { color: #fff; }
  .photo.figure { display: flex; align-items: center; justify-content: center; gap: 80px; font: 800 220px Georgia, serif; color: #eee; }
  .photo:after { content: ''; position: absolute; inset: 0; background: radial-gradient(circle, rgba(239,233,220,.22) 1.1px, transparent 1.5px); background-size: 5px 5px; }
  .cap { font: italic 20px Georgia, serif; margin: 10px 0 26px; color: #333; }
  .cols { column-count: 3; column-gap: 44px; font: 22px/1.42 Georgia, serif; text-align: justify; hyphens: auto; overflow-wrap: anywhere; }
  .cols p { margin-bottom: 12px; }
  .cols p.lead:first-letter { float: left; font-size: 84px; line-height: .8; padding: 6px 8px 0 0; font-weight: 700; }
  .box { break-inside: avoid; border: 2px solid #141414; padding: 14px 16px; margin: 4px 0 14px; font: 17px "JetBrains Mono", Consolas, monospace; }
  .box b { display: block; font: 700 18px Georgia, serif; letter-spacing: 2px; margin-bottom: 6px; }
  .box table { width: 100%; border-collapse: collapse; } .box td { padding: 2px 0; overflow-wrap: anywhere; } .box td + td { text-align: right; width: 56px; }
  .stamp { position: absolute; left: 380px; top: 300px; font: 800 190px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; color: ${pal.accent};
    border: 12px solid ${pal.accent}; padding: 6px 40px; letter-spacing: 10px; border-radius: 14px; opacity: 0; mix-blend-mode: multiply; text-transform: uppercase;
    -webkit-mask-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='s'><feTurbulence type='fractalNoise' baseFrequency='.08' numOctaves='3'/><feColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1.6 1.45'/></filter><rect width='300' height='300' filter='url(%23s)'/></svg>"); }
  .stamp small { display: block; font: 700 30px "JetBrains Mono", Consolas, monospace; letter-spacing: 4px; text-align: center; }
  `;
  const copy = frontPageCopy(a);
  const body = `<div class="fit"><div class="stage"><div class="cam" id="cam"><div class="paper" id="paper">
  <div class="top"><span>${esc(a.repoFull)}</span><span>Pull request No. ${a.ref.number}</span><span>${a.commitCount} ${a.commitCount === 1 ? 'commit' : 'commits'}</span></div>
  <div class="mast">The Daily Diff</div><div class="rule2"></div>
  <div class="head" id="head">${esc(title)}</div>
  <div class="deck">${a.additions} lines in, ${a.deletions} out, across ${a.changedFiles} ${a.changedFiles === 1 ? 'file' : 'files'}.${a.why ? ` ${esc(a.why.replace(/[.!?]$/, ''))}.` : ''}</div>
  ${photo}
  <div class="cols" id="cols"><div class="box"><b>IN THIS EDITION</b><table>${rows}</table></div>${copy.map((p, i) => `<p${i === 0 ? ' class="lead"' : ''}>${esc(p)}</p>`).join('')}</div>
  <div class="stamp" id="stamp">${esc(stateWord(a))}<small>#${a.ref.number}</small></div>
  </div></div></div></div>`;
  return filmPage({ a, theme: o.theme, style: 'frontpage', width: o.width, height: o.height, durationMs: o.durationMs, pal, data: null, js: JS, css, body, markAt: 17000 });
}
