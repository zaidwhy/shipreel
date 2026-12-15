// Render an HTML scene to MP4: puppeteer-core drives a Chrome you already have,
// screenshots each frame, and pipes the PNGs straight into ffmpeg (no temp
// frame files, so it stays easy on disk).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

export type Quality = 'draft' | 'standard' | 'high' | 'max';
export const QUALITIES: Quality[] = ['draft', 'standard', 'high', 'max'];

export interface QualityPreset {
  fps: number;
  pixelScale: number; // device pixels per CSS pixel: 2 renders a 1080p layout at 4K
  outHeight: number | null; // downscale after capture; null keeps the captured size
  crf: number;
  preset: string;
  blurSamples: number; // sub-frames averaged into each output frame (1 = no motion blur)
  grain: boolean;
  jpeg: boolean;
}

// Lowest to highest. Each step costs roughly 2-4x the render time of the one below.
export const QUALITY: Record<Quality, QualityPreset> = {
  draft: { fps: 24, pixelScale: 1, outHeight: 720, crf: 28, preset: 'veryfast', blurSamples: 1, grain: false, jpeg: true },
  standard: { fps: 30, pixelScale: 1, outHeight: null, crf: 20, preset: 'medium', blurSamples: 1, grain: true, jpeg: false },
  high: { fps: 60, pixelScale: 1, outHeight: null, crf: 17, preset: 'slow', blurSamples: 1, grain: true, jpeg: false },
  max: { fps: 60, pixelScale: 2, outHeight: null, crf: 15, preset: 'slow', blurSamples: 3, grain: true, jpeg: false },
};

export interface RenderOpts {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  out: string;
  quality: QualityPreset;
  onProgress?: (frame: number, total: number) => void;
}

export function frameCount(durationMs: number, fps: number, q: QualityPreset): number {
  return Math.round((durationMs / 1000) * fps * q.blurSamples);
}

function findChrome(): string {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA
      ? join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe')
      : undefined,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(
    'No Chrome/Chromium found. Set PUPPETEER_EXECUTABLE_PATH to a Chrome executable.'
  );
}

function ensureFfmpeg(): void {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch {
    throw new Error('ffmpeg not found on PATH. Install ffmpeg to render MP4.');
  }
}

export async function renderToMp4(html: string, opts: RenderOpts): Promise<void> {
  ensureFfmpeg();
  const chrome = findChrome();
  const q = opts.quality;
  const captureFps = opts.fps * q.blurSamples;
  const frames = frameCount(opts.durationMs, opts.fps, q);

  // Motion blur: capture at fps * N and average each run of N sub-frames into
  // one output frame, which is what a 360-degree camera shutter records.
  const filters: string[] = [];
  if (q.blurSamples > 1) filters.push(`tmix=frames=${q.blurSamples}`, `framestep=${q.blurSamples}`);
  // Chrome paints sRGB; convert with the BT.709 matrix and tag it, so players
  // show the theme's colours instead of the BT.601 shift ffmpeg defaults to.
  const size = q.outHeight ? `-2:${q.outHeight}:flags=lanczos:` : '';
  filters.push(`scale=${size}out_color_matrix=bt709:out_range=tv`);

  const workDir = mkdtempSync(join(tmpdir(), 'shipreel-'));
  const htmlPath = join(workDir, 'scene.html');
  writeFileSync(htmlPath, html, 'utf8');

  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-f', 'image2pipe',
      '-framerate', String(captureFps),
      '-i', '-',
      '-vf', filters.join(','),
      '-r', String(opts.fps),
      '-c:v', 'libx264',
      '-preset', q.preset,
      '-crf', String(q.crf),
      '-profile:v', 'high',
      '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-colorspace', 'bt709',
      '-movflags', '+faststart',
      opts.out,
    ],
    { stdio: ['pipe', 'ignore', 'ignore'] }
  );
  const ffDone = new Promise<void>((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))
    );
  });

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({
      width: opts.width,
      height: opts.height,
      deviceScaleFactor: q.pixelScale,
    });
    // Tell the scene not to auto-play: we drive seek() frame by frame.
    await page.evaluateOnNewDocument(() => {
      (window as any).__manual = true;
    });
    await page.goto('file://' + htmlPath.replace(/\\/g, '/'), {
      waitUntil: 'networkidle0',
      timeout: 60000,
    });

    for (let i = 0; i < frames; i++) {
      const t = (i / captureFps) * 1000;
      await page.evaluate((ms) => (window as any).__seek(ms), t);
      const buf = (await page.screenshot(
        q.jpeg ? { type: 'jpeg', quality: 92 } : { type: 'png', optimizeForSpeed: true }
      )) as Buffer;
      const ok = ff.stdin.write(Buffer.from(buf));
      if (!ok) await new Promise<void>((r) => ff.stdin.once('drain', () => r()));
      opts.onProgress?.(i + 1, frames);
    }
    ff.stdin.end();
    await ffDone;
  } finally {
    await browser.close();
    rmSync(workDir, { recursive: true, force: true });
  }
}
