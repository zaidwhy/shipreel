# ShipReel

Turn a GitHub pull request into a 20 second silent video that shows what changed and why.

[![Four frames from a ShipReel video: the pull request's title, its size, the fix as before and after code, and the issue it closes](.github/demo.webp)](https://github.com/zaidwhy/shipreel/releases/download/v0.1.0/demo.mp4)

Those are four frames from the video of [sindresorhus/ky#881](https://github.com/sindresorhus/ky/pull/881)
([watch it](https://github.com/zaidwhy/shipreel/releases/download/v0.1.0/demo.mp4), 4 MB). One command made it:

```
shipreel https://github.com/sindresorhus/ky/pull/881 --out demo.mp4
```

ShipReel reads the PR through the GitHub REST API, without cloning the repo. Written rules, not a language model, decide
which lines best explain the change, so the same PR always gives the same video and `--explain` can say why it chose them.

## What it produces

A 20 second, five-beat clip (720p to 4K, see Quality):

1. **The WHAT** - the PR title as a plain sentence, with the real `owner/repo #N` and author chip.
2. **The diffstat** - `+N / -N`, file count, commit count, a language-coloured bar, and up to four highlight chips: a breaking change, new / changed / removed functions and types, the function the change sits in, and how many tests the PR adds (see "Highlights").
3. **The signature hunk** - headed by what kind of change it is ("The fix", "The new code", "The refactor"), the change that best explains the PR, shown before / after, with changed lines highlighted and context dimmed. Source code wins over tests and docs, lockfiles and generated files are skipped, and words from the PR title count (see "How the picks work").
4. **Key files** - up to six changed paths that best explain the PR, led by the signature hunk's file, with per-file `+/-` counts and a bar sized to each file's share.
5. **The WHY** - the linked issue (`Closes #N` when the body uses a closing keyword, `Refs #N` for a bare mention; `owner/repo#N` and issue URLs count too) with the author's own explanation, or the issue's title when the body is only "Fixes #N"; without an issue, the first real line of the PR body.

Words rise out of masks one at a time, each beat leaves in a blur dissolve as the next one
builds, and the camera pushes in slowly through every beat. A chapter counter and a segmented
progress bar frame the shot, and a film grain hides gradient banding after compression. Numbers
are never counted up: a paused frame always shows the real value.

The scene is silent and caption-only by design. The template (accent colour + label) is chosen from the change shape: `feature`, `fix`, `refactor`, `docs`, or `release`.

## Install

```bash
npm install
npm run build
npm test        # builds, then runs the offline tests
npm link        # optional: puts the `shipreel` command on your PATH
```

Requirements:
- **Node 22.12+** (what `puppeteer-core` 26 requires)
- **ffmpeg** on `PATH` (for the MP4 step)
- **Chrome / Chromium / Edge** installed (for the render step). ShipReel uses `puppeteer-core` and drives a browser you already have - it downloads nothing. Point it at a specific binary with `PUPPETEER_EXECUTABLE_PATH` if auto-detection misses.

A GitHub token is optional. ShipReel uses `GITHUB_TOKEN` / `GH_TOKEN` if set, otherwise falls back to `gh auth token`, otherwise runs unauthenticated (fine for public PRs, just a lower rate limit).

## Usage

`node dist/index.js` and, after `npm link`, `shipreel` are the same command.

```bash
# Full run: analyse + render the MP4
node dist/index.js <pr-url> --out demo.mp4

# Analyse only - prints the extracted JSON, no video (fast, no browser needed)
node dist/index.js <pr-url> --no-render

# Also drop the raw HTML scene (open it in a browser to preview the animation)
node dist/index.js <pr-url> --out demo.mp4 --html scene.html

# Save the analysis JSON to a file
node dist/index.js <pr-url> --json out.json --no-render

# See why it picked that hunk: the top five candidates with scores and reasons
node dist/index.js <pr-url> --no-render --explain

# Fetch once, then re-run offline as often as you like (no network, no rate limit)
node dist/index.js <pr-url> --no-render --save-raw pr.json
node dist/index.js --raw pr.json --out demo.mp4 --style poster

# Steer the pick when the rules guess wrong
node dist/index.js <pr-url> --ignore 'test/fixtures/**' --focus 'src/' --no-render
node dist/index.js <pr-url> --hunk body.ts:2 --out demo.mp4

# Get a ready-to-paste post and captions with the video
node dist/index.js <pr-url> --out demo.mp4 --post post.txt --captions demo.vtt

# A whole week of merged PRs in one run, one set of files each
node dist/index.js <pr-url> <pr-url> <pr-url> --out-dir reels/
```

| Option | Meaning |
|---|---|
| `--out <file.mp4>` | Render the scene to this MP4 |
| `--html <file>` | Also write the raw HTML scene (self-contained, auto-plays in a browser) |
| `--json <file>` | Write the extracted analysis JSON to a file |
| `--out-dir <dir>` | One set of files per PR: `<owner>-<repo>-<n>.mp4`, `.json`, `.txt` (post), `.vtt` (captions) and `.pr.json` (saved PR data). Needed for more than one PR |
| `--post <file>` | Write a short plain-text post (what, size, highlights, why, link) to paste where you share the video |
| `--captions <file>` | Write captions for the silent video, one per beat, timed to what the chosen style shows (`.vtt` or `.srt`) |
| `--no-render` | Fetch + analyse + print JSON only; skip the MP4 |
| `--hunk <path[:N]>` | Show this file's best hunk, or its Nth, instead of the automatic pick. A unique ending of the path is enough (`body.ts`) |
| `--ignore <glob>` | Leave matching files out of the hunk, key files and highlights (they still count in the diffstat). Repeatable |
| `--focus <glob>` | Count matching files double when picking the hunk and key files. Repeatable |
| `--explain` | Also list the top five hunk candidates with their scores and reasons |
| `--save-raw <file>` | Save the fetched PR data (PR, files, commit count, issue title) |
| `--raw <file>` | Use PR data saved with `--save-raw` instead of fetching; the url is optional, and the repo's own theme file is not fetched |
| `--style <look>` | `cinematic` (default), `editorial`, `terminal`, `poster`, the films `rewrite`, `city`, `fingerprint`, `frontpage`, `onetake`, `pen`, `depth`, or `auto`; see below |
| `--quality <level>` | `draft`, `standard` (default), `high` or `max`; see below |
| `--fps <n>` | Override the quality level's frame rate |
| `--size <WxH>` | Layout size (default `1920x1080`); `max` renders it at 2x |
| `--theme <file>` | Theme JSON; `--theme default` forces the built-in dark theme |

The full analysis JSON is always printed to stdout (an array when you pass several PRs), so `--no-render` doubles as a "what did you extract?" inspector. A missing value, an unknown option or a bad `--fps` or `--size` stops the run with a message saying which.

## Steering the picks

The rules pick well most of the time, but you know your PR better. Three ways to steer them:

- `--ignore <glob>` drops paths that should never be the star: fixtures, generated clients, snapshots.
- `--focus <glob>` counts paths double, so the change you care about wins a close call.
- `--hunk <path[:N]>` names the hunk outright. A path that matches nothing, or matches several files, is an error, so a typo never quietly falls back to the rules.

Globs: `**` crosses folders, `*` and `?` stay inside one, a trailing `/` means everything under that
folder, and a pattern with no `/` matches a file name at any depth (`*.snap`). A repo can set the
same lists for every video in its `.shipreel.json` (see Themes); command-line globs are added to them.
`--explain` shows the effect: focused hunks say `in a focus path`, and a chosen one says `chosen with --hunk`.

## Sharing

`--post` writes the text to go with the video, for LinkedIn, X, Slack or a changelog:

```
Bug fix in sindresorhus/ky #881: Fix progress callbacks for empty request and response bodies.

+92 / -27 across 5 files. Inside withProgress() and 3 new tests.
Closes #878 - onDownloadProgress never emits percent: 1 for empty response bodies

https://github.com/sindresorhus/ky/pull/881
```

`--captions` writes one caption per beat, saying in words what that beat shows, so the silent video
reads well with the sound off and is accessible to screen-reader users. Captions use the same beat
cuts as the scene, so they stay in sync. A film shows the same facts in its own order and time, so
its captions follow the film and leave out any beat it does not show.

Several PR urls (or several `--raw` files) make one video each into `--out-dir`. One PR that fails,
say a deleted or private one, is reported and skipped; the run exits with code 1 if any failed.

## How it works

```
PR url
  -> parse owner/repo/number
  -> GitHub REST (Octokit, no clone):
       GET /repos/{o}/{r}/pulls/{n}
       GET /repos/{o}/{r}/pulls/{n}/files
       GET /repos/{o}/{r}/pulls/{n}/commits
       GET /repos/{o}/{r}/issues/{n}   (the linked issue's title; skipped quietly if it fails)
  -> analyse:
       title -> human sentence
       diffstat + language bar (extension -> Linguist colour)
       signature hunk + key files (parse each patch, score by rules)
       linked issue + first body line
       template (rule-based)
  -> build HTML scene (one template, five beats)
  -> render (headless Chrome via puppeteer-core -> frames -> ffmpeg -> MP4)
```

**How the picks work (no LLM).** Each file from the `/files` endpoint carries a `patch` (a unified diff). ShipReel splits every patch into hunks and gives each a score, and the highest score across the PR becomes beat 3. The rules, in `src/diff.ts` and `src/classify.ts`:

- **Skip noise.** Lockfiles, generated, vendored, minified, snapshot and binary files are never picked while anything else changed. A PR that only touches a lockfile still gets one.
- **Source over tests and docs.** A hunk counts in full in source code, half in config, 0.3 in tests and 0.25 in docs. The weights are relative, so a tests-only or docs-only PR still shows its best test or doc hunk.
- **Size, but not size alone.** Size is the square root of the changed lines, with a bonus for a real before/after edit, so a 30-line test insertion cannot drown a 6-line fix.
- **Code, not comments.** Changed lines that are comments, doc prose, imports or lone braces count for a quarter.
- **Match the title.** Each distinct word from the PR title found in the changed lines, the hunk's function context or the path adds 25%, up to three words. Change verbs like "fix" and "add" are ignored, `camelCase` and `snake_case` names are split, and plurals are folded ("bodies" matches `body`).
- **API changes.** A changed function, class or type declaration, or an export, adds 30%.
- **Deterministic.** Ties keep the earlier file and hunk, so the same PR always gives the same video.

Key files start with the signature hunk's file. The rest are ranked by the same kind weights, the square root of their changes and title words in the path, and each pick lowers later files of the same kind (x0.8 each), so six test files cannot crowd out the source. Noise files only fill slots that nothing else can.

`--no-render` prints the reasons for the pick (`because:`) and the key files, and the JSON carries them as `signatureHunk.signals`. On sindresorhus/ky#881 the old size-only rule picked a 30-line test in `test/browser.ts`; the rules now pick the 7-line `flush()` fix in `source/utils/body.ts` (`test/fixtures/ky-881.json`).

**Highlights (no LLM).** `src/insights.ts` reads the changed lines of source files (not tests, docs or noise) for declarations: functions, classes, interfaces, types, enums, exports, `def`, `fn`, `func` and Java/C# methods. A name only in added lines is **New**, only in removed lines is **Removed**, and in both is **Changed** (its signature changed). When none of those apply, the chip names the function the change sits **Inside**, from the hunk's `@@ ... @@ context`. Test files are scanned for new test cases (`test(`, `it(`, wrappers like `browserTest(`, `def test_`, `func Test`, `#[test]`, `@Test`), net of removed ones. A **Breaking change** comes from `!` in a conventional title (`feat!:`), `BREAKING CHANGE` in the description, or a removed export. The JSON carries the details as `insights` and the chips as `highlights`; on ky#881 they read "Inside withProgress()" and "3 new tests".

**Template selection (no LLM).** Rules, first match wins, in `src/template.ts`:
- `release` - title or version manifest signals a version bump / changelog.
- `docs` - 70%+ of changed files are documentation, or a `docs:` prefix.
- `fix` - title/body describes a bug fix, or links a fixed issue.
- `refactor` - title says refactor/rename/cleanup, or the change removes far more than it adds.
- `feature` - title describes a new capability, or the change is net-additive (default).

Every pick comes with a human-readable reason (printed in the run summary).

**Rendering.** The HTML scene exposes `window.__seek(ms)`, so the renderer sets each frame's time deterministically, screenshots it, and pipes the PNG straight into ffmpeg - no intermediate frame files touch the disk. Open the `--html` output in any browser to watch the same scene auto-play.

## Styles

Four looks share the same five beats but differ in type, layout details, motion and transitions:

| Look | Type | Motion | Between beats |
|---|---|---|---|
| `cinematic` | heavy sans | words rise out of masks, blur-in details, slow camera push | blur dissolve |
| `editorial` | serif headlines, hairline rules, a giant outlined chapter numeral | slow, eased fades | the beat is wiped away left to right |
| `terminal` | monospace, `$ shipreel --why` prompts, a blinking block cursor, scanlines | output is printed, never eased | a hard glitch cut |
| `poster` | heavy uppercase on full-bleed accent panels, a solid giant numeral | words overshoot into place | each beat sweeps over the last behind a colour band |

### Films

Seven more styles drop the five-beat layout. Each is built around one idea taken from the diff
itself, so the video could only be about this change:

| Film | The idea |
|---|---|
| `rewrite` | The real before-code of the signature hunk (or, when that is not among the key files, the most balanced one) rewrites itself: removed tokens burn away, kept tokens glide to their new places, new tokens assemble from the dust. Then the code breaks into dots that swarm into the title, and the numbers and the reason land. |
| `city` | Every line of the diff is a building and every file a district. Removed lines sink into the ground, added lines rise lit, and the camera circles the city and swoops over the biggest district before the title lands over the sky. |
| `fingerprint` | Every changed line becomes a strand of light: additions grow outward, removals curl into the core. The flow field is seeded by the PR, so no two PRs draw the same mark. It ends as a poster: the mark beside the title, files and reason. |
| `frontpage` | The PR spins in as a newspaper front page. The camera reads the headline, a photo of the signature hunk and the file table, then a stamp with the PR's state lands. Every word on the page comes from the PR: facts built from its numbers, plus prose it added to docs or comments. |
| `onetake` | The PR is laid out as cards on one large world and a single camera move with no cuts reads it: title, numbers, the code (the changed lines type themselves as the camera follows the cursor), files and reason, then a pull back to the whole map and a stamp. |
| `pen` | One pen of light draws the PR as git history: along main, out into the branch with a node per commit, and back into main only if it was merged. The same light writes the title; the numbers, files and reason land beside the line. |
| `depth` | The title's words come out of the distance and fly through the lens. The hunk stands as two layers, before behind after, and the camera orbits them while the new lines light up; then the numbers, files and reason come forward. |

The films keep their own near-black and neon on the default theme. A brand theme's colours
win key by key: any colour the theme sets replaces the film's, any it leaves alone keeps it.
Each film is composed for two stages: 1920x1080, and 1080x1920 for tall frames such as
`--size 1080x1920` or `1080x1350`, where the layout is rebuilt for a phone (in `pen` the history
runs top to bottom, `onetake` stacks its cards and the camera travels down, `fingerprint` puts the
mark above the text). Other sizes fit the nearer stage without cropping.

`--style auto` picks a look from the repo name, so a repo keeps one identity across all its PRs
while different repos look different. A repo can also pin its look with `"style"` in
`.shipreel.json`; `--style` overrides both. Within a look, a seed from the PR shifts the light
positions, the sweep directions and the numeral placement, so no two videos are identical, yet
the same PR renders the same frames every time.

## Quality

| Level | Output | Notes |
|---|---|---|
| `draft` | 720p, 24 fps, CRF 28 | JPEG capture; for checking a PR quickly |
| `standard` | 1080p, 30 fps, CRF 20 | the default |
| `high` | 1080p, 60 fps, CRF 17 | smooth motion for social posts |
| `max` | 2160p, 60 fps, CRF 15, motion blur | each frame averages 3 sub-frames, the way a film shutter does |

Every level encodes H.264 with the BT.709 matrix and tags, so a player shows the same colours
Chrome painted. Without the tags, a player assumes the older BT.601 matrix and the colours shift.
The scene is a pure function of time with no CSS transitions, so a frame is identical at every
frame rate and on every run.

## Themes

A repo can make its videos match its branding by committing a `.shipreel.json` at its root.
ShipReel reads it from the repo's default branch, so a pull request from a fork cannot restyle
the upstream's video. `--theme <file>` overrides it for one run.

```json
{
  "background": "#fafaf7", "surface": "#efeee8", "border": "#d6d3c9",
  "text": "#1c1b18", "muted": "#5f5b52", "added": "#1f7a3a", "removed": "#b42318",
  "accent": { "feature": "#1f7a3a", "fix": "#b42318", "refactor": "#6b3fa0", "docs": "#1e4fbf", "release": "#8a5a00" },
  "font": "IBM Plex Sans, Helvetica",
  "wordmark": "ACME",
  "style": "editorial",
  "ignore": ["**/__snapshots__/"],
  "focus": ["src/"]
}
```

Every key is optional and falls back to the dark default. `accent` takes one colour for every PR
type or a map by type. `ignore` and `focus` take a glob or a list of up to 20 (see Steering the picks). Colours must be hex, and font names may use only letters, digits, spaces
and hyphens. The font has to be installed where the render runs. Unknown keys are refused, so a
typo shows up as an error.

ShipReel won't render a palette you can't read: `text` needs a 4.5:1 contrast against `background`,
and `muted`, `added`, `removed` and every accent need 3:1. A light background therefore needs its
own accents, because the default ones are too pale on white. A bad `--theme` file stops the run
with the failing field and its ratio. A bad `.shipreel.json` in someone else's repo only prints a
warning and falls back to the default.

## Project layout

```
src/
  index.ts      CLI + argument parsing
  github.ts     Octokit fetch (4 endpoints, token resolution)
  diff.ts       unified-diff parsing + signature-hunk scoring
  classify.ts   file kinds (source/test/docs/config/noise) + PR-title words
  insights.ts   new / changed / removed declarations, tests added, breaking changes
  steer.ts      --ignore / --focus / --hunk: glob matching and validation
  share.ts      post text and captions (WebVTT / SRT)
  analyze.ts    assemble the Analysis (sentence, why, languages, key files)
  template.ts   rule-based template selection
  lang.ts       extension -> language + colour
  scene.ts      HTML scene builder + deterministic seek()
  films/        the seven film styles on a shared shell
  theme.ts      theme parsing, validation and contrast check
  render.ts     puppeteer-core + ffmpeg -> MP4
  types.ts      shared shapes
```

## Status

Version 0.1.0, not on npm. The tests run on Linux and Windows for every push; macOS is untested. [`STATUS.md`](STATUS.md) says what
was checked on real pull requests, when, and what was not.

## Limitations

- The `/files` endpoint omits the `patch` for binary files and very large diffs; when no file has one, beat 3 says so instead of showing code.
- Avatars are fetched over the network at render time; with no network the author chip simply shows the handle.
- The PR files list is capped at 300 files.

## License

MIT, see [LICENSE](LICENSE).
