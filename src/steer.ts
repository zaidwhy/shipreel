// Ways to steer the picks when the rules guess wrong: ignore paths, prefer
// paths, or name the hunk outright. Globs come from the CLI or the repo's
// .shipreel.json, so they are validated to a small, closed grammar.

export interface PickOptions {
  ignore?: string[]; // files left out of the hunk, key files and highlights (still in the diffstat)
  focus?: string[]; // files whose hunks and key-file rank count double
  hunk?: string; // "path" or "path:N": show this file's best (or Nth) hunk
}

export const MAX_GLOBS = 20;
export const MAX_GLOB_LENGTH = 200;

export function validateGlobs(value: unknown, field: string): string[] {
  if (value === undefined) return [];
  const list = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(list) || list.length > MAX_GLOBS) {
    throw new Error(`${field} must be a glob or a list of at most ${MAX_GLOBS} globs`);
  }
  return list.map((g, i) => {
    if (typeof g !== 'string' || !g.trim() || g.length > MAX_GLOB_LENGTH || /[\u0000-\u001f]/.test(g)) {
      throw new Error(`${field}[${i}] must be a non-empty glob of at most ${MAX_GLOB_LENGTH} characters`);
    }
    return g.trim();
  });
}

// Glob matching: "**" crosses folders, "*" and "?" stay inside one, a
// trailing "/" means everything under that folder, and a pattern with no "/"
// matches a file name at any depth ("*.snap", "CHANGELOG.md").
//
// Globs can come from a stranger's .shipreel.json, so this does not build a
// RegExp (many "**" in one pattern can make a backtracking engine run for
// ages). It walks the pattern with a memo table instead, so the time is at
// most pattern length x path length x path length.
type Token = { t: 'lit'; c: string } | { t: 'one' } | { t: 'star' } | { t: 'any' } | { t: 'dirs' };

function tokenize(glob: string): Token[] {
  let g = glob.replace(/^\.\//, '');
  if (g.endsWith('/')) g += '**';
  if (!g.includes('/')) g = '**/' + g;
  const out: Token[] = [];
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      i++;
      if (g[i + 1] === '/') {
        i++;
        // "**/**/" means the same as "**/".
        if (out[out.length - 1]?.t !== 'dirs') out.push({ t: 'dirs' });
      } else {
        out.push({ t: 'any' });
      }
    } else if (c === '*') out.push({ t: 'star' });
    else if (c === '?') out.push({ t: 'one' });
    else out.push({ t: 'lit', c });
  }
  return out;
}

export function matchGlob(glob: string, path: string): boolean {
  const tokens = tokenize(glob);
  const memo = new Map<number, boolean>();
  const W = path.length + 1;
  const at = (i: number, j: number): boolean => {
    if (i === tokens.length) return j === path.length;
    const key = i * W + j;
    const seen = memo.get(key);
    if (seen !== undefined) return seen;
    const tok = tokens[i];
    let ok = false;
    if (tok.t === 'lit') ok = path[j] === tok.c && at(i + 1, j + 1);
    else if (tok.t === 'one') ok = j < path.length && path[j] !== '/' && at(i + 1, j + 1);
    else if (tok.t === 'star' || tok.t === 'any') {
      // Try every length this wildcard could take, shortest first.
      for (let k = j; ; k++) {
        if (at(i + 1, k)) { ok = true; break; }
        if (k >= path.length || (tok.t === 'star' && path[k] === '/')) break;
      }
    } else {
      // "**/": zero or more whole folders.
      ok = at(i + 1, j);
      for (let k = j; !ok && k < path.length; k++) {
        if (path[k] === '/') ok = at(i + 1, k + 1);
      }
    }
    memo.set(key, ok);
    return ok;
  };
  return at(0, 0);
}

export function matchesAny(path: string, globs: string[] | undefined): boolean {
  return !!globs?.length && globs.some((g) => matchGlob(g, path));
}

// "--hunk src/a.ts:2" -> { file: "src/a.ts", index: 2 }; no ":N" means the
// file's best hunk.
export function parseHunkChoice(s: string): { file: string; index: number | null } {
  const m = /^(.*?):(\d+)$/.exec(s.trim());
  if (m && m[1]) return { file: m[1], index: Number(m[2]) };
  return { file: s.trim(), index: null };
}
