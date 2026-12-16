// Film "rewrite": the real before-code rewrites itself. Removed tokens burn away,
// surviving tokens glide to their new places, new tokens assemble from the dust,
// then the finished code breaks into dots that swarm into the PR title.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { filmPage, palette, patchHunks, stateWord, type DiffLine, type CueTime } from './shell.js';

const MAX_ROWS = 16;
const FOLD_AT = 62;

interface Pick {
  file: string;
  add: number;
  del: number;
  before: DiffLine[];
  after: DiffLine[];
}

// A hunk that both removes and adds shows the rewrite best; a small one stays readable.
export function pickRewriteHunk(a: Analysis): Pick | null {
  let best: { score: number; pick: Pick } | null = null;
  // The signature hunk is the change the PR is about (and the one --hunk names), so it wins
  // whenever its file is among the key files; balance only decides when it is not.
  const sig = a.signatureHunk;
  const sigLine = sig && (sig.after.find((_, i) => sig.afterChanged[i]) ?? sig.before.find((_, i) => sig.beforeChanged[i]));
  const sigText = sigLine?.replace(/\t/g, '  ');
  for (const f of a.topFiles) {
    for (const hunk of patchHunks(f.patch)) {
      const changed = hunk.map((l, i) => (l.kind === 'ctx' ? -1 : i)).filter((i) => i >= 0);
      if (!changed.length) continue;
      const lo = Math.max(0, changed[0] - 2);
      const win = hunk.slice(lo, Math.min(hunk.length, changed[changed.length - 1] + 3)).slice(0, MAX_ROWS);
      const adds = win.filter((l) => l.kind === 'add').length;
      const dels = win.filter((l) => l.kind === 'del').length;
      // balance matters more than size: three lines out and three in beats one in and nine out
      const isSig = f.filename === sig?.file && sigText !== undefined && hunk.some((l) => l.kind !== 'ctx' && l.text === sigText);
      const score = (isSig ? 10000 : 0) + (adds && dels ? 1000 : 0) + Math.min(adds, dels) * 20 + Math.min(adds + dels, 12) * 5 - Math.max(0, win.length - 12);
      if (!best || score > best.score) {
        best = {
          score,
          pick: {
            file: f.filename,
            add: f.additions,
            del: f.deletions,
            before: win.filter((l) => l.kind !== 'add'),
            after: win.filter((l) => l.kind !== 'del'),
          },
        };
      }
    }
  }
  if (!best) return null;
  const all = [...best.pick.before, ...best.pick.after].filter((l) => l.text.trim());
  const indent = Math.min(...all.map((l) => l.text.match(/^ */)![0].length));
  const shape = (lines: DiffLine[]) => lines.flatMap((l) => fold({ kind: l.kind, text: l.text.slice(indent) })).slice(0, MAX_ROWS);
  return { ...best.pick, before: shape(best.pick.before), after: shape(best.pick.after) };
}

// Long lines fold at a comma so the code stays legible at 34px on a 1920 stage.
function fold(l: DiffLine): DiffLine[] {
  if (l.text.length <= FOLD_AT) return [l];
  const cut = l.text.lastIndexOf(', ', FOLD_AT);
  if (cut < 20) return [{ kind: l.kind, text: l.text.slice(0, FOLD_AT - 1) + '…' }];
  const pad = l.text.match(/^ */)![0] + '    ';
  return [{ kind: l.kind, text: l.text.slice(0, cut + 1) }, ...fold({ kind: l.kind, text: pad + l.text.slice(cut + 2) })];
}

export const REWRITE_CUES: CueTime[] = [[2, 2900], [0, 12500], [1, 14600], [4, 16000]];

const JS = `
  var P = DATA.hunk, T_DOTS = 11000, PORT = H > W;
  function toks(lines) {
    var out = [];
    lines.forEach(function (l, li) {
      var re = /[A-Za-z_$][\\w$]*|\\d+|\\s+|[^\\sA-Za-z_$\\d]/g, m;
      while ((m = re.exec(l.text))) if (!/^\\s+$/.test(m[0])) out.push({ s: m[0], line: li, col: m.index, kind: l.kind });
    });
    return out;
  }
  var B = P ? toks(P.before) : [], A = P ? toks(P.after) : [];
  // longest common token run: matched tokens glide, the rest burn away or assemble
  (function () {
    var n = B.length, m = A.length, L = [], i, j;
    for (i = 0; i <= n; i++) L.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) L[i][j] = B[i].s === A[j].s ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    i = 0; j = 0;
    while (i < n && j < m) { if (B[i].s === A[j].s) { B[i].to = A[j]; A[j].from = B[i]; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  })();
  var maxCols = 1, rows = 1;
  if (P) { P.before.concat(P.after).forEach(function (l) { maxCols = Math.max(maxCols, l.text.length); }); rows = Math.max(P.before.length, P.after.length); }
  // the code is set as large as the stage allows: 34px on a wide stage, smaller on a narrow one
  var FS = 34;
  cx.font = '500 34px ' + FM;
  if (maxCols * cx.measureText('M').width > W - 200) FS = Math.max(15, Math.floor(34 * (W - 200) / (maxCols * cx.measureText('M').width)));
  var LH = Math.round(FS * 1.65), CODEF = '500 ' + FS + 'px ' + FM;
  cx.font = CODEF;
  var CW = cx.measureText('M').width;
  var SPAN = maxCols * CW, X0 = (W - SPAN) / 2 + 20, Y0 = (H - rows * LH) / 2 + 30;
  function px(t) { return X0 + t.col * CW; }
  function py(t) { return Y0 + t.line * LH; }
  var R = rng(SEED), parts = [], births = [];
  B.forEach(function (t) { if (t.to) return; for (var c = 0; c < t.s.length; c++) { var x = px(t) + c * CW, y = py(t);
    for (var k = 0; k < 9; k++) parts.push({ x: x + R() * CW, y: y - FS * .75 + R() * FS, vx: 30 + R() * 90, vy: -40 - R() * 120, sw: R() * 6.28, d: 5100 + (x - X0) / SPAN * 700 + R() * 140 }); } });
  A.forEach(function (t) { if (t.from) return; for (var c = 0; c < t.s.length; c++) { var x = px(t) + c * CW, y = py(t);
    for (var k = 0; k < 9; k++) { var src = parts.length ? parts[(R() * parts.length) | 0] : { x: x + (R() - .5) * 900, y: y + (R() - .5) * 500, vx: 0, vy: 0 };
      births.push({ sx: src.x + src.vx * .45, sy: src.y + src.vy * .45, tx: x + R() * CW, ty: y - FS * .75 + R() * FS, d: 5600 + (x - X0) / SPAN * 800 + R() * 100 }); } } });
  // headline: sample the title drawn offscreen into target points
  var TFS = 96, TL;
  cx.font = '800 ' + TFS + 'px ' + FD; TL = wrap(cx, DATA.title, W * .82);
  if (TL.length > 3) { TFS = 72; cx.font = '800 ' + TFS + 'px ' + FD; TL = wrap(cx, DATA.title, W * .84); }
  if (TL.length > 4) { TL = TL.slice(0, 4); TL[3] = TL[3].replace(/\\s*\\S*$/, '') + '\\u2026'; }
  var TLH = TFS * 1.08, TY0 = H / 2 - (TL.length - 1) * TLH / 2 - 40;
  // the numbers sit below the title: one row of four on a wide stage, two rows of two on a tall one
  var STAT_Y = PORT ? H / 2 + 150 : 750, WHY_Y = STAT_Y + (PORT ? 330 : 150);
  var SHIFT = Math.min(0, STAT_Y - 190 - (TY0 + (TL.length - 1) * TLH));
  var TF = '800 ' + TFS + 'px ' + FD;
  var off = document.createElement('canvas'); off.width = W; off.height = H;
  var oc = off.getContext('2d'); oc.font = TF; oc.fillStyle = '#fff';
  TL.forEach(function (s, k) { oc.fillText(s, (W - oc.measureText(s).width) / 2, TY0 + k * TLH); });
  var img = oc.getImageData(0, 0, W, H).data, pts = [];
  for (var y = 0; y < H; y += 4) for (var x = 0; x < W; x += 4) if (img[(y * W + x) * 4 + 3] > 128) pts.push([x, y]);
  var srcChars = [];
  A.forEach(function (t) { for (var c = 0; c < t.s.length; c++) srcChars.push([px(t) + c * CW + CW / 2, py(t) - FS * .3]); });
  var R2 = rng(SEED ^ 0x5bd1e995), dust = !srcChars.length;
  if (dust) for (var q = 0; q < 400; q++) srcChars.push([W / 2 + (R2() - .5) * W * .78, H / 2 + (R2() - .5) * H * .55]);
  var dots = pts.map(function (p) { var s = srcChars[(R2() * srcChars.length) | 0];
    return { sx: s[0], sy: s[1], tx: p[0], ty: p[1], cx: lerp(s[0], p[0], .5) + (R2() - .5) * 700, cy: lerp(s[1], p[1], .5) + (R2() - .5) * 500, d: T_DOTS + (s[0] / W) * 600 + R2() * 200 }; });
  var CTX = mix(C.muted, C.bg, .25), SETTLED = mix(C.add, C.text, .7);
  function lineIn(li, t) { return outCubic(prog(t, 3000 + li * 60, 450)); }

  function draw(t) {
    begin();
    var push = 1 + .05 * ease(prog(t, 2800, 8200));
    cx.translate(W / 2, H / 2); cx.scale(push, push); cx.translate(-W / 2, -H / 2);
    cx.textBaseline = 'alphabetic';
    // opener: who and where, drawn by the pen
    var op = outCubic(prog(t, 100, 700)) * (1 - prog(t, 2300, 500));
    if (op > 0) {
      cx.globalAlpha = op; cx.font = '600 44px ' + FM; cx.fillStyle = C.text;
      var k1 = DATA.repo.toUpperCase() + '   #' + DATA.num; cx.fillText(k1, (W - cx.measureText(k1).width) / 2, H / 2 - 30);
      cx.font = '500 30px ' + FM; cx.fillStyle = C.muted;
      var k2 = DATA.author + '  \\u00b7  ' + DATA.state; cx.fillText(k2, (W - cx.measureText(k2).width) / 2, H / 2 + 56);
      var rw = 640 * ease(prog(t, 300, 1000)); cx.fillStyle = C.accent; cx.fillRect(W / 2 - rw / 2, H / 2 + 6, rw, 3);
    }
    var codeA = 1 - prog(t, T_DOTS, 400);
    if (P && t > 2900 && codeA > 0) {
      cx.font = '500 22px ' + FM;
      cx.globalAlpha = outCubic(prog(t, 2900, 500)) * codeA; cx.fillStyle = C.muted; cx.fillText(P.file, X0 - 48, Y0 - LH - 12);
      var chip = outBack(prog(t, 7400, 500));
      if (chip > 0) { cx.globalAlpha = clamp(chip) * codeA; var cp = X0 - 48 + cx.measureText(P.file).width + 28;
        cx.fillStyle = C.add; cx.fillText('+' + P.add, cp, Y0 - LH - 12); cx.fillStyle = C.del; cx.fillText('-' + P.del, cp + cx.measureText('+' + P.add + '  ').width, Y0 - LH - 12); }
      var band = prog(t, 4100, 400) * (1 - prog(t, 5200, 600));
      P.before.forEach(function (l, li) { if (l.kind !== 'del') return; var al = band * lineIn(li, t);
        cx.globalAlpha = 1; cx.fillStyle = rgba(C.del, .12 * al); cx.fillRect(X0 - 60, Y0 + li * LH - LH * .72, SPAN + 120, LH);
        cx.fillStyle = rgba(C.del, al); cx.fillRect(X0 - 60, Y0 + li * LH - LH * .72, 3, LH); });
      P.after.forEach(function (l, li) { if (l.kind !== 'add') return; var al = prog(t, 6500, 700) * codeA;
        cx.globalAlpha = 1; cx.fillStyle = rgba(C.add, .08 * al); cx.fillRect(X0 - 60, Y0 + li * LH - LH * .72, SPAN + 120, LH);
        cx.fillStyle = rgba(C.add, al); cx.fillRect(X0 - 60, Y0 + li * LH - LH * .72, 3, LH); });
      cx.font = CODEF;
      B.forEach(function (tk, k) { if (!tk.to) return; var p = ease(prog(t, 5400 + k * 8, 1200));
        cx.globalAlpha = lineIn(tk.line, t) * codeA; cx.fillStyle = tk.kind === 'ctx' && tk.to.kind === 'ctx' ? CTX : C.text;
        cx.fillText(tk.s, lerp(px(tk), px(tk.to), p), lerp(py(tk), py(tk.to), p)); });
      B.forEach(function (tk) { if (tk.to) return; for (var c = 0; c < tk.s.length; c++) { var x = px(tk) + c * CW;
        var al = (1 - prog(t, 5100 + (x - X0) / SPAN * 700, 180)) * lineIn(tk.line, t); if (al <= 0) continue;
        cx.globalAlpha = al; cx.fillStyle = t > 4100 ? mix(C.del, C.text, .45) : C.text; cx.fillText(tk.s[c], x, py(tk)); } });
      cx.globalCompositeOperation = GLOW;
      parts.forEach(function (p) { var u = (t - p.d) / 1300; if (u < 0 || u > 1.1) return;
        cx.globalAlpha = (1 - u / 1.1) * .9; cx.fillStyle = u < .25 ? mix(C.del, C.text, .6) : C.del;
        cx.fillRect(p.x + p.vx * u + Math.sin(p.sw + u * 6) * 10, p.y + p.vy * u - 40 * u * u, 2.2, 2.2); });
      births.forEach(function (p) { var u = prog(t, p.d, 900); if (u <= 0 || u >= 1) return; var e = outExpo(u);
        cx.globalAlpha = 1 - u * .6; cx.fillStyle = u > .6 ? C.text : C.add; cx.fillRect(lerp(p.sx, p.tx, e), lerp(p.sy, p.ty, e), 2.2, 2.2); });
      cx.globalCompositeOperation = 'source-over';
      A.forEach(function (tk) { if (tk.from) return; for (var c = 0; c < tk.s.length; c++) { var x = px(tk) + c * CW, st = 5600 + (x - X0) / SPAN * 800 + 700;
        var u = prog(t, st, 300); if (u <= 0) continue; var settle = prog(t, st + 300, 1300);
        cx.globalAlpha = u * codeA; cx.shadowColor = C.add; cx.shadowBlur = C.light ? 0 : 26 * (1 - settle);
        cx.fillStyle = mix(C.add, SETTLED, settle); cx.fillText(tk.s[c], x, py(tk)); } });
      cx.shadowBlur = 0; cx.font = '600 30px ' + FM;
      P.before.forEach(function (l, li) { if (l.kind !== 'del') return; cx.globalAlpha = lineIn(li, t) * (1 - prog(t, 5100, 250)); cx.fillStyle = C.del; cx.fillText('-', X0 - 40, Y0 + li * LH); });
      P.after.forEach(function (l, li) { if (l.kind !== 'add') return; cx.globalAlpha = prog(t, 6400, 400) * codeA; cx.fillStyle = C.add; cx.fillText('+', X0 - 40, Y0 + li * LH); });
    }
    cx.globalAlpha = 1;
    var crisp = prog(t, T_DOTS + 1500, 600);
    if (dust && t > 2900 && t < T_DOTS) {
      cx.globalCompositeOperation = GLOW; var da = outCubic(prog(t, 2900, 1200));
      dots.forEach(function (d, k) { if (k % 3) return; cx.globalAlpha = .45 * da; cx.fillStyle = k % 2 ? C.add : C.text;
        cx.fillRect(d.sx + Math.sin(t / 900 + k) * 14, d.sy + Math.cos(t / 1100 + k) * 10, 2, 2); });
      cx.globalCompositeOperation = 'source-over';
    }
    var sh = SHIFT * ease(prog(t, 14000, 1000));
    if (t > T_DOTS && crisp < 1) {
      cx.globalCompositeOperation = GLOW;
      dots.forEach(function (d) { var u = prog(t, d.d, 1200);
        if (u <= 0) { cx.globalAlpha = .5; cx.fillStyle = SETTLED; cx.fillRect(d.sx, d.sy, 2, 2); return; }
        var e = ease(u), q = 1 - e;
        cx.globalAlpha = (1 - crisp) * .85; cx.fillStyle = u < .7 ? C.add : C.text;
        cx.fillRect(q * q * d.sx + 2 * q * e * d.cx + e * e * d.tx, q * q * d.sy + 2 * q * e * d.cy + e * e * d.ty, 2.4, 2.4); });
      cx.globalCompositeOperation = 'source-over';
    }
    if (crisp > 0) { cx.globalAlpha = crisp; cx.font = TF; cx.fillStyle = C.text;
      TL.forEach(function (s, k) { cx.fillText(s, (W - cx.measureText(s).width) / 2, TY0 + k * TLH + sh); }); }
    var last = TY0 + (TL.length - 1) * TLH + sh;
    var rule = ease(prog(t, T_DOTS + 1900, 900));
    if (rule > 0) { cx.globalAlpha = 1; var rw = 560 * rule; cx.fillStyle = C.accent; cx.shadowColor = C.accent; cx.shadowBlur = C.light ? 0 : 18;
      cx.fillRect(W / 2 - rw / 2, last + 52, rw, 3); cx.shadowBlur = 0; }
    // the numbers, then the reason
    var cells = [['+' + DATA.add, 'lines added', C.add], ['\\u2212' + DATA.del, 'removed', C.del], [String(DATA.files), DATA.files === 1 ? 'file' : 'files', C.text], [String(DATA.commits), DATA.commits === 1 ? 'commit' : 'commits', C.text]];
    var perRow = PORT ? 2 : 4, cwid = PORT ? 400 : 300, cx0 = W / 2 - perRow * cwid / 2;
    cells.forEach(function (c, k) { var u = outExpo(prog(t, 14600 + k * 130, 900)); if (u <= 0) return;
      var x = cx0 + (k % perRow) * cwid + cwid / 2, y = STAT_Y + Math.floor(k / perRow) * 160; cx.globalAlpha = clamp(u);
      cx.font = '800 92px ' + FD; cx.fillStyle = c[2]; cx.fillText(c[0], x - cx.measureText(c[0]).width / 2, y + (1 - u) * 40);
      cx.font = '500 20px ' + FM; cx.fillStyle = C.muted; cx.fillText(c[1].toUpperCase(), x - cx.measureText(c[1].toUpperCase()).width / 2, y + 42 + (1 - u) * 40); });
    var wy = outCubic(prog(t, 16000, 800));
    if (wy > 0 && DATA.why) { cx.globalAlpha = wy; cx.font = '600 38px ' + FD; cx.fillStyle = C.accent;
      wrap(cx, DATA.why, Math.min(1400, W - 160)).slice(0, PORT ? 3 : 2).forEach(function (s, k) { cx.fillText(s, (W - cx.measureText(s).width) / 2, WHY_Y + k * 48 + (1 - wy) * 16); }); }
    cx.globalAlpha = 1;
  }
`;

export function buildRewrite(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const data = {
    hunk: pickRewriteHunk(a),
    title: a.whatSentence.replace(/\.$/, ''),
    repo: a.repoFull,
    num: a.ref.number,
    author: a.author,
    state: stateWord(a),
    add: a.additions,
    del: a.deletions,
    files: a.changedFiles,
    commits: a.commitCount,
    why: a.why,
  };
  return filmPage({ a, theme: o.theme, style: 'rewrite', width: o.width, height: o.height, durationMs: o.durationMs, pal, data, js: JS });
}
