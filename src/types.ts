// Shared data shapes for ShipReel.

export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

export interface ChangedFile {
  filename: string;
  status: string; // added | modified | removed | renamed
  additions: number;
  deletions: number;
  changes: number;
  patch?: string; // unified diff for the file (absent for binary / very large files)
}

export interface Hunk {
  file: string;
  header: string; // the @@ -a,b +c,d @@ line
  oldStart: number;
  newStart: number;
  before: string[]; // removed / context lines as they looked before
  after: string[]; // added / context lines as they look after
  beforeChanged: boolean[]; // per before line: removed (true) or context (false)
  afterChanged: boolean[]; // per after line: added (true) or context (false)
  addedCount: number;
  removedCount: number;
  score: number; // weight used to pick the signature hunk (see diff.ts scoreHunk)
  signals?: string[]; // plain-words reasons behind the score, for the JSON inspector
}

// What the PR does to the code's surface (see insights.ts).
export interface Insights {
  added: string[]; // functions / types declared only in added lines
  changed: string[]; // declared in both removed and added lines (signature changed)
  removed: string[]; // declared only in removed lines
  touched: string[]; // functions whose bodies changed (from hunk context), not already named above
  testsAdded: number; // net new test cases
  breaking: string | null; // why this reads as a breaking change, or null
}

export type TemplateKind = 'feature' | 'fix' | 'refactor' | 'docs' | 'release';

export interface LanguageSlice {
  language: string;
  color: string;
  changes: number;
  fraction: number; // 0..1 of total changes
}

export interface Analysis {
  ref: PrRef;
  url: string;
  // Beat 1: the WHAT
  title: string;
  whatSentence: string; // title normalised into a human sentence
  author: string;
  authorAvatar: string | null;
  repoFull: string; // owner/repo
  merged: boolean;
  state: string;
  commitCount: number;
  // Beat 2: diffstat
  additions: number;
  deletions: number;
  changedFiles: number;
  languages: LanguageSlice[];
  insights: Insights;
  highlights: string[]; // up to four chips shown under the diffstat
  // Beat 3: signature hunk
  signatureHunk: Hunk | null;
  // Beat 4: key files
  topFiles: ChangedFile[];
  // Beat 5: the WHY
  linkedIssue: string | null; // "#12" in the same repo, else "owner/repo#12"
  why: string; // linked issue reference with the issue title or first meaningful body line
  issueTitle: string | null; // title of the linked issue, when it could be fetched
  // template
  template: TemplateKind;
  templateReason: string;
}
