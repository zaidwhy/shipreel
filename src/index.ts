#!/usr/bin/env node
// ShipReel CLI: turn a GitHub PR into a short, silent explainer video.
//   shipreel <github-pr-url> --out demo.mp4
import { readFileSync, writeFileSync } from 'node:fs';
import { parsePrUrl, fetchPr, fetchRepoTheme, fetchIssueTitle, REPO_THEME_PATH, type RawPr } from './github.js';
import { analyze, linkedIssue } from './analyze.js';
import { rankHunks } from './diff.js';
import { DEFAULT_THEME, STYLES, isStyleChoice, parseTheme, type StyleChoice, type Theme } from './theme.js';
import { buildScene, resolveStyle, SCENE_DURATION_MS } from './scene.js';
import { renderToMp4, frameCount, QUALITY, QUALITIES, type Quality } from './render.js';
import type { Analysis, PrRef } from './types.js';

interface Args {
  url?: string;
  out?: string;
  html?: string;
  json?: string;
  raw?: string;
  saveRaw?: string;
  explain: boolean;
  theme?: string;
  style?: StyleChoice;
  fps?: number;
  width: number;
  height: number;
  render: boolean;
  quality: Quality;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { width: 1920, height: 1080, render: true, quality: 'standard', explain: false };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--out') a.out = argv[++i];
    else if (t === '--html') a.html = argv[++i];
    else if (t === '--json') a.json = argv[++i];
    else if (t === '--raw') a.raw = argv[++i];
    else if (t === '--save-raw') a.saveRaw = argv[++i];
    else if (t === '--explain') a.explain = true;
    else if (t === '--theme') a.theme = argv[++i];
    else if (t === '--style') {
      const v = argv[++i];
      if (!isStyleChoice(v)) {
        throw new Error(`--style must be one of auto, ${STYLES.join(', ')}, got ${JSON.stringify(v)}`);
      }
      a.style = v;
    }
    else if (t === '--quality') {
      const q = argv[++i] as Quality;
      if (!QUALITIES.includes(q)) {
        throw new Error(`--quality must be one of ${QUALITIES.join(', ')}, got ${JSON.stringify(q)}`);
      }
      a.quality = q;
    }
    else if (t === '--fps') a.fps = Number(argv[++i]);
    else if (t === '--no-render') a.render = false;
    else if (t === '--size') {
      const [w, h] = (argv[++i] || '').split('x').map(Number);
      if (w && h) { a.width = w; a.height = h; }
    } else if (t === '-h' || t === '--help') {
      a.url = undefined; return a;
    } else if (!t.startsWith('-') && !a.url) {
      a.url = t;
    }
  }
  return a;
}

function usage(): void {
  console.error(`ShipReel - turn a GitHub PR into a short explainer video.

Usage:
  shipreel <github-pr-url> [options]

Options:
  --out <file.mp4>   Render the scene to this MP4 (needs Chrome + ffmpeg)
  --html <file>      Also write the raw HTML scene (open it in a browser to preview)
  --json <file>      Write the extracted analysis JSON to this file
  --no-render        Fetch + analyse + print JSON only, skip the MP4
  --explain          Also list the top hunk candidates with their scores and reasons
  --save-raw <file>  Save the fetched PR data, to re-run later with --raw
  --raw <file>       Use PR data saved with --save-raw instead of fetching
                       (no network, no rate limit; the PR url is optional)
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
  --theme <file>     Theme JSON (colours, font, wordmark). Without it the repo's
                     own ${REPO_THEME_PATH} is used if present; --theme default
                     forces the built-in dark theme.

The extracted analysis JSON is always printed to stdout.`);
}

function summary(a: Analysis): void {
  const h = a.signatureHunk;
  console.error(
    `\n  ${a.repoFull} #${a.ref.number} by @${a.author} - ${a.merged ? 'merged' : a.state}` +
    `\n  template : ${a.template}  (${a.templateReason})` +
    `\n  diffstat : +${a.additions} / -${a.deletions} across ${a.changedFiles} files, ${a.commitCount} commits` +
    `\n  signature: ${h ? `${h.file} (+${h.addedCount}/-${h.removedCount}, score ${h.score})` : 'none'}` +
    (h?.signals?.length ? `\n  because  : ${h.signals.join('; ')}` : '') +
    `\n  key files: ${a.topFiles.map((f) => f.filename).join(', ') || 'none'}` +
    `\n  highlights: ${a.highlights.join(' | ') || 'none'}` +
    `\n  why      : ${a.why}\n`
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

async function loadPr(args: Args): Promise<{ ref: PrRef; url: string; raw: RawPr; theme: { theme: Theme; source: string } }> {
  if (args.raw) {
    const saved = JSON.parse(readFileSync(args.raw, 'utf8')) as Partial<SavedRaw>;
    const url = args.url ?? saved.url;
    const ref = args.url ? parsePrUrl(args.url) : saved.ref;
    if (!ref || !url) throw new Error(`${args.raw} has no PR url; pass the url too`);
    if (!saved.pr || !Array.isArray(saved.files)) throw new Error(`${args.raw} is not saved PR data (no pr/files)`);
    console.error(`Using saved PR data from ${args.raw} (no fetch)`);
    const raw: RawPr = { pr: saved.pr, files: saved.files, commitCount: saved.commitCount ?? 0, issueTitle: saved.issueTitle ?? null };
    // Offline: the repo's own theme file is not fetched.
    const theme = args.theme && args.theme !== 'default'
      ? { theme: parseTheme(readFileSync(args.theme, 'utf8'), args.theme), source: args.theme }
      : { theme: DEFAULT_THEME, source: 'built-in default' };
    return { ref, url, raw, theme };
  }
  const ref = parsePrUrl(args.url!);
  console.error(`Fetching ${ref.owner}/${ref.repo} #${ref.number} ...`);
  const [raw, theme] = await Promise.all([fetchPr(ref), resolveTheme(args, ref)]);
  // The linked issue's title makes a much better WHY than a bare "#878".
  const issue = linkedIssue(raw.pr.body || '', ref);
  if (issue) {
    const m = /^(?:([\w.-]+)\/([\w.-]+))?#(\d+)$/.exec(issue.ref);
    if (m) raw.issueTitle = await fetchIssueTitle(m[1] ?? ref.owner, m[2] ?? ref.repo, Number(m[3]));
  }
  if (args.saveRaw) {
    const saved: SavedRaw = { ref, url: args.url!, ...raw };
    writeFileSync(args.saveRaw, JSON.stringify(saved, null, 2));
    console.error(`Saved PR data -> ${args.saveRaw}`);
  }
  return { ref, url: args.url!, raw, theme };
}

function explain(raw: RawPr): void {
  const ranked = rankHunks(raw.files, raw.pr.title || '').slice(0, 5);
  console.error('  top hunks:');
  for (const h of ranked) {
    console.error(`    ${h.score.toFixed(2).padStart(6)}  ${h.file} ${h.header.replace(/ @@.*$/, ' @@')}  (${(h.signals ?? []).join('; ')})`);
  }
  console.error('');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.url && !args.raw) { usage(); process.exit(args.url === undefined ? 1 : 0); }

  const { ref, url, raw, theme: picked } = await loadPr(args);
  const analysis = analyze(ref, url, raw);

  // Core value: print the extracted analysis JSON.
  console.log(JSON.stringify(analysis, null, 2));
  summary(analysis);
  if (args.explain) explain(raw);
  const style = resolveStyle(analysis.repoFull, args.style, picked.theme.style);
  console.error(`  theme    : ${picked.source}\n  style    : ${style}\n`);
  if (args.json) {
    writeFileSync(args.json, JSON.stringify(analysis, null, 2));
    console.error(`Wrote analysis JSON -> ${args.json}`);
  }

  // Scene HTML (always buildable; written when asked or when rendering).
  const html = buildScene(analysis, {
    width: args.width,
    height: args.height,
    theme: picked.theme,
    style,
  });
  if (args.html) {
    writeFileSync(args.html, html);
    console.error(`Wrote scene HTML -> ${args.html}`);
  }

  if (args.out && args.render) {
    const preset = QUALITY[args.quality];
    const fps = args.fps ?? preset.fps;
    const outH = preset.outHeight ?? args.height * preset.pixelScale;
    console.error(
      `Rendering ${args.quality}: ${outH}p ${fps}fps` +
      (preset.blurSamples > 1 ? `, motion blur x${preset.blurSamples}` : '') +
      `, ${frameCount(SCENE_DURATION_MS, fps, preset)} frames -> ${args.out}`
    );
    let lastPct = -1;
    await renderToMp4(html, {
      width: args.width,
      height: args.height,
      fps,
      quality: preset,
      durationMs: SCENE_DURATION_MS,
      out: args.out,
      onProgress: (frame, total) => {
        const pct = Math.floor((frame / total) * 100);
        if (pct !== lastPct && pct % 10 === 0) {
          process.stderr.write(`  frames ${frame}/${total} (${pct}%)\r`);
          lastPct = pct;
        }
      },
    });
    console.error(`\nDone -> ${args.out}`);
  } else if (!args.out) {
    console.error('No --out given: analysis only. Add --out demo.mp4 to render.');
  }
}

main().catch((err) => {
  console.error('\nShipReel error:', err?.message || err);
  // Set the code rather than exit() so open handles (Chrome, sockets) can close
  // cleanly - an abrupt exit trips a libuv assertion on Windows.
  process.exitCode = 1;
});
