// Fetch PR metadata, files and commits from the GitHub REST API via Octokit.
// No clone: three endpoints only.
import { Octokit } from '@octokit/rest';
import { execFileSync } from 'node:child_process';
import type { ChangedFile, PrRef } from './types.js';

const PR_URL_RE =
  /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i;

export function parsePrUrl(url: string): PrRef {
  const m = PR_URL_RE.exec(url.trim());
  if (!m) {
    throw new Error(
      `Not a GitHub PR url: ${url}\nExpected something like https://github.com/owner/repo/pull/123`
    );
  }
  return { owner: m[1], repo: m[2], number: Number(m[3]) };
}

// Prefer an explicit token, then the gh CLI token, else go unauthenticated
// (fine for public repos, just a lower rate limit).
function resolveToken(): string | undefined {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    const t = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return t || undefined;
  } catch {
    return undefined;
  }
}

export interface RawPr {
  pr: any;
  files: ChangedFile[];
  commitCount: number;
}

export async function fetchPr(ref: PrRef): Promise<RawPr> {
  const auth = resolveToken();
  const octokit = new Octokit({ auth, userAgent: 'shipreel/0.1.0' });

  // GET /repos/{o}/{r}/pulls/{n}
  const { data: pr } = await octokit.pulls.get({
    owner: ref.owner,
    repo: ref.repo,
    pull_number: ref.number,
  });

  // GET /repos/{o}/{r}/pulls/{n}/files  (paginated, cap at 300 files)
  const files: ChangedFile[] = (
    await octokit.paginate(octokit.pulls.listFiles, {
      owner: ref.owner,
      repo: ref.repo,
      pull_number: ref.number,
      per_page: 100,
    })
  )
    .slice(0, 300)
    .map((f: any) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      changes: f.changes,
      patch: f.patch,
    }));

  // GET /repos/{o}/{r}/pulls/{n}/commits (count only)
  const commits = await octokit.paginate(octokit.pulls.listCommits, {
    owner: ref.owner,
    repo: ref.repo,
    pull_number: ref.number,
    per_page: 100,
  });

  return { pr, files, commitCount: commits.length };
}
