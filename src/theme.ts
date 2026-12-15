// Video themes: a repo's palette, font and wordmark, so its videos match its branding.
// Every value lands inside a <style> block, so input is validated to a closed
// grammar (hex colours, plain font names) rather than escaped.
import type { TemplateKind } from './types.js';
import { validateGlobs } from './steer.js';

// Looks differ in type, layout details, motion and transitions, not only colour.
// The last seven are films: each is built around one idea drawn from the diff itself.
export const STYLES = ['cinematic', 'editorial', 'terminal', 'poster', 'rewrite', 'city', 'fingerprint', 'frontpage', 'onetake', 'pen', 'depth'] as const;
export type SceneStyle = (typeof STYLES)[number];
// 'auto' picks a look from the repo name: stable for one repo, different across repos.
export type StyleChoice = SceneStyle | 'auto';

export function isStyleChoice(v: unknown): v is StyleChoice {
  return v === 'auto' || (STYLES as readonly unknown[]).includes(v);
}

export interface Theme {
  background: string;
  surface: string; // chips, code panels, the glow behind the stage
  border: string;
  text: string;
  muted: string; // secondary lines, file paths in the hunk header
  added: string;
  removed: string;
  accent: Record<TemplateKind, string>;
  font: string | null; // CSS font-family list, system stack when null
  wordmark: string;
  style: StyleChoice | null; // null leaves the choice to --style or the default
  // Not colours, but they live in the same repo file: paths the picks should
  // skip or prefer (see steer.ts). Added to any --ignore / --focus.
  ignore: string[];
  focus: string[];
}

export const DEFAULT_THEME: Theme = {
  background: '#0d1117',
  surface: '#161b22',
  border: '#30363d',
  text: '#e6edf3',
  muted: '#8b949e',
  added: '#3fb950',
  removed: '#f85149',
  accent: {
    feature: '#3fb950',
    fix: '#f85149',
    refactor: '#a371f7',
    docs: '#58a6ff',
    release: '#d29922',
  },
  font: null,
  wordmark: 'SHIPREEL',
  style: null,
  ignore: [],
  focus: [],
};

export const MAX_THEME_BYTES = 8 * 1024;
const MAX_WORDMARK = 24;
const MAX_FONT = 120;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const FONT_NAME = /^[A-Za-z0-9 -]+$/;
const COLOR_KEYS = ['background', 'surface', 'border', 'text', 'muted', 'added', 'removed'] as const;
const KINDS: TemplateKind[] = ['feature', 'fix', 'refactor', 'docs', 'release'];
const KNOWN_KEYS = new Set<string>([...COLOR_KEYS, 'accent', 'font', 'wordmark', 'style', 'ignore', 'focus']);

// Minimum WCAG contrast against the background. Body text meets AA for normal
// text; accents and muted lines are large or secondary, so they get the
// large-text bar. A brand palette that fails these is unreadable on video.
const MIN_TEXT_CONTRAST = 4.5;
const MIN_SECONDARY_CONTRAST = 3;

export function luminance(hex: string): number {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function color(value: unknown, field: string): string {
  if (typeof value !== 'string' || !HEX.test(value)) {
    throw new Error(`theme.${field} must be a hex colour like #0d1117, got ${JSON.stringify(value)}`);
  }
  return value.toLowerCase();
}

function fontStack(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.length > MAX_FONT) {
    throw new Error(`theme.font must be a string of at most ${MAX_FONT} characters`);
  }
  const names = value.split(',').map((n) => n.trim()).filter(Boolean);
  if (!names.length || names.some((n) => !FONT_NAME.test(n))) {
    throw new Error(
      `theme.font must be comma-separated family names (letters, digits, spaces, hyphens), got ${JSON.stringify(value)}`
    );
  }
  return names.map((n) => `"${n}"`).join(', ');
}

// Parse and validate a theme file's text. Missing keys keep the default;
// unknown keys are refused so a typo ("backgroud") never fails silently.
export function parseTheme(text: string, source: string): Theme {
  if (Buffer.byteLength(text, 'utf8') > MAX_THEME_BYTES) {
    throw new Error(`${source}: theme file is over ${MAX_THEME_BYTES} bytes`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err: any) {
    throw new Error(`${source}: not valid JSON (${err.message})`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${source}: theme must be a JSON object`);
  }
  const obj = raw as Record<string, unknown>;
  const unknown = Object.keys(obj).filter((k) => !KNOWN_KEYS.has(k));
  if (unknown.length) {
    throw new Error(`${source}: unknown theme key(s) ${unknown.join(', ')}; allowed: ${[...KNOWN_KEYS].join(', ')}`);
  }

  try {
    const theme: Theme = { ...DEFAULT_THEME, accent: { ...DEFAULT_THEME.accent } };
    for (const key of COLOR_KEYS) {
      if (obj[key] !== undefined) theme[key] = color(obj[key], key);
    }

    // accent: one colour for every kind, or a per-kind map.
    if (typeof obj.accent === 'string') {
      const c = color(obj.accent, 'accent');
      for (const k of KINDS) theme.accent[k] = c;
    } else if (obj.accent && typeof obj.accent === 'object' && !Array.isArray(obj.accent)) {
      for (const [k, v] of Object.entries(obj.accent)) {
        if (!KINDS.includes(k as TemplateKind)) {
          throw new Error(`theme.accent.${k} is not a template kind; use one of ${KINDS.join(', ')}`);
        }
        theme.accent[k as TemplateKind] = color(v, `accent.${k}`);
      }
    } else if (obj.accent !== undefined) {
      throw new Error('theme.accent must be a hex colour or an object keyed by template kind');
    }

    theme.font = fontStack(obj.font);

    if (obj.wordmark !== undefined) {
      if (typeof obj.wordmark !== 'string' || obj.wordmark.length > MAX_WORDMARK) {
        throw new Error(`theme.wordmark must be a string of at most ${MAX_WORDMARK} characters`);
      }
      theme.wordmark = obj.wordmark;
    }

    if (obj.style !== undefined) {
      if (!isStyleChoice(obj.style)) {
        throw new Error(`theme.style must be one of auto, ${STYLES.join(', ')}, got ${JSON.stringify(obj.style)}`);
      }
      theme.style = obj.style;
    }

    theme.ignore = validateGlobs(obj.ignore, 'theme.ignore');
    theme.focus = validateGlobs(obj.focus, 'theme.focus');

    checkContrast(theme);
    return theme;
  } catch (err: any) {
    throw new Error(`${source}: ${err.message}`);
  }
}

function checkContrast(t: Theme): void {
  const pairs: [string, string, number][] = [
    ['text', t.text, MIN_TEXT_CONTRAST],
    ['muted', t.muted, MIN_SECONDARY_CONTRAST],
    ['added', t.added, MIN_SECONDARY_CONTRAST],
    ['removed', t.removed, MIN_SECONDARY_CONTRAST],
    ...KINDS.map((k): [string, string, number] => [`accent.${k}`, t.accent[k], MIN_SECONDARY_CONTRAST]),
  ];
  for (const [field, fg, min] of pairs) {
    const ratio = contrast(fg, t.background);
    if (ratio < min) {
      throw new Error(
        `theme.${field} ${fg} on background ${t.background} has contrast ${ratio.toFixed(2)}:1, needs at least ${min}:1`
      );
    }
  }
}
