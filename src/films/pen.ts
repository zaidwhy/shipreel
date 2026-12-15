// Film "pen": one pen of light draws the PR as git history. It runs along main, splits
// off into the branch, drops a node per commit, and comes back into main only if the PR
// was merged; an open or closed PR leaves the branch hanging. The title is drawn by the
// same light, then the numbers, the files and the reason land beside the line.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { MONO, displayStack, esc, filmPage, palette, stateWord, type CueTime } from './shell.js';

const TITLE_LINE = 26;
const TITLE_LINES = 3;
const MAX_NODES = 9;
const MAX_FILES = 4;
const FILE_CHARS = 24;
const WHY_CHARS = 70;

const MERGED_PATH = 'M 300 760 C 430 760 430 540 580 540 L 1340 540 C 1490 540 1490 760 1620 760';
const OPEN_PATH = 'M 300 760 C 430 760 430 540 580 540 L 1500 540';

// Title lines broken at a word; the last line takes an ellipsis when the title runs over.
export function penTitle(s: string): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > TITLE_LINE && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length <= TITLE_LINES) return lines;
  const kept = lines.slice(0, TITLE_LINES);
  kept[TITLE_LINES - 1] = `${kept[TITLE_LINES - 1].slice(0, TITLE_LINE - 1)}…`;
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
    cam.setAttribute('transform', 'translate(960 540) scale(' + z + ') translate(-960 -540) translate(' + (-40 * ease(t / 20000)) + ' 0)');
  }
`;

export function buildPen(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const display = displayStack(o.theme);
  const title = penTitle(a.whatSentence.replace(/\.$/, ''));
  const ttl = title.map((l, i) => `<tspan x="160"${i ? ' dy="92"' : ''}>${esc(l)}</tspan>`).join('');
  const files = a.topFiles
    .slice(0, MAX_FILES)
    .map((f, i) => `<g class="fr"><text class="lbl" x="1400" y="${200 + i * 46}">${esc(cutLeft(f.filename, FILE_CHARS))}</text><text class="lbl" x="1860" y="${200 + i * 46}" text-anchor="end"><tspan fill="${pal.add}">+${f.additions}</tspan> <tspan fill="${pal.del}">-${f.deletions}</tspan></text></g>`)
    .join('');
  const why = a.why ? cut(a.why, WHY_CHARS) : '';
  const word = a.merged ? { x: 1620, y: 880 } : { x: 1500, y: 490 };
  const css = `
  svg { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; }
  .lbl { font: 500 22px ${MONO}; fill: ${pal.muted}; letter-spacing: 3px; }
  .ttl { font: 700 84px ${display}; letter-spacing: -2px; }
  .big { font: 800 64px ${MONO}; letter-spacing: -2px; }
  `;
  const body = `<div class="fit"><svg viewBox="0 0 1920 1080">
  <defs><filter id="glow" filterUnits="userSpaceOnUse" x="-100" y="-100" width="2120" height="1280"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <radialGradient id="flash"><stop offset="0" stop-color="${pal.light ? pal.accent : pal.text}"/><stop offset=".25" stop-color="${pal.accent}" stop-opacity=".9"/><stop offset="1" stop-color="${pal.accent}" stop-opacity="0"/></radialGradient></defs>
  <g id="cam">
  <path id="mA" d="M -20 760 L 300 760" stroke="${pal.text}" stroke-width="2.2" fill="none" filter="url(#glow)"/>
  <path id="mM" d="M 300 760 L 1620 760" stroke="${pal.text}" stroke-width="1.4" fill="none" opacity=".28"/>
  <path id="mB" d="M 1620 760 L 1940 760" stroke="${pal.text}" stroke-width="2.2" fill="none" filter="url(#glow)" opacity="${a.merged ? 1 : 0.28}"/>
  <path id="br" d="${a.merged ? MERGED_PATH : OPEN_PATH}" stroke="${pal.accent}" stroke-width="3" fill="none" filter="url(#glow)"/>
  <g id="nodes"></g>
  <text class="lbl" x="60" y="805">main</text>
  <text class="lbl" id="blbl" x="600" y="505">${esc(a.repoFull)} #${a.ref.number} &#183; ${esc(a.author)}</text>
  <text class="ttl" id="ttl" x="160" y="${title.length > 2 ? 190 : 230}" fill="${pal.text}" fill-opacity="0" stroke="${pal.text}" stroke-width="1.4">${ttl}</text>
  <text class="big" id="st" x="600" y="680" fill="${pal.text}"><tspan fill="${pal.add}">+${a.additions}</tspan> <tspan fill="${pal.del}">&#8722;${a.deletions}</tspan><tspan class="lbl" dx="30">${a.changedFiles} ${a.changedFiles === 1 ? 'file' : 'files'} &#183; ${a.commitCount} ${a.commitCount === 1 ? 'commit' : 'commits'}</tspan></text>
  ${files}
  <circle id="fl" r="0" fill="url(#flash)"/>
  <text class="big" id="mg" x="${word.x}" y="${word.y}" text-anchor="middle" fill="${pal.accent}">${esc(stateWord(a).toUpperCase())}</text>
  <text class="lbl" id="why" x="1860" y="960" text-anchor="end">${esc(why)}</text>
  <circle id="tip" r="9" fill="${pal.text}" filter="url(#glow)"/>
  <circle id="pulse" r="12" fill="${pal.accent}" filter="url(#glow)" opacity="0"/>
  </g></svg></div>`;
  const data = { merged: a.merged, nodes: Math.max(1, Math.min(a.commitCount, MAX_NODES)) };
  return filmPage({ a, theme: o.theme, style: 'pen', width: o.width, height: o.height, durationMs: o.durationMs, pal, data, js: JS, css, body });
}
