// What a PR does to the code's surface, read from its diff by rules (no LLM):
// which functions and types it adds, changes or removes, how many tests it
// adds, and whether it is a breaking change. Feeds the highlight chips.
import type { ChangedFile, Insights } from './types.js';
import { fileKind } from './classify.js';
import { isSignatureLine, meaningfulLines, parseHunks } from './diff.js';

// The name a declaration line declares, with "()" for callables:
// "export async function retry(" -> "retry()", "class Client" -> "Client".
export function declName(line: string): string | null {
  const t = line.trim();
  // An arrow function, even when GitHub cut the line short in a hunk header.
  let m = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?\(/.exec(t);
  if (m) return `${m[1]}()`;
  if (!isSignatureLine(t)) return null;
  m =
    /\b(?:function\*?|def|fn|fun)\s+([A-Za-z_$][\w$]*)/.exec(t) ??
    /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*[[(]/.exec(t);
  if (m) return `${m[1]}()`;
  m = /\b(?:class|interface|type|enum|struct|trait|record|module|namespace)\s+([A-Za-z_$][\w$]*)/.exec(t);
  if (m) return m[1];
  m = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(.*)$/.exec(t);
  if (m) return /^(async\s*)?(\([^)]*\)|[\w$]+)\s*=>|^(async\s+)?function\b/.test(m[2]) ? `${m[1]}()` : m[1];
  m = /^(?:public|private|protected|internal)\s+[\w<>\[\], ?]+\s+([A-Za-z_]\w*)\s*\(/.exec(t);
  if (m) return `${m[1]}()`;
  return null;
}

function isExported(line: string): boolean {
  return /^(export\s|pub\s|pub\(|public\s|module\.exports)/.test(line.trim());
}

// A line that opens one test case, in the common frameworks: test('..'),
// it('..'), test.serial('..'), project wrappers like browserTest('..'),
// def test_x, func TestX, #[test], @Test.
const TEST_CASE_RE =
  /^\s*(?:[A-Za-z_$][\w$]*[tT]est|test|it|specify)(?:\.[\w$]+(?:\([^)]*\))?)*\s*\(\s*['"`]|^\s*(?:async\s+)?def\s+test_\w*\s*\(|^\s*func\s+Test\w*\s*\(|^\s*#\[(?:tokio::)?test\]|^\s*@Test\b/;

export function isTestCaseLine(line: string): boolean {
  return TEST_CASE_RE.test(line);
}

export function gatherInsights(files: ChangedFile[], title: string, body: string): Insights {
  const addedNames = new Map<string, boolean>(); // name -> exported
  const removedNames = new Map<string, boolean>();
  const touched = new Set<string>();
  let testsAdded = 0;
  let testsRemoved = 0;

  for (const f of files) {
    const kind = fileKind(f.filename);
    if (kind === 'noise') continue;
    for (const h of parseHunks(f)) {
      if (kind === 'test') {
        h.after.forEach((l, i) => { if (h.afterChanged[i] && isTestCaseLine(l)) testsAdded++; });
        h.before.forEach((l, i) => { if (h.beforeChanged[i] && isTestCaseLine(l)) testsRemoved++; });
        continue;
      }
      if (kind !== 'source') continue;
      const keepB = meaningfulLines(h.before);
      const keepA = meaningfulLines(h.after);
      let codeChanged = false;
      h.before.forEach((l, i) => {
        if (!h.beforeChanged[i] || !keepB[i]) return;
        codeChanged = true;
        const n = declName(l);
        if (n) removedNames.set(n, (removedNames.get(n) ?? false) || isExported(l));
      });
      h.after.forEach((l, i) => {
        if (!h.afterChanged[i] || !keepA[i]) return;
        codeChanged = true;
        const n = declName(l);
        if (n) addedNames.set(n, (addedNames.get(n) ?? false) || isExported(l));
      });
      // The function a hunk sits in, from the "@@ ... @@ context" GitHub adds.
      const context = declName(h.header.replace(/^@@[^@]*@@\s*/, ''));
      if (codeChanged && context) touched.add(context);
    }
  }

  const added = [...addedNames.keys()].filter((n) => !removedNames.has(n));
  const removed = [...removedNames.keys()].filter((n) => !addedNames.has(n));
  const changed = [...addedNames.keys()].filter((n) => removedNames.has(n));
  const named = new Set([...added, ...removed, ...changed]);

  let breaking: string | null = null;
  if (/^\w+(\([^)]*\))?!:/.test(title.trim())) breaking = 'marked "!" in the title';
  else if (/BREAKING[ -]CHANGES?\b/.test((body || '').replace(/<!--[\s\S]*?-->/g, ''))) {
    breaking = 'BREAKING CHANGE in the description';
  } else {
    const gone = removed.filter((n) => removedNames.get(n));
    if (gone.length) breaking = `removes export ${gone[0]}`;
  }

  return {
    added,
    changed,
    removed,
    touched: [...touched].filter((n) => !named.has(n)),
    testsAdded: Math.max(0, testsAdded - testsRemoved),
    breaking,
  };
}

function names(list: string[], max = 2): string {
  const shown = list.slice(0, max).join(', ');
  return list.length > max ? `${shown} +${list.length - max}` : shown;
}

// Up to four short chips for the video, most telling first.
export function highlightChips(ins: Insights): string[] {
  const chips: string[] = [];
  if (ins.breaking) chips.push('Breaking change');
  if (ins.added.length) chips.push(`New: ${names(ins.added)}`);
  if (ins.changed.length) chips.push(`Changed: ${names(ins.changed)}`);
  if (ins.removed.length) chips.push(`Removed: ${names(ins.removed)}`);
  if (!ins.added.length && !ins.changed.length && !ins.removed.length && ins.touched.length) {
    chips.push(`Inside ${names(ins.touched)}`);
  }
  if (ins.testsAdded) chips.push(`${ins.testsAdded} new test${ins.testsAdded === 1 ? '' : 's'}`);
  return chips.slice(0, 4);
}
