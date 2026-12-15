// Fetch PR metadata, files and commits from the GitHub REST API via Octokit.
// No clone: three endpoints only.
import { Octokit } from '@octokit/rest';
import { execFileSync } from 'node:child_process';
import type { ChangedFile, PrRef } from './types.js';
import { MAX_THEME_BYTES } from './theme.js';

export const REPO_THEME_PATH = '.shipreel.json';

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
  issueTitle?: string | null; // title of the issue the PR links, when fetched
}

function client(): Octokit {
  return new Octokit({ auth: resolveToken(), userAgent: 'shipreel/0.1.0' });
}

// The repo's own theme file on its default branch, read from the base repo so a
// fork PR cannot restyle the upstream's video. null when the repo has none.
export async function fetchRepoTheme(ref: PrRef): Promise<string | null> {
  try {
    const { data } = await client().repos.getContent({
      owner: ref.owner,
      repo: ref.repo,
      path: REPO_THEME_PATH,
    });
    if (Array.isArray(data) || data.type !== 'file' || !('content' in data)) return null;
    if (data.size > MAX_THEME_BYTES) {
      throw new Error(`${REPO_THEME_PATH} is ${data.size} bytes, over the ${MAX_THEME_BYTES} byte limit`);
    }
    return Buffer.from(data.content, 'base64').toString('utf8');
  } catch (err: any) {
    if (err?.status === 404) return null;
    throw err;
  }
}

export async function fetchPr(ref: PrRef): Promise<RawPr> {
  const octokit = client();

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

// The title of one issue, for the WHY beat. A missing, private or
// rate-limited issue gives null instead of stopping the run.
export async function fetchIssueTitle(owner: string, repo: string, number: number): Promise<string | null> {
  try {
    // GET /repos/{o}/{r}/issues/{n}
    const { data } = await client().issues.get({ owner, repo, issue_number: number });
    return typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null;
  } catch {
    return null;
  }
}
