// Deterministic signals for "what matters in this PR": what kind of file a
// path is, and which words of the PR title a piece of code touches. No LLM.

export type FileKind = 'source' | 'config' | 'test' | 'docs' | 'noise';

// How much a change of each kind counts toward the signature hunk and key
// files. Relative only: a PR that touches nothing but tests still gets its best
// test hunk. Noise is never picked while anything else is available.
export const KIND_WEIGHT: Record<FileKind, number> = {
  source: 1,
  config: 0.5,
  test: 0.3,
  docs: 0.25,
  noise: 0,
};

export function isDocFile(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.endsWith('.md') ||
    n.endsWith('.mdx') ||
    n.endsWith('.rst') ||
    n.endsWith('.txt') ||
    n.startsWith('docs/') ||
    n.includes('/docs/') ||
    n === 'readme' ||
    n.includes('changelog')
  );
}

const LOCKFILES = new Set([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'bun.lock',
  'deno.lock',
  'cargo.lock',
  'gemfile.lock',
  'poetry.lock',
  'pipfile.lock',
  'uv.lock',
  'composer.lock',
  'go.sum',
  'flake.lock',
  'packages.lock.json',
  'podfile.lock',
  'pubspec.lock',
  'mix.lock',
]);

// Generated, vendored, minified, snapshot and lock files: real changes, but
// never the part of a PR a viewer needs to see.
export function isNoiseFile(name: string): boolean {
  const n = name.toLowerCase();
  const base = n.split('/').pop() ?? n;
  if (LOCKFILES.has(base)) return true;
  if (/\.min\.(js|css|mjs)$/.test(base) || base.endsWith('.map')) return true;
  if (base.endsWith('.snap') || /(^|\/)__snapshots__\//.test(n)) return true;
  if (/(^|\/)(dist|build|out|vendor|vendors|third_party|node_modules|generated|__generated__)\//.test(n)) {
    return true;
  }
  if (/\.(generated|gen)\.\w+$/.test(base) || /_pb2(_grpc)?\.py$/.test(base) || /\.pb(\.gw)?\.go$/.test(base)) {
    return true;
  }
  if (/\.(png|jpe?g|gif|webp|ico|svgz|pdf|zip|gz|woff2?|ttf|otf|eot|mp4|mp3|wasm)$/.test(base)) return true;
  return false;
}

export function isTestFile(name: string): boolean {
  const n = name.toLowerCase();
  const base = n.split('/').pop() ?? n;
  return (
    /(^|\/)(test|tests|__tests__|spec|specs|e2e|testing|fixtures?)\//.test(n) ||
    /\.(test|spec|e2e)\.\w+$/.test(base) ||
    /_test\.(go|py|rb|exs?)$/.test(base) ||
    /^test_.*\.py$/.test(base) ||
    /(test|tests|spec)\.(java|kt|cs|swift|scala)$/.test(base)
  );
}

function isConfigFile(name: string): boolean {
  const n = name.toLowerCase();
  const base = n.split('/').pop() ?? n;
  return (
    n.startsWith('.github/') ||
    n.startsWith('.circleci/') ||
    base.startsWith('.') ||
    /\.(ya?ml|toml|ini|cfg|conf|json|jsonc|lock|xml|properties|env)$/.test(base) ||
    ['dockerfile', 'makefile', 'procfile', 'license', 'codeowners'].includes(base) ||
    /\.config\.(js|cjs|mjs|ts)$/.test(base) ||
    /^tsconfig.*\.json$/.test(base)
  );
}

export function fileKind(name: string): FileKind {
  if (isNoiseFile(name)) return 'noise';
  if (isTestFile(name)) return 'test';
  if (isDocFile(name)) return 'docs';
  if (isConfigFile(name)) return 'config';
  return 'source';
}

// Words that say what kind of change it is rather than what it touches.
const STOPWORDS = new Set(
  (
    'a an the and or but for nor of on in at to by with from into onto via as is are was were be been ' +
    'it its this that these those when while if then than so not no all any some each every only also ' +
    'fix fixes fixed add adds added update updates updated remove removes removed use uses used make ' +
    'makes allow allows support supports handle handles change changes improve improves new old more ' +
    'less instead should can now get set feat chore refactor docs test tests wip pr bump ' +
    'issue issues bug bugs case cases correct correctly properly'
  ).split(' ')
);

// Fold simple English plurals so "bodies" matches "body" and "callbacks"
// matches "callback". Applied to both sides, so imperfect stems still match.
function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1);
  return w;
}

// Every lowercase word in a piece of text, splitting identifiers at
// camelCase, snake_case, kebab-case and path boundaries. A camelCase
// identifier also yields its joined form ("parseJson" -> parse, json, parsejson).
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const ident of text.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []) {
    const parts = ident
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toLowerCase()
      .split(' ');
    for (const p of parts) if (p.length >= 3) out.add(stem(p));
    if (parts.length > 1) out.add(stem(ident.toLowerCase()));
  }
  return out;
}

// The words of a PR title that name things in the code: "Fix progress
// callbacks for empty bodies" -> progress, callback, empty, body.
export function titleWords(title: string): Set<string> {
  const t = title
    .replace(/^(\w+)(\([^)]*\))?!?:\s*/, '') // conventional-commit prefix
    .replace(/^\[[^\]]+\]\s*/, '') // leading [area] tag
    .replace(/#\d+/g, ' ');
  const out = new Set<string>();
  for (const w of wordsOf(t)) if (!STOPWORDS.has(w)) out.add(w);
  return out;
}

// How many distinct title words appear in the given text.
export function titleMatches(title: Set<string>, text: string): string[] {
  if (title.size === 0) return [];
  const have = wordsOf(text);
  return [...title].filter((w) => have.has(w)).sort();
}
