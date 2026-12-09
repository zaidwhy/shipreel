// Minimal file-extension -> language + colour map (GitHub Linguist colours).
// Covers the common cases; anything unknown falls into "Other" (grey).
interface Lang {
  language: string;
  color: string;
}

const EXT: Record<string, Lang> = {
  ts: { language: 'TypeScript', color: '#3178c6' },
  tsx: { language: 'TypeScript', color: '#3178c6' },
  js: { language: 'JavaScript', color: '#f1e05a' },
  jsx: { language: 'JavaScript', color: '#f1e05a' },
  mjs: { language: 'JavaScript', color: '#f1e05a' },
  cjs: { language: 'JavaScript', color: '#f1e05a' },
  py: { language: 'Python', color: '#3572A5' },
  rb: { language: 'Ruby', color: '#701516' },
  go: { language: 'Go', color: '#00ADD8' },
  rs: { language: 'Rust', color: '#dea584' },
  java: { language: 'Java', color: '#b07219' },
  kt: { language: 'Kotlin', color: '#A97BFF' },
  c: { language: 'C', color: '#555555' },
  h: { language: 'C', color: '#555555' },
  cpp: { language: 'C++', color: '#f34b7d' },
  cc: { language: 'C++', color: '#f34b7d' },
  hpp: { language: 'C++', color: '#f34b7d' },
  cs: { language: 'C#', color: '#178600' },
  php: { language: 'PHP', color: '#4F5D95' },
  swift: { language: 'Swift', color: '#F05138' },
  scala: { language: 'Scala', color: '#c22d40' },
  sh: { language: 'Shell', color: '#89e051' },
  bash: { language: 'Shell', color: '#89e051' },
  html: { language: 'HTML', color: '#e34c26' },
  css: { language: 'CSS', color: '#563d7c' },
  scss: { language: 'SCSS', color: '#c6538c' },
  vue: { language: 'Vue', color: '#41b883' },
  json: { language: 'JSON', color: '#292929' },
  yml: { language: 'YAML', color: '#cb171e' },
  yaml: { language: 'YAML', color: '#cb171e' },
  toml: { language: 'TOML', color: '#9c4221' },
  md: { language: 'Markdown', color: '#083fa1' },
  mdx: { language: 'Markdown', color: '#083fa1' },
  rst: { language: 'reStructuredText', color: '#141414' },
  sql: { language: 'SQL', color: '#e38c00' },
  dockerfile: { language: 'Dockerfile', color: '#384d54' },
};

const OTHER: Lang = { language: 'Other', color: '#8b949e' };

export function langForFile(filename: string): Lang {
  const base = filename.split('/').pop() ?? filename;
  if (base.toLowerCase() === 'dockerfile') return EXT.dockerfile;
  const ext = base.includes('.') ? base.split('.').pop()!.toLowerCase() : '';
  return EXT[ext] ?? OTHER;
}
