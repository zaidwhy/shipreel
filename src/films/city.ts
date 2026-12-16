// Film "city": every line of the diff is a building and every file a district.
// Removed lines sink into the ground, added lines rise lit in the accent, and the
// camera circles the night city before the title lands over the sky.
import type { Analysis } from '../types.js';
import type { Theme } from '../theme.js';
import { filmPage, palette, patchHunks, type CueTime } from './shell.js';

const MAX_DISTRICTS = 6;
const MAX_BUILDINGS = 72; // per district: past this a district stops reading as a block
const FALLBACK_HEIGHT = 1.2; // a file without a patch still shows its counts, at a flat height

export function cityDistricts(a: Analysis) {
  return a.topFiles.slice(0, MAX_DISTRICTS).map((f) => {
    const hunks = patchHunks(f.patch);
    const lines = hunks.length
      ? hunks.flat().map((l) => ({ k: l.kind, h: Math.min(7, 0.35 + l.text.trim().length / 16) }))
      : [
          ...Array.from({ length: Math.min(f.deletions, MAX_BUILDINGS / 2) }, () => ({ k: 'del' as const, h: FALLBACK_HEIGHT })),
          ...Array.from({ length: Math.min(f.additions, MAX_BUILDINGS / 2) }, () => ({ k: 'add' as const, h: FALLBACK_HEIGHT })),
        ];
    return { name: f.filename, add: f.additions, del: f.deletions, lines: lines.slice(0, MAX_BUILDINGS) };
  });
}

export const CITY_CUES: CueTime[] = [[3, 2500], [0, 13000], [1, 14200], [4, 15600]];

const JS = `
  // a tall stage keeps the sky for the title on top and sets the city in its lower half
  var PORT = H > W, LX = PORT ? 80 : 110, TW = PORT ? W - 160 : 1100;
  var COLS = 6, GAPU = 2.6, blds = [], ox = 0, dist = [], maxRows = 1;
  DATA.districts.forEach(function (d, di) {
    var rows = Math.max(1, Math.ceil(d.lines.length / COLS)); maxRows = Math.max(maxRows, rows);
    d.lines.forEach(function (l, k) { blds.push({ x: ox + (k % COLS) + .5, y: -rows / 2 + Math.floor(k / COLS) + .5, h: l.k === 'ctx' ? l.h * .8 : l.h, k: l.k, di: di, o: k }); });
    dist.push({ x: ox + COLS / 2, y: -rows / 2 - 1.2, cy: 0, name: d.name, add: d.add, del: d.del, n: d.lines.length }); ox += COLS + GAPU;
  });
  var CXW = Math.max(1, ox - GAPU);
  blds.forEach(function (b) { b.x -= CXW / 2; }); dist.forEach(function (d) { d.x -= CXW / 2; d.cx = d.x; });
  var R = rng(SEED); blds.forEach(function (b) { b.win = Math.floor(R() * 1e6); b.j = R(); });
  var S0 = Math.max(9, Math.min(34, (PORT ? W * .86 : 1500) / ((CXW + maxRows) * .866)));
  var focusD = dist.slice().sort(function (p, q) { return (q.add + q.del) - (p.add + p.del); })[0];
  var th, S, cxo, cyo;
  function proj0(x, y, z) { var c = Math.cos(th), s = Math.sin(th), X = x * c - y * s, Y = x * s + y * c; return [(X - Y) * .866 * S, (X + Y) * .5 * S - z * S * .9]; }
  function proj(x, y, z) { var p = proj0(x, y, z); return [cxo + p[0], cyo + p[1]]; }
  function depth(x, y) { var c = Math.cos(th), s = Math.sin(th); return (x * c - y * s) + (x * s + y * c); }
  function poly(p) { cx.beginPath(); cx.moveTo(p[0][0], p[0][1]); for (var i = 1; i < p.length; i++) cx.lineTo(p[i][0], p[i][1]); cx.closePath(); }
  function hOf(b, t) {
    var st = 900 + Math.abs(b.x) * 35 + b.o * 5;
    if (b.k === 'ctx') return b.h * outCubic(prog(t, st, 900));
    if (b.k === 'del') return b.h * outCubic(prog(t, st, 900)) * (1 - inCubic(prog(t, 5200 + b.di * 350 + b.o * 14, 800)));
    return b.h * outBack(prog(t, 5500 + b.di * 350 + b.o * 16, 1000));
  }
  var CTX_TOP = mix(C.bg, C.muted, .42), WIN_ADD = mix(C.add, '#ffffff', .6), WIN_DEL = mix(C.del, '#ffffff', .4), WIN_CTX = mix(C.bg, C.text, .3);
  var EN = [[1, 0], [0, 1], [-1, 0], [0, -1]], EDGES = [[1, 2], [2, 3], [3, 0], [0, 1]];
  function glow(p, col, a, r) { cx.globalCompositeOperation = GLOW; var g = cx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
    g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0)); cx.fillStyle = g; cx.fillRect(p[0] - r, p[1] - r, 2 * r, 2 * r); cx.globalCompositeOperation = 'source-over'; }

  function draw(t) {
    begin();
    var sky = cx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, C.bg); sky.addColorStop(1, mix(C.bg, C.muted, .08)); cx.fillStyle = sky; cx.fillRect(-W, -H, 3 * W, 3 * H);
    var focus = ease(prog(t, 9000, 2200)) * (1 - ease(prog(t, 12300, 1800))), end = ease(prog(t, 12300, 1800));
    th = lerp(-.55, .45, ease(prog(t, 0, 20000)));
    S = S0 * lerp(.5, 1, ease(prog(t, 0, 6000))) * lerp(1, 1.7, focus) * lerp(1, PORT ? 1.05 : .8, end);
    var fx = focusD ? focusD.x * focus : 0, fy = focusD ? (focusD.y + 2) * focus : 0, f0 = proj0(fx, fy, 0);
    cxo = W / 2 - f0[0] + (PORT ? 0 : 300) * end; cyo = H / 2 + (PORT ? H * .14 : 60) - f0[1] + (PORT ? 120 : 190) * end;
    // ground grid, drawn by a pen of light
    var gp = ease(prog(t, 0, 1300)); cx.strokeStyle = rgba(C.text, .07); cx.lineWidth = 1;
    var gx0 = -Math.ceil(CXW / 2) - 2, gx1 = Math.ceil(CXW / 2) + 2, gy0 = -maxRows / 2 - 4, gy1 = maxRows / 2 + 4;
    for (var gx = gx0; gx <= gx1; gx++) { var p1 = proj(gx, gy0, 0), p2 = proj(gx, gy0 + (gy1 - gy0) * gp, 0); cx.beginPath(); cx.moveTo(p1[0], p1[1]); cx.lineTo(p2[0], p2[1]); cx.stroke(); }
    for (var gy = gy0; gy <= gy1; gy++) { var p3 = proj(gx0, gy, 0), p4 = proj(gx0 + (gx1 - gx0) * gp, gy, 0); cx.beginPath(); cx.moveTo(p3[0], p3[1]); cx.lineTo(p4[0], p4[1]); cx.stroke(); }
    var c = Math.cos(th), s = Math.sin(th);
    blds.map(function (b) { return { b: b, h: hOf(b, t), d: depth(b.x, b.y) }; }).sort(function (p, q) { return p.d - q.d; }).forEach(function (it) {
      var b = it.b, h = it.h, w = .36;
      if (h < .02) {
        if (b.k === 'del') { var gl = prog(t, 5200 + b.di * 350 + b.o * 14, 800) * (1 - prog(t, 6200 + b.di * 350, 1200)); if (gl > 0) glow(proj(b.x, b.y, 0), C.del, .5 * gl, S * 1.4); }
        return;
      }
      var cs = [[b.x - w, b.y - w], [b.x + w, b.y - w], [b.x + w, b.y + w], [b.x - w, b.y + w]];
      var col = b.k === 'add' ? C.add : b.k === 'del' ? C.del : null;
      EDGES.forEach(function (e, ei) {
        var n = EN[ei], nx = n[0] * c - n[1] * s, ny = n[0] * s + n[1] * c; if (nx + ny <= 0) return;
        var A = cs[e[0]], Bc = cs[e[1]], shade = nx > ny ? .2 : .12;
        poly([proj(A[0], A[1], 0), proj(Bc[0], Bc[1], 0), proj(Bc[0], Bc[1], h), proj(A[0], A[1], h)]);
        cx.fillStyle = col ? mix(C.bg, col, shade * 1.6) : mix(C.bg, C.muted, shade + .1); cx.fill();
        var floors = Math.floor(h / .42);
        for (var f = 0; f < floors; f++) for (var k = 0; k < 2; k++) {
          if (!((b.win >> ((f * 2 + k) % 20)) & 1) || (Math.floor(t / 700 + b.j * 9 + f) % 5) === 0) continue;
          var u0 = .2 + k * .38, z0 = f * .42 + .12;
          var P = function (u, z) { return proj(lerp(A[0], Bc[0], u), lerp(A[1], Bc[1], u), z); };
          poly([P(u0, z0), P(u0 + .2, z0), P(u0 + .2, z0 + .2), P(u0, z0 + .2)]);
          cx.fillStyle = b.k === 'add' ? WIN_ADD : b.k === 'del' ? WIN_DEL : WIN_CTX;
          cx.globalAlpha = b.k === 'ctx' ? .35 : .85; cx.fill(); cx.globalAlpha = 1;
        }
      });
      poly(cs.map(function (p) { return proj(p[0], p[1], h); })); cx.fillStyle = col || CTX_TOP; cx.fill();
      if (b.k === 'add') glow(proj(b.x, b.y, h), C.add, .35, S * 1.6);
    });
    // district labels; the focused one reads larger during the swoop
    dist.forEach(function (d, k) { var u = outCubic(prog(t, 2500 + k * 180, 700)); if (u <= 0) return;
      var big = d === focusD ? focus : 0, p = proj(d.x, d.y, 0);
      cx.globalAlpha = u * (1 - .5 * end); cx.font = '500 ' + Math.round(16 + 10 * big) + 'px ' + FM; cx.fillStyle = C.text;
      cx.fillText(d.name, p[0] - cx.measureText(d.name).width / 2, p[1] - 12);
      var st = '+' + d.add + '  -' + d.del; cx.fillStyle = C.add; cx.fillText(st, p[0] - cx.measureText(st).width / 2, p[1] + 14 + 6 * big); });
    cx.globalAlpha = 1;
    // kicker, then the title over the sky
    var kk = outCubic(prog(t, 300, 700)); cx.globalAlpha = kk; cx.font = '600 22px ' + FM; cx.fillStyle = C.muted;
    cx.fillText(DATA.repo.toUpperCase() + '   #' + DATA.num, LX, 92);
    var TFS = 72; cx.font = '800 ' + TFS + 'px ' + FD; var TL = wrap(cx, DATA.title, TW);
    if (TL.length > 3) { TFS = 56; cx.font = '800 ' + TFS + 'px ' + FD; TL = wrap(cx, DATA.title, TW + 50).slice(0, 4); }
    var lh = TFS * 1.12;
    TL.forEach(function (s2, k) { var u = outExpo(prog(t, 13000 + k * 120, 900)); if (u <= 0) return;
      cx.save(); cx.beginPath(); cx.rect(LX - 10, 180 + k * lh - TFS, W - LX, lh + 4); cx.clip(); cx.globalAlpha = 1; cx.fillStyle = C.text;
      cx.fillText(s2, LX, 180 + k * lh + (1 - u) * lh); cx.restore(); });
    var by = 180 + TL.length * lh + 50, su = outCubic(prog(t, 14200, 700));
    if (su > 0) { cx.globalAlpha = su; cx.font = '800 64px ' + FD; var sa = '+' + DATA.add; cx.fillStyle = C.add; cx.fillText(sa, LX, by + (1 - su) * 20);
      var ax = LX + cx.measureText(sa + '  ').width; cx.fillStyle = C.del; cx.fillText('\\u2212' + DATA.del, ax, by + (1 - su) * 20);
      cx.font = '500 24px ' + FM; cx.fillStyle = C.muted; cx.fillText('across ' + DATA.files + (DATA.files === 1 ? ' file' : ' files') + '  \\u00b7  ' + DATA.commits + (DATA.commits === 1 ? ' commit' : ' commits') + '  \\u00b7  ' + DATA.state, LX, by + 48); }
    var wu = outCubic(prog(t, 15600, 800));
    if (wu > 0 && DATA.why) { cx.globalAlpha = wu; cx.font = '600 34px ' + FD; cx.fillStyle = C.accent;
      wrap(cx, DATA.why, PORT ? W - 160 : 1000).slice(0, 2).forEach(function (s3, k) { cx.fillText(s3, LX, by + 120 + k * 44); }); }
    cx.globalAlpha = 1;
  }
`;

export function buildCity(a: Analysis, o: { width: number; height: number; durationMs: number; theme: Theme }): string {
  const pal = palette(o.theme, a.template);
  const data = {
    districts: cityDistricts(a),
    title: a.whatSentence.replace(/\.$/, ''),
    repo: a.repoFull,
    num: a.ref.number,
    state: a.merged ? 'merged' : a.state,
    add: a.additions,
    del: a.deletions,
    files: a.changedFiles,
    commits: a.commitCount,
    why: a.why,
  };
  return filmPage({ a, theme: o.theme, style: 'city', width: o.width, height: o.height, durationMs: o.durationMs, pal, data, js: JS });
}
