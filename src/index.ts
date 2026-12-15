#!/usr/bin/env node
// ShipReel CLI: turn a GitHub PR into a short, silent explainer video.
//   shipreel <github-pr-url> --out demo.mp4
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePrUrl, fetchPr, fetchRepoTheme, fetchIssueTitle, REPO_THEME_PATH, type RawPr } from './github.js';
import { analyze, linkedIssue } from './analyze.js';
import { rankHunks } from './diff.js';
import { DEFAULT_THEME, STYLES, isStyleChoice, parseTheme, type StyleChoice, type Theme } from './theme.js';
import { buildScene, resolveStyle, SCENE_DURATION_MS } from './scene.js';
import { renderToMp4, frameCount, QUALITY, QUALITIES, type Quality } from './render.js';
import { captionFormat, captions, postText } from './share.js';
import { validateGlobs, type PickOptions } from './steer.js';
import type { Analysis, PrRef } from './types.js';

interface Args {
  urls: string[];
  raws: string[];
  out?: string;
  outDir?: string;
  html?: string;
  json?: string;
  post?: string;
  captions?: string;
  saveRaw?: string;
  explain: boolean;
  ignore: string[];
  focus: string[];
  hunk?: string;
  theme?: string;
  style?: StyleChoice;
  fps?: number;
  width: number;
  height: number;
  render: boolean;
  quality: Quality;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = {
    urls: [], raws: [], ignore: [], focus: [], width: 1920, height: 1080,
    render: true, quality: 'standard', explain: false, help: false,
  };
  // A flag that takes a value must get one: "--out" at the end of the line is
  // a mistake, not a request for no output.
  const value = (i: number, flag: string): string => {
    const v = argv[i];
    if (v === undefined || (v.startsWith('--') && v.length > 2)) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--out') a.out = value(++i, t);
    else if (t === '--out-dir') a.outDir = value(++i, t);
    else if (t === '--html') a.html = value(++i, t);
    else if (t === '--json') a.json = value(++i, t);
    else if (t === '--post') a.post = value(++i, t);
    else if (t === '--captions') { a.captions = value(++i, t); captionFormat(a.captions); }
    else if (t === '--raw') a.raws.push(value(++i, t));
    else if (t === '--save-raw') a.saveRaw = value(++i, t);
    else if (t === '--explain') a.explain = true;
    else if (t === '--ignore') a.ignore.push(...validateGlobs(value(++i, t), '--ignore'));
    else if (t === '--focus') a.focus.push(...validateGlobs(value(++i, t), '--focus'));
    else if (t === '--hunk') a.hunk = value(++i, t);
    else if (t === '--theme') a.theme = value(++i, t);
    else if (t === '--style') {
      const v = value(++i, t);
      if (!isStyleChoice(v)) {
        throw new Error(`--style must be one of auto, ${STYLES.join(', ')}, got ${JSON.stringify(v)}`);
      }
      a.style = v;
    }
    else if (t === '--quality') {
      const q = value(++i, t) as Quality;
      if (!QUALITIES.includes(q)) {
        throw new Error(`--quality must be one of ${QUALITIES.join(', ')}, got ${JSON.stringify(q)}`);
      }
      a.quality = q;
    }
    else if (t === '--fps') {
      const fps = Number(value(++i, t));
      if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Error('--fps must be a whole number from 1 to 120');
      a.fps = fps;
    }
    else if (t === '--no-render') a.render = false;
    else if (t === '--size') {
      const v = value(++i, t);
      const m = /^(\d{3,4})x(\d{3,4})$/.exec(v);
      if (!m) throw new Error(`--size must look like 1920x1080, got ${JSON.stringify(v)}`);
      a.width = Number(m[1]);
      a.height = Number(m[2]);
    } else if (t === '-h' || t === '--help') {
      a.help = true;
    } else if (t.startsWith('-')) {
      throw new Error(`unknown option ${t} (see --help)`);
    } else {
      a.urls.push(t);
    }
  }
  return a;
}

function usage(): void {
  console.error(`ShipReel - turn a GitHub PR into a short explainer video.

Usage:
  shipreel <github-pr-url> [options]
  shipreel <pr-url> <pr-url> ... --out-dir reels/     (many PRs in one run)

Output:
  --out <file.mp4>   Render the scene to this MP4 (needs Chrome + ffmpeg)
  --out-dir <dir>    One set of files per PR in <dir>: <owner>-<repo>-<n>.mp4,
                       .json (analysis), .pr.json (saved PR data), .txt (post),
                       .vtt (captions). Needed for more than one PR.
  --html <file>      Also write the raw HTML scene (open it in a browser to preview)
  --json <file>      Write the extracted analysis JSON to this file
  --post <file>      Write a short post to paste where you share the video
  --captions <file>  Write captions for the silent video, one per beat, timed to the style (.vtt or .srt)
  --no-render        Fetch + analyse + print JSON only, skip the MP4

What the video shows:
  --hunk <path[:N]>  Show this file's best hunk (or its Nth) instead of the pick;
                       a unique ending of the path is enough ("body.ts")
  --ignore <glob>    Leave matching files out of the hunk, key files and highlights
                       (repeatable; they still count in the diffstat)
  --focus <glob>     Count matching files double for the hunk and key files (repeatable)
  --explain          Also list the top hunk candidates with their scores and reasons

Data:
  --save-raw <file>  Save the fetched PR data, to re-run later with --raw
  --raw <file>       Use PR data saved with --save-raw instead of fetching
                       (no network, no rate limit; the PR url is optional)

Look:
  --style <look>     cinematic (default) | editorial | terminal | poster | auto
                       films: rewrite | city | fingerprint | frontpage |
                              onetake | pen | depth
                       auto picks a look from the repo name, the same for every PR
  --quality <level>  draft | standard | high | max (default standard)
                       draft     720p 24fps, fast preview
                       standard  1080p 30fps
                       high      1080p 60fps
                       max       4K 60fps with motion blur (slowest)
  --fps <n>          Override the quality level's frame rate
  --size <WxH>       Layout size (default 1920x1080); max renders it at 2x
  --theme <file>     Theme JSON (colours, font, wordmark, ignore, focus). Without
                     it the repo's own ${REPO_THEME_PATH} is used if present;
                     --theme default forces the built-in dark theme.

The extracted analysis JSON is always printed to stdout (an array for many PRs).`);
}

function summary(a: Analysis): void {
  const h = a.signatureHunk;
  const row = (label: string, value: string) => `\n  ${label.padEnd(10)}: ${value}`;
  console.error(
    `\n  ${a.repoFull} #${a.ref.number} by @${a.author} - ${a.merged ? 'merged' : a.state}` +
    row('template', `${a.template}  (${a.templateReason})`) +
    row('diffstat', `+${a.additions} / -${a.deletions} across ${a.changedFiles} files, ${a.commitCount} commits`) +
    row('signature', h ? `${h.file} (+${h.addedCount}/-${h.removedCount}, score ${h.score})` : 'none') +
    (h?.signals?.length ? row('because', h.signals.join('; ')) : '') +
    row('key files', a.topFiles.map((f) => f.filename).join(', ') || 'none') +
    row('highlights', a.highlights.join(' | ') || 'none') +
    row('why', a.why) + '\n'
  );
}

// Precedence: --theme file > the repo's own theme file > built-in default.
// A bad local file is an error (you wrote it); a bad repo file only warns,
// because a stranger's typo should not stop your render.
async function resolveTheme(args: Args, ref: PrRef): Promise<{ theme: Theme; source: string }> {
  if (args.theme === 'default') return { theme: DEFAULT_THEME, source: 'built-in default' };
  if (args.theme) {
    return { theme: parseTheme(readFileSync(args.theme, 'utf8'), args.theme), source: args.theme };
  }
  const where = `${ref.owner}/${ref.repo}:${REPO_THEME_PATH}`;
  try {
    const text = await fetchRepoTheme(ref);
    if (text === null) return { theme: DEFAULT_THEME, source: 'built-in default' };
    return { theme: parseTheme(text, where), source: where };
  } catch (err: any) {
    console.error(`Warning: ignoring repo theme (${err?.message || err}); using the built-in default.`);
    return { theme: DEFAULT_THEME, source: 'built-in default' };
  }
}

// A saved run: the raw PR data plus where it came from.
interface SavedRaw extends RawPr {
  ref: PrRef;
  url: string;
}

// One thing to make a video of: a PR url to fetch, or saved data to reuse.
type Input = { url: string; raw?: undefined } | { raw: string; url?: string };

interface Loaded {
  ref: PrRef;
  url: string;
  raw: RawPr;
  theme: { theme: Theme; source: string };
}

async function loadPr(input: Input, args: Args, saveRaw?: string): Promise<Loaded> {
  if (input.raw !== undefined) {
    const saved = JSON.parse(readFileSync(input.raw, 'utf8')) as Partial<SavedRaw>;
    const url = input.url ?? saved.url;
    const ref = input.url ? parsePrUrl(input.url) : saved.ref;
    if (!ref || !url) throw new Error(`${input.raw} has no PR url; pass the url too`);
    if (!saved.pr || !Array.isArray(saved.files)) throw new Error(`${input.raw} is not saved PR data (no pr/files)`);
    console.error(`Using saved PR data from ${input.raw} (no fetch)`);
    const raw: RawPr = { pr: saved.pr, files: saved.files, commitCount: saved.commitCount ?? 0, issueTitle: saved.issueTitle ?? null };
    // Offline: the repo's own theme file is not fetched.
    const theme = args.theme && args.theme !== 'default'
      ? { theme: parseTheme(readFileSync(args.theme, 'utf8'), args.theme), source: args.theme }
      : { theme: DEFAULT_THEME, source: 'built-in default' };
    if (saveRaw) writeSaved(saveRaw, { ref, url, ...raw });
    return { ref, url, raw, theme };
  }
  const ref = parsePrUrl(input.url);
  console.error(`Fetching ${ref.owner}/${ref.repo} #${ref.number} ...`);
  const [raw, theme] = await Promise.all([fetchPr(ref), resolveTheme(args, ref)]);
  // The linked issue's title makes a much better WHY than a bare "#878".
  const issue = linkedIssue(raw.pr.body || '', ref);
  if (issue) {
    const m = /^(?:([\w.-]+)\/([\w.-]+))?#(\d+)$/.exec(issue.ref);
    if (m) raw.issueTitle = await fetchIssueTitle(m[1] ?? ref.owner, m[2] ?? ref.repo, Number(m[3]));
  }
  if (saveRaw) writeSaved(saveRaw, { ref, url: input.url, ...raw });
  return { ref, url: input.url, raw, theme };
}

function writeSaved(path: string, saved: SavedRaw): void {
  writeFileSync(path, JSON.stringify(saved, null, 2));
  console.error(`Saved PR data -> ${path}`);
}

function explain(raw: RawPr, opts: PickOptions): void {
  const ranked = rankHunks(raw.files, raw.pr.title || '', opts).slice(0, 5);
  console.error('  top hunks:');
  if (!ranked.length) console.error('    none (every file was ignored or had no diff)');
  for (const h of ranked) {
    console.error(`    ${h.score.toFixed(2).padStart(6)}  ${h.file} ${h.header.replace(/ @@.*$/, ' @@')}  (${(h.signals ?? []).join('; ')})`);
  }
  console.error('');
}

// What to write for one PR. In a batch every path comes from --out-dir.
interface Outputs {
  out?: string;
  html?: string;
  json?: string;
  post?: string;
  captions?: string;
  saveRaw?: string;
}

function batchOutputs(dir: string, ref: PrRef, render: boolean): Outputs {
  const base = join(dir, `${ref.owner}-${ref.repo}-${ref.number}`);
  return {
    out: render ? `${base}.mp4` : undefined,
    json: `${base}.json`,
    post: `${base}.txt`,
    captions: `${base}.vtt`,
    saveRaw: `${base}.pr.json`,
  };
}

function write(path: string, text: string, what: string): void {
  writeFileSync(path, text);
  console.error(`Wrote ${what} -> ${path}`);
}

async function makeOne(loaded: Loaded, args: Args, out: Outputs, opts: PickOptions): Promise<Analysis> {
  const { ref, url, raw, theme: picked } = loaded;
  // Steering from the command line adds to the theme's own ignore/focus lists.
  const steer: PickOptions = {
    ignore: [...picked.theme.ignore, ...(opts.ignore ?? [])],
    focus: [...picked.theme.focus, ...(opts.focus ?? [])],
    hunk: opts.hunk,
  };
  const analysis = analyze(ref, url, raw, steer);

  summary(analysis);
  if (args.explain) explain(raw, steer);
  const style = resolveStyle(analysis.repoFull, args.style, picked.theme.style);
  console.error(`  ${'theme'.padEnd(10)}: ${picked.source}\n  ${'style'.padEnd(10)}: ${style}\n`);

  const json = JSON.stringify(analysis, null, 2);
  if (out.json) write(out.json, json + '\n', 'analysis JSON');
  if (out.post) write(out.post, postText(analysis), 'post text');
  if (out.captions) write(out.captions, captions(analysis, captionFormat(out.captions), SCENE_DURATION_MS, style), 'captions');

  // Scene HTML (always buildable; written when asked or when rendering).
  const html = buildScene(analysis, { width: args.width, height: args.height, theme: picked.theme, style });
  if (out.html) write(out.html, html, 'scene HTML');

  if (out.out && args.render) {
    const preset = QUALITY[args.quality];
    const fps = args.fps ?? preset.fps;
    const outH = preset.outHeight ?? args.height * preset.pixelScale;
    console.error(
      `Rendering ${args.quality}: ${outH}p ${fps}fps` +
      (preset.blurSamples > 1 ? `, motion blur x${preset.blurSamples}` : '') +
      `, ${frameCount(SCENE_DURATION_MS, fps, preset)} frames -> ${out.out}`
    );
    let lastPct = -1;
    await renderToMp4(html, {
      width: args.width,
      height: args.height,
      fps,
      quality: preset,
      durationMs: SCENE_DURATION_MS,
      out: out.out,
      onProgress: (frame, total) => {
        const pct = Math.floor((frame / total) * 100);
        if (pct !== lastPct && pct % 10 === 0) {
          process.stderr.write(`  frames ${frame}/${total} (${pct}%)\r`);
          lastPct = pct;
        }
      },
    });
    console.error(`\nDone -> ${out.out}`);
  }
  return analysis;
}

function inputsOf(args: Args): Input[] {
  // One --raw with one url: the url names the saved data (as before).
  if (args.raws.length === 1 && args.urls.length === 1) return [{ raw: args.raws[0], url: args.urls[0] }];
  // The same PR twice would only write the same files twice.
  return [
    ...[...new Set(args.urls)].map((url): Input => ({ url })),
    ...[...new Set(args.raws)].map((raw): Input => ({ raw })),
  ];
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { usage(); return; }
  const inputs = inputsOf(args);
  if (!inputs.length) { usage(); process.exitCode = 1; return; }

  const opts: PickOptions = { ignore: args.ignore, focus: args.focus, hunk: args.hunk };
  const batch = inputs.length > 1;

  if (!batch) {
    if (args.outDir) mkdirSync(args.outDir, { recursive: true });
    const loaded = await loadPr(inputs[0], args, args.saveRaw);
    let out: Outputs = { out: args.out, html: args.html, json: args.json, post: args.post, captions: args.captions };
    if (args.outDir) {
      const dir = batchOutputs(args.outDir, loaded.ref, args.render);
      if (inputs[0].raw === undefined && !args.saveRaw) writeSaved(dir.saveRaw!, { ref: loaded.ref, url: loaded.url, ...loaded.raw });
      // Named files win; --out-dir fills in the rest.
      out = {
        out: args.out ?? dir.out, html: args.html, json: args.json ?? dir.json,
        post: args.post ?? dir.post, captions: args.captions ?? dir.captions,
      };
    }
    const analysis = await makeOne(loaded, args, out, opts);
    // Core value: print the extracted analysis JSON.
    console.log(JSON.stringify(analysis, null, 2));
    if (!out.out) console.error('No --out given: analysis only. Add --out demo.mp4 to render.');
    return;
  }

  // Many PRs: every file goes in --out-dir, so one-file flags would clash.
  const single = (['out', 'html', 'json', 'post', 'captions', 'saveRaw'] as const).filter((k) => args[k] !== undefined);
  if (single.length) {
    const flag = (k: string) => '--' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    throw new Error(`${single.map(flag).join(', ')} write one file; with several PRs use --out-dir instead`);
  }
  if (args.hunk) throw new Error('--hunk names a file in one PR; use it with a single PR');
  if (!args.outDir) throw new Error('several PRs need --out-dir <dir> for their files');
  mkdirSync(args.outDir, { recursive: true });

  const results: Analysis[] = [];
  const failed: string[] = [];
  for (const [n, input] of inputs.entries()) {
    const label = input.url ?? input.raw!;
    console.error(`\n[${n + 1}/${inputs.length}] ${label}`);
    try {
      // Saved data is already on disk, so only fetched PRs get a .pr.json copy.
      const loaded = await loadPr(input, args);
      const out = batchOutputs(args.outDir, loaded.ref, args.render);
      if (input.raw === undefined) writeSaved(out.saveRaw!, { ref: loaded.ref, url: loaded.url, ...loaded.raw });
      results.push(await makeOne(loaded, args, { ...out, saveRaw: undefined }, opts));
    } catch (err: any) {
      // One bad PR (deleted, private, rate-limited) should not sink the rest.
      console.error(`  failed: ${err?.message || err}`);
      failed.push(label);
    }
  }
  console.log(JSON.stringify(results, null, 2));
  console.error(`\n${results.length} of ${inputs.length} done -> ${args.outDir}` +
    (failed.length ? `\nFailed: ${failed.join(', ')}` : ''));
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error('\nShipReel error:', err?.message || err);
  // Set the code rather than exit() so open handles (Chrome, sockets) can close
  // cleanly - an abrupt exit trips a libuv assertion on Windows.
  process.exitCode = 1;
});
