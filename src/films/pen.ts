// Film "pen": one pen of light draws the PR as git history. It runs along main, splits
// off into the branch, drops a node per commit, and comes back into main only if the PR
// was merged; an open or closed PR leaves the branch hanging. The title is drawn by the
// same light, then the numbers, the files and the reason land beside the line.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { MONO, displayStack, esc, filmPage, palette, stageSize, stateWord, type CueTime } from './shell.js';

const TITLE_LINES = 3;
const MAX_NODES = 9;
const MAX_FILES = 4;
const FILE_CHARS = 24;
const WHY_CHARS = 70;

// Where everything sits: main runs left to right on a wide stage and top to bottom on a tall
// one, with the branch bowing out beside it and the text in the space the branch leaves.
interface PenLayout {
  w: number;
  h: number;
  main: [string, string, string]; // before the split, under the branch, after the merge
  merged: string;
  open: string;
  mainLbl: [number, number];
  blbl: [number, number];
  title: { x: number; y: number; y3: number; size: number; lineH: number; perLine: number };
  stats: [number, number];
  meta: [number, number] | null; // its own line on a tall stage; beside the numbers otherwise
  files: { x: number; end: number; y: number; chars: number };
  word: { merged: [number, number]; open: [number, number]; anchor: 'middle' | 'start' };
  why: { x: number; y: number; anchor: 'end' | 'start'; chars: number };
}

const WIDE: PenLayout = {
  w: 1920, h: 1080,
  main: ['M -20 760 L 300 760', 'M 300 760 L 1620 760', 'M 1620 760 L 1940 760'],
  merged: 'M 300 760 C 430 760 430 540 580 540 L 1340 540 C 1490 540 1490 760 1620 760',
  open: 'M 300 760 C 430 760 430 540 580 540 L 1500 540',
  mainLbl: [60, 805], blbl: [600, 505],
  title: { x: 160, y: 230, y3: 190, size: 84, lineH: 92, perLine: 26 },
  stats: [600, 680], meta: null,
  files: { x: 1400, end: 1860, y: 200, chars: FILE_CHARS },
  word: { merged: [1620, 880], open: [1500, 490], anchor: 'middle' },
  why: { x: 1860, y: 960, anchor: 'end', chars: WHY_CHARS },
};

const TALL: PenLayout = {
  w: 1080, h: 1920,
  main: ['M 200 440 L 200 620', 'M 200 620 L 200 1500', 'M 200 1500 L 200 1940'],
  merged: 'M 200 620 C 200 720 440 720 440 820 L 440 1300 C 440 1400 200 1400 200 1500',
  open: 'M 200 620 C 200 720 440 720 440 820 L 440 1380',
  mainLbl: [224, 470], blbl: [480, 800],
  title: { x: 80, y: 210, y3: 170, size: 72, lineH: 80, perLine: 22 },
  stats: [480, 940], meta: [480, 990],
  files: { x: 480, end: 1000, y: 1070, chars: 18 },
  word: { merged: [480, 1540], open: [480, 1400], anchor: 'start' },
  why: { x: 80, y: 1760, anchor: 'start', chars: 54 },
};

// Title lines broken at a word; the last line takes an ellipsis when the title runs over.
export function penTitle(s: string, perLine = WIDE.title.perLine): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > perLine && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length <= TITLE_LINES) return lines;
  const kept = lines.slice(0, TITLE_LINES);
  kept[TITLE_LINES - 1] = `${kept[TITLE_LINES - 1].slice(0, perLine - 1)}…`;
  return kept;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const cutLeft = (s: string, n: number) => (s.length > n ? `…${s.slice(s.length - n + 1)}` : s);

export const PEN_CUES: CueTime[] = [[0, 2400], [1, 5600], [3, 7000], [4, 9200]];

const JS = `
  var $ = function (id) { return document.getElementById(id); };
  var mA = $('mA'), mM = $('mM'), mB = $('mB'), br = $('br'), tip = $('tip'), pulse = $('pulse'), cam = $('cam');
  var ttl = $('ttl'), st = $('st'), fl = $('fl'), mg = $('mg'), why = $('why'), blbl = $('blbl');
  var fls = [].slice.call(document.querySelectorAll('.fr'));
  var MERGED = DATA.merged, N = DATA.nodes;
  var LA = mA.getTotalLength(), LM = mM.getTotalLength(), LB = mB.getTotalLength(), BL = br.getTotalLength();
  var end = br.getPointAtLength(BL);
  fl.setAttribute('cx', end.x); fl.setAttribute('cy', end.y);
  var ng = $('nodes'), dots = [];
  for (var i = 0; i < N; i++) {
    var at = 0.30 + 0.40 * (i + 0.5) / N, p = br.getPointAtLength(BL * at);
    var c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); c.setAttribute('fill', C.bg); c.setAttribute('stroke', C.accent); c.setAttribute('stroke-width', 3); c.setAttribute('filter', 'url(#glow)');
    ng.appendChild(c); dots.push({ c: c, at: at });
  }
  [[mA, LA], [mM, LM], [mB, LB], [br, BL]].forEach(function (x) { x[0].style.strokeDasharray = x[1]; x[0].style.strokeDashoffset = x[1]; });
  var TL = 6000; ttl.style.strokeDasharray = TL;
  // the whole route the light took, for the closing pulse
  function route(u) {
    var total = LA + BL + (MERGED ? LB : 0), d = u * total;
    if (d <= LA) return mA.getPointAtLength(d);
    if (d <= LA + BL) return br.getPointAtLength(d - LA);
    return mB.getPointAtLength(d - LA - BL);
  }
  function draw(t) {
    var a1 = ease(prog(t, 0, 1600)), b = ease(prog(t, 1600, 6600)), a2 = MERGED ? ease(prog(t, 8200, 2000)) : b;
    mA.style.strokeDashoffset = LA * (1 - a1); mM.style.strokeDashoffset = LM * (1 - b); mB.style.strokeDashoffset = LB * (1 - a2);
    br.style.strokeDashoffset = BL * (1 - b);
    var pt = MERGED && t >= 8200 ? mB.getPointAtLength(LB * a2) : b > 0 ? br.getPointAtLength(BL * b) : mA.getPointAtLength(LA * a1);
    tip.setAttribute('cx', pt.x); tip.setAttribute('cy', pt.y);
    tip.style.opacity = MERGED ? 1 - prog(t, 10200, 400) : 1 - prog(t, 8400, 600);
    var u = prog(t, 11500, 3000), pp = route(ease(u));
    pulse.setAttribute('cx', pp.x); pulse.setAttribute('cy', pp.y); pulse.style.opacity = u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
    var along = (ease(u) * (LA + BL + (MERGED ? LB : 0)) - LA) / BL;
    for (var i = 0; i < dots.length; i++) {
      var on = b >= dots[i].at, q = prog(t, 1600 + 6600 * dots[i].at, 400), hot = u > 0 && u < 1 && Math.abs(along - dots[i].at) < .05;
      dots[i].c.setAttribute('r', on ? 11 * outBack(q) * (hot ? 1.5 : 1) : 0);
    }
    var w = prog(t, 2400, 3600); ttl.style.strokeDashoffset = TL * (1 - ease(w)); ttl.style.fillOpacity = prog(t, 5200, 1000);
    blbl.style.opacity = prog(t, 2800, 600);
    var s = prog(t, 5600, 800); st.style.opacity = s; st.setAttribute('transform', 'translate(0,' + (1 - outExpo(s)) * 24 + ')');
    for (var k = 0; k < fls.length; k++) { var fq = outExpo(prog(t, 7000 + k * 200, 700)); fls[k].style.opacity = fq; fls[k].setAttribute('transform', 'translate(' + (40 * (1 - fq)) + ',0)'); }
    var f = prog(t, 8200, 1000); fl.setAttribute('r', f > 0 && f < 1 ? 40 + 560 * outExpo(f) : 0); fl.style.opacity = 1 - f;
    var g = prog(t, 8500, 800); mg.style.opacity = g; mg.setAttribute('transform', 'translate(0,' + (1 - outExpo(g)) * 30 + ')');
    why.style.opacity = prog(t, 9200, 800);
    var z = 1 + 0.07 * ease(t / 20000);
    var drift = -40 * ease(t / 20000);
    cam.setAttribute('transform', 'translate(' + W / 2 + ' ' + H / 2 + ') scale(' + z + ') translate(' + (-W / 2) + ' ' + (-H / 2) + ') translate(' + (H > W ? '0 ' + drift : drift + ' 0') + ')');
  }
`;

export function buildPen(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const display = displayStack(o.theme);
  const L = stageSize(o.width, o.height).portrait ? TALL : WIDE;
  const title = penTitle(a.whatSentence.replace(/\.$/, ''), L.title.perLine);
  const ttl = title.map((l, i) => `<tspan x="${L.title.x}"${i ? ` dy="${L.title.lineH}"` : ''}>${esc(l)}</tspan>`).join('');
  const files = a.topFiles
    .slice(0, MAX_FILES)
    .map((f, i) => `<g class="fr"><text class="lbl" x="${L.files.x}" y="${L.files.y + i * 46}">${esc(cutLeft(f.filename, L.files.chars))}</text><text class="lbl" x="${L.files.end}" y="${L.files.y + i * 46}" text-anchor="end"><tspan fill="${pal.add}">+${f.additions}</tspan> <tspan fill="${pal.del}">-${f.deletions}</tspan></text></g>`)
    .join('');
  const why = a.why ? cut(a.why, L.why.chars) : '';
  const word = a.merged ? L.word.merged : L.word.open;
  const meta = `${a.changedFiles} ${a.changedFiles === 1 ? 'file' : 'files'} &#183; ${a.commitCount} ${a.commitCount === 1 ? 'commit' : 'commits'}`;
  const css = `
  svg { position: absolute; left: 0; top: 0; width: ${L.w}px; height: ${L.h}px; }
  .lbl { font: 500 22px ${MONO}; fill: ${pal.muted}; letter-spacing: 3px; }
  .ttl { font: 700 ${L.title.size}px ${display}; letter-spacing: -2px; }
  .big { font: 800 64px ${MONO}; letter-spacing: -2px; }
  `;
  const body = `<div class="fit"><svg viewBox="0 0 ${L.w} ${L.h}">
  <defs><filter id="glow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="${L.w + 200}" height="${L.h + 200}"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <radialGradient id="flash"><stop offset="0" stop-color="${pal.light ? pal.accent : pal.text}"/><stop offset=".25" stop-color="${pal.accent}" stop-opacity=".9"/><stop offset="1" stop-color="${pal.accent}" stop-opacity="0"/></radialGradient></defs>
  <g id="cam">
  <path id="mA" d="${L.main[0]}" stroke="${pal.text}" stroke-width="2.2" fill="none" filter="url(#glow)"/>
  <path id="mM" d="${L.main[1]}" stroke="${pal.text}" stroke-width="1.4" fill="none" opacity=".28"/>
  <path id="mB" d="${L.main[2]}" stroke="${pal.text}" stroke-width="2.2" fill="none" filter="url(#glow)" opacity="${a.merged ? 1 : 0.28}"/>
  <path id="br" d="${a.merged ? L.merged : L.open}" stroke="${pal.accent}" stroke-width="3" fill="none" filter="url(#glow)"/>
  <g id="nodes"></g>
  <text class="lbl" x="${L.mainLbl[0]}" y="${L.mainLbl[1]}">main</text>
  <text class="lbl" id="blbl" x="${L.blbl[0]}" y="${L.blbl[1]}">${esc(a.repoFull)} #${a.ref.number} &#183; ${esc(a.author)}</text>
  <text class="ttl" id="ttl" x="${L.title.x}" y="${title.length > 2 ? L.title.y3 : L.title.y}" fill="${pal.text}" fill-opacity="0" stroke="${pal.text}" stroke-width="1.4">${ttl}</text>
  <g id="st"><text class="big" x="${L.stats[0]}" y="${L.stats[1]}" fill="${pal.text}"><tspan fill="${pal.add}">+${a.additions}</tspan> <tspan fill="${pal.del}">&#8722;${a.deletions}</tspan>${L.meta ? '' : `<tspan class="lbl" dx="30">${meta}</tspan>`}</text>${L.meta ? `<text class="lbl" x="${L.meta[0]}" y="${L.meta[1]}">${meta}</text>` : ''}</g>
  ${files}
  <circle id="fl" r="0" fill="url(#flash)"/>
  <text class="big" id="mg" x="${word[0]}" y="${word[1]}" text-anchor="${L.word.anchor}" fill="${pal.accent}">${esc(stateWord(a).toUpperCase())}</text>
  <text class="lbl" id="why" x="${L.why.x}" y="${L.why.y}" text-anchor="${L.why.anchor}">${esc(why)}</text>
  <circle id="tip" r="9" fill="${pal.text}" filter="url(#glow)"/>
  <circle id="pulse" r="12" fill="${pal.accent}" filter="url(#glow)" opacity="0"/>
  </g></svg></div>`;
  const data = { merged: a.merged, nodes: Math.max(1, Math.min(a.commitCount, MAX_NODES)) };
  return filmPage({ a, theme: o.theme, style: 'pen', width: o.width, height: o.height, durationMs: o.durationMs, pal, data, js: JS, css, body });
}
