// Film "fingerprint": every changed line becomes a strand of light. Additions grow
// outward, removals curl into the core, and the flow field is seeded by the PR, so
// no two PRs draw the same mark. It ends as a poster: the mark beside the facts.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { filmPage, palette, patchHunks, seedOf, stateWord, type CueTime } from './shell.js';

const MAX_STRANDS = 420; // past this the mark turns to fur and draws slower than a frame
const FALLBACK_LEN = 40;

export function strands(a: Analysis): { f: number; add: boolean; len: number }[] {
  const out: { f: number; add: boolean; len: number }[] = [];
  a.topFiles.forEach((f, fi) => {
    const lines = patchHunks(f.patch).flat().filter((l) => l.kind !== 'ctx');
    if (lines.length) for (const l of lines) out.push({ f: fi, add: l.kind === 'add', len: l.text.trim().length });
    else {
      for (let i = 0; i < Math.min(f.additions, 40); i++) out.push({ f: fi, add: true, len: FALLBACK_LEN });
      for (let i = 0; i < Math.min(f.deletions, 40); i++) out.push({ f: fi, add: false, len: FALLBACK_LEN });
    }
  });
  if (out.length <= MAX_STRANDS) return out;
  const step = out.length / MAX_STRANDS;
  return Array.from({ length: MAX_STRANDS }, (_, i) => out[Math.floor(i * step)]);
}

export const FINGERPRINT_CUES: CueTime[] = [[0, 12400], [1, 13500], [3, 14200], [4, 15600]];

const JS = `
  var PORT = H > W;
  var R = rng(SEED), PH = [R() * 6.28, R() * 6.28, R() * 6.28], KF = [.004 + R() * .003, .004 + R() * .003, .002 + R() * .002];
  function flow(x, y) { return Math.sin(x * KF[0] + PH[0]) * 1.6 + Math.sin(y * KF[1] + PH[1]) * 1.6 + Math.sin((x + y) * KF[2] + PH[2]) * 1.2; }
  var N = Math.max(1, DATA.strands.length), F = Math.max(1, DATA.files.length), GAP = 5, R0 = 150, spin = (R() - .5) * .8, paths = [];
  DATA.strands.forEach(function (s, k) {
    var ang = -Math.PI / 2 + 2 * Math.PI * (k + s.f * GAP) / (N + F * GAP), x = Math.cos(ang) * R0, y = Math.sin(ang) * R0, pts = [[x, y]];
    var steps = 40 + Math.min(s.len, 120) * .9;
    for (var i = 0; i < steps; i++) {
      var r = Math.hypot(x, y) || 1, rx = x / r, ry = y / r, tx = -ry, ty = rx, fa = flow(x, y), fx = Math.cos(fa), fy = Math.sin(fa), dx, dy;
      if (s.add) { dx = rx * .9 + fx * .3 + tx * spin; dy = ry * .9 + fy * .3 + ty * spin; }
      else { dx = -rx * .35 + tx * .9 + fx * .25; dy = -ry * .35 + ty * .9 + fy * .25; }
      var d = Math.hypot(dx, dy) || 1, st = s.add ? 3.2 : 2.2;
      x += dx / d * st; y += dy / d * st;
      if (!s.add && Math.hypot(x, y) < 34) break;
      pts.push([x, y]);
    }
    paths.push({ pts: pts, add: s.add, d: 900 + (k / N) * 7600 + R() * 300, dur: 1200 + R() * 700 });
  });
  var DEL_LINE = mix(C.text, C.muted, .3);
  function draw(t) {
    begin();
    // the mark steps aside for the poster: left on a wide stage, up on a tall one
    var mv = ease(prog(t, 10800, 1800)), sc = lerp(1, .74, mv) * (1 + .04 * prog(t, 0, 20000)), rot = .5 * t / 20000;
    cx.translate(PORT ? W / 2 : lerp(W / 2, 600, mv), PORT ? lerp(H / 2, 560, mv) : H / 2); cx.scale(sc, sc); cx.rotate(rot);
    var ring = ease(prog(t, 0, 900)); cx.strokeStyle = rgba(C.text, .8); cx.lineWidth = 1.4;
    cx.beginPath(); cx.arc(0, 0, R0 - 12, -Math.PI / 2, -Math.PI / 2 + 6.2832 * ring); cx.stroke();
    cx.globalCompositeOperation = GLOW;
    paths.forEach(function (p) {
      var u = prog(t, p.d, p.dur); if (u <= 0) return;
      var n = Math.max(2, Math.floor(p.pts.length * outCubic(u)));
      cx.beginPath(); cx.moveTo(p.pts[0][0], p.pts[0][1]); for (var i = 1; i < n; i++) cx.lineTo(p.pts[i][0], p.pts[i][1]);
      if (p.add) { cx.strokeStyle = rgba(C.add, .1); cx.lineWidth = 7; cx.stroke(); cx.strokeStyle = rgba(C.add, .85); cx.lineWidth = 1.6; cx.stroke(); }
      else { cx.strokeStyle = rgba(C.text, .06); cx.lineWidth = 6; cx.stroke(); cx.strokeStyle = DEL_LINE; cx.globalAlpha = .6; cx.lineWidth = 1.2; cx.stroke(); cx.globalAlpha = 1; }
      if (u < 1) { var h = p.pts[n - 1]; cx.fillStyle = p.add ? mix(C.add, C.text, .7) : C.text; cx.beginPath(); cx.arc(h[0], h[1], 2.6, 0, 6.2832); cx.fill(); }
    });
    // the mark completes: one ring of light runs outward
    var pulse = prog(t, 9700, 1400);
    if (pulse > 0 && pulse < 1) { cx.strokeStyle = rgba(C.accent, .5 * (1 - pulse)); cx.lineWidth = 3; cx.beginPath(); cx.arc(0, 0, R0 + pulse * 480, 0, 6.2832); cx.stroke(); }
    cx.globalCompositeOperation = 'source-over';
    cx.rotate(-rot);
    cx.globalAlpha = outCubic(prog(t, 400, 700)); cx.fillStyle = C.text; cx.font = '700 34px ' + FM;
    var lbl = '#' + DATA.num; cx.fillText(lbl, -cx.measureText(lbl).width / 2, 12);
    cx.globalAlpha = 1; base();
    // the poster column
    var tx = PORT ? 80 : 1060, CW2 = PORT ? W - 160 : 760, TFS = 66; cx.font = '800 ' + TFS + 'px ' + FD; var TL = wrap(cx, DATA.title, CW2);
    if (TL.length > 3) { TFS = 50; cx.font = '800 ' + TFS + 'px ' + FD; TL = wrap(cx, DATA.title, CW2 + 20).slice(0, 4); }
    var lh = TFS * 1.15, y0 = PORT ? 1060 : 200;
    TL.forEach(function (s, k) { var u = outExpo(prog(t, 12400 + k * 120, 900)); if (u <= 0) return;
      cx.save(); cx.beginPath(); cx.rect(tx - 10, y0 + k * lh - TFS, 900, lh + 6); cx.clip(); cx.fillStyle = C.text; cx.fillText(s, tx, y0 + k * lh + (1 - u) * lh); cx.restore(); });
    var sy = y0 + TL.length * lh + 36, su = outCubic(prog(t, 13500, 700));
    if (su > 0) { cx.globalAlpha = su; cx.font = '800 54px ' + FD; var sa = '+' + DATA.add; cx.fillStyle = C.add; cx.fillText(sa, tx, sy);
      var ax = tx + cx.measureText(sa + '  ').width, sd = '\\u2212' + DATA.del, dw = cx.measureText(sd).width; cx.fillStyle = C.del; cx.fillText(sd, ax, sy);
      cx.font = '500 22px ' + FM; cx.fillStyle = C.muted; cx.fillText(DATA.commits + (DATA.commits === 1 ? ' COMMIT' : ' COMMITS') + '  \\u00b7  ' + DATA.state.toUpperCase(), ax + dw + 36, sy - 8); }
    var fy = sy + 62; cx.font = '500 22px ' + FM;
    DATA.files.forEach(function (f, k) { var u = outCubic(prog(t, 14200 + k * 110, 600)); if (u <= 0) return;
      cx.globalAlpha = u; var y = fy + k * 38, name = f.name.length > 40 ? '\\u2026' + f.name.slice(-39) : f.name;
      cx.fillStyle = C.muted; cx.fillText(name, tx + (1 - u) * 20, y); cx.fillStyle = C.add; cx.fillText('+' + f.add, tx + 560, y); cx.fillStyle = C.del; cx.fillText('-' + f.del, tx + 660, y); });
    var wy = fy + DATA.files.length * 38 + 34, wu = outCubic(prog(t, 15600, 800));
    if (wu > 0 && DATA.why) { cx.globalAlpha = wu; cx.font = '600 30px ' + FD; cx.fillStyle = C.accent;
      wrap(cx, DATA.why, CW2).slice(0, 2).forEach(function (s, k) { cx.fillText(s, tx, wy + k * 40); }); }
    var pu = outCubic(prog(t, 16600, 700)); cx.globalAlpha = pu * .8; cx.fillStyle = C.muted; cx.font = '500 18px ' + FM;
    cx.fillText('FINGERPRINT ' + DATA.print + '   ' + DATA.repo.toUpperCase(), tx, Math.min(wy + 110, H - 70));
    cx.globalAlpha = 1;
  }
`;

export function buildFingerprint(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const data = {
    strands: strands(a),
    files: a.topFiles.slice(0, 6).map((f) => ({ name: f.filename, add: f.additions, del: f.deletions })),
    title: a.whatSentence.replace(/\.$/, ''),
    repo: a.repoFull,
    num: a.ref.number,
    state: stateWord(a),
    add: a.additions,
    del: a.deletions,
    commits: a.commitCount,
    why: a.why,
    print: seedOf(a).toString(16).toUpperCase().padStart(8, '0'),
  };
  return filmPage({ a, theme: o.theme, style: 'fingerprint', width: o.width, height: o.height, durationMs: o.durationMs, pal, data, js: JS, markAt: 17400 });
}
