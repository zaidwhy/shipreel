#!/usr/bin/env node
// ShipReel CLI: turn a GitHub PR into a short, silent explainer video.
//   shipreel <github-pr-url> --out demo.mp4
import { readFileSync, writeFileSync } from 'node:fs';
import { parsePrUrl, fetchPr, fetchRepoTheme, REPO_THEME_PATH } from './github.js';
import { DEFAULT_THEME, STYLES, isStyleChoice, parseTheme, type StyleChoice, type Theme } from './theme.js';
import { analyze } from './analyze.js';
import { buildScene, resolveStyle, SCENE_DURATION_MS } from './scene.js';
import { renderToMp4, frameCount, QUALITY, QUALITIES, type Quality } from './render.js';
import type { Analysis, PrRef } from './types.js';

interface Args {
  url?: string;
  out?: string;
  html?: string;
  json?: string;
  theme?: string;
  style?: StyleChoice;
  fps?: number;
  width: number;
  height: number;
  render: boolean;
  quality: Quality;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { width: 1920, height: 1080, render: true, quality: 'standard' };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--out') a.out = argv[++i];
    else if (t === '--html') a.html = argv[++i];
    else if (t === '--json') a.json = argv[++i];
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

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.url) { usage(); process.exit(args.url === undefined ? 1 : 0); }

  const ref = parsePrUrl(args.url!);
  console.error(`Fetching ${ref.owner}/${ref.repo} #${ref.number} ...`);
  const [raw, picked] = await Promise.all([fetchPr(ref), resolveTheme(args, ref)]);
  const analysis = analyze(ref, args.url!, raw);

  // Core value: print the extracted analysis JSON.
  console.log(JSON.stringify(analysis, null, 2));
  summary(analysis);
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
