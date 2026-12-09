// Render an HTML scene to MP4: puppeteer-core drives a Chrome you already have,
// screenshots each frame, and pipes the PNGs straight into ffmpeg (no temp
// frame files, so it stays easy on disk).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

export interface RenderOpts {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  out: string;
  onProgress?: (frame: number, total: number) => void;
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
  const frames = Math.round((opts.durationMs / 1000) * opts.fps);

  const workDir = mkdtempSync(join(tmpdir(), 'shipreel-'));
  const htmlPath = join(workDir, 'scene.html');
  writeFileSync(htmlPath, html, 'utf8');

  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-f', 'image2pipe',
      '-framerate', String(opts.fps),
      '-i', '-',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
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
      deviceScaleFactor: 1,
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
      const t = (i / opts.fps) * 1000;
      await page.evaluate((ms) => (window as any).__seek(ms), t);
      const buf = (await page.screenshot({ type: 'png' })) as Buffer;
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
