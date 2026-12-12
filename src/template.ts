// Rule-based template selection. No LLM: just the change shape and wording.
import type { ChangedFile, TemplateKind } from './types.js';

export interface TemplatePick {
  template: TemplateKind;
  reason: string;
}

function isDocFile(name: string): boolean {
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

const VERSION_MANIFESTS = [
  'package.json',
  'cargo.toml',
  'pyproject.toml',
  'setup.py',
  'version',
  'version.txt',
  'gemfile.lock',
  'composer.json',
];

export function pickTemplate(
  title: string,
  body: string,
  files: ChangedFile[]
): TemplatePick {
  const t = title.toLowerCase();
  const b = (body || '').toLowerCase();
  const prefix = /^(\w+)(\([^)]*\))?!?:/.exec(t)?.[1]; // conventional-commit type
  const names = files.map((f) => f.filename.toLowerCase());
  const docCount = names.filter(isDocFile).length;
  const docRatio = files.length ? docCount / files.length : 0;
  const additions = files.reduce((s, f) => s + f.additions, 0);
  const deletions = files.reduce((s, f) => s + f.deletions, 0);

  // 0. An explicit conventional-commit type is the author's own label; it beats
  // every wording heuristic below (a "refactor:" PR whose body says
  // "closes #12" is still a refactor).
  const PREFIX_KIND: Record<string, TemplateKind> = {
    feat: 'feature', feature: 'feature',
    fix: 'fix', bugfix: 'fix', hotfix: 'fix',
    refactor: 'refactor', style: 'refactor', perf: 'refactor',
    docs: 'docs',
    release: 'release',
  };
  if (prefix && PREFIX_KIND[prefix]) {
    return {
      template: PREFIX_KIND[prefix],
      reason: `conventional-commit type "${prefix}:" in the title`,
    };
  }

  // 1. Release / version bump.
  const touchesManifest = names.some((n) =>
    VERSION_MANIFESTS.includes(n.split('/').pop() || n)
  );
  if (
    prefix === 'release' ||
    prefix === 'chore' && /\b(release|bump|version)\b/.test(t) ||
    /\b(release|bump version|version bump|changelog)\b/.test(t) ||
    (/\bv?\d+\.\d+\.\d+\b/.test(title) && touchesManifest)
  ) {
    return {
      template: 'release',
      reason: `title/manifest signals a version release${touchesManifest ? ' (version manifest changed)' : ''}`,
    };
  }

  // 2. Docs.
  if (prefix === 'docs' || docRatio >= 0.7) {
    return {
      template: 'docs',
      reason: `${docCount} of ${files.length} changed files are documentation`,
    };
  }

  // 3. Fix.
  if (
    prefix === 'fix' ||
    prefix === 'bugfix' ||
    /\b(fix(e[sd])?|bug|hotfix|regression|crash|broken|patch(e[sd])?|resolve[sd]?|close[sd]? #)\b/.test(
      t
    ) ||
    /\b(fixe?[sd]?|close[sd]?|resolve[sd]?):?\s+([\w.-]+\/[\w.-]+)?#\d+/.test(b) ||
    /\b(fixe?[sd]?|close[sd]?|resolve[sd]?):?\s+https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+/.test(b)
  ) {
    return { template: 'fix', reason: 'title/body describes a bug fix' };
  }

  // 4. Refactor.
  if (
    prefix === 'refactor' ||
    prefix === 'style' ||
    prefix === 'perf' ||
    /\b(refactor|clean[- ]?up|rename|simplif|restructure|tidy|dedup|deduplicat|reorganiz)\b/.test(
      t
    ) ||
    (deletions > additions * 1.3 && additions > 0)
  ) {
    return {
      template: 'refactor',
      reason:
        deletions > additions * 1.3
          ? `removes more than it adds (-${deletions}/+${additions})`
          : 'title describes a refactor',
    };
  }

  // 5. Feature (explicit).
  if (
    prefix === 'feat' ||
    prefix === 'feature' ||
    /\b(add|feat|feature|implement|introduce|support|new|enable)\b/.test(t)
  ) {
    return { template: 'feature', reason: 'title describes a new capability' };
  }

  // 6. Default: treat net-additive change as a feature.
  return {
    template: 'feature',
    reason: `no explicit signal; net +${additions}/-${deletions} reads as additive`,
  };
}
