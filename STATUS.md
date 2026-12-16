# ShipReel v1 - honest status

Date: 2026-12-09. Everything here was run, not assumed.

## Verified end-to-end

The fetch (Octokit, three endpoints, no clone) works against real public PRs. From the fetched
data, ShipReel prints a full analysis JSON: title, human sentence, author, diffstat, language
breakdown, signature hunk, top files, linked issue, and the "why" line. The signature-hunk parser
and the rule-based template selector were both exercised on real PRs.

All five templates were hit on real pull requests:

| Template | PR tested |
|---|---|
| `fix` | sindresorhus/ky#881 |
| `feature` | sindresorhus/ky#874 |
| `release` | darthjee/ward#251 |
| `docs` | grAItools/project-blueprints#9 |
| `refactor` | firetellcom/firetell-voice-ai-demo#1 (rendered to MP4 on 2026-12-13, 1920x1080, 20.0s) |

The HTML scene (one template, five beats, self-contained) renders in headless Chrome, and the
render step produced a real file: `demo.mp4`, h264, 1920x1080, 20.0s, 600 frames, ~571 KB, from
ky#881. One frame per beat was extracted with ffmpeg and visually checked.

## Nothing is stubbed

All three priorities from the brief are implemented and verified: the fetch + signature-hunk +
template logic, one HTML template that renders, and the render-to-MP4 step producing a real file.

## Known limitations (scoped out of v1, not bugs)

Binary and very large files have no `patch` in the API response, so the signature hunk falls back
gracefully when there is nothing to show. The files list is capped at 300. Avatars are fetched over the network at render
time; without network the author chip shows just the handle.

## HyperFrames

HyperFrames is available on this machine but is not required. The render step is puppeteer-core
(driving a Chrome you already have) plus ffmpeg, which is self-contained and downloads nothing.

## 2026-12-13 polish

- Issue links: `#N`, `owner/repo#N` and full issue URLs are all detected; a same-repo URL collapses
  to `#N`. Only a closing keyword (fixes/closes/resolves) prints "Closes"; a bare mention prints
  "Refs", because a PR that only mentions an issue does not close it (v1 printed "Closes" for any
  `#N` in the body). References inside HTML comments (PR templates) are ignored.
- Template: an explicit conventional-commit type in the title (`refactor:`, `fix:`, ...) now wins
  over body wording, so a `refactor:` PR whose body says "closes #12" stays a refactor.
- Tests: `npm test` builds and runs 10 offline tests (issue links, why line, template choice,
  title sentence, signature hunk). No network needed.
- Not decided: license and whether to publish on github.com/zaidwhy (Zaid's call).

## 2026-12-15 themes

- A theme JSON (colours, font, wordmark) from `--theme <file>` or the repo's own `.shipreel.json`
  (default branch), else the built-in dark theme. Palettes below 4.5:1 (text) or 3:1 (muted, diff,
  accents) contrast against the background are refused.
- Verified: `npm test` 18/18 (8 new theme tests). ky#881 rendered with the default theme
  (no `.shipreel.json` in ky, so the 404 fallback ran) and with a light theme; frames checked.
  A `--theme` file with `text: #222` exits with "contrast 1.19:1, needs at least 4.5:1".
- Not verified: a live repo that has a `.shipreel.json` (none exists yet), so the found-file
  path of `fetchRepoTheme` has only been type-checked.
- Default look changed slightly: code lines now use the diff colours instead of lighter tints,
  and the code panel uses the background colour instead of a darker shade.

## 2026-12-15 visual pass and quality levels

- Scene rebuilt as motion graphics: masked word reveals, staggered rises, blur-dissolve beat exits
  with a 250 ms overlap, slow camera push per beat, drifting accent light and dot grid, vignette,
  film grain, chapter counter and segmented progress. The count-up numbers are gone (a paused frame
  now always shows the true value). Changed lines are highlighted and context dimmed, which needed
  `beforeChanged` / `afterChanged` on the hunk; the 14-line window now opens two lines above the
  first change instead of at the top of the hunk.
- `--quality draft|standard|high|max`. Measured on ky#881, this laptop:

  | Level | Output (ffprobe) | Size | Render time |
  |---|---|---|---|
  | draft | 1280x720, 24 fps, 480 frames | 0.36 MB | 34 s |
  | standard | 1920x1080, 30 fps, 600 frames | 4.2 MB | 84 s |
  | high | 1920x1080, 60 fps, 1200 frames | 7.5 MB | 162 s |
  | max | 3840x2160, 60 fps, 1200 frames from 3600 sub-frames | 43.2 MB | 1333 s |

  All four are 20.0 s and tagged bt709.
- `npm test` 23/23. Not verified: playback on a phone or in a social upload (re-encode may
  soften grain); motion blur is visible only as a slight softening of moving words.

## 2026-12-15 styles

- `--style cinematic|editorial|terminal|poster|auto`, and `"style"` in a theme file. Each look
  has its own type, motion functions and beat transition; a per-PR seed varies light positions,
  sweep directions and numeral placement. `auto` hashes the repo name (eight sample repos spread
  across all four looks).
- Verified: `npm test` 27/27; screenshots of every look on ky#881; draft MP4s of editorial,
  terminal and poster on ky#874 (1280x720, 480 frames, 20.0 s each); a standard poster render.
  Fixed on the way: the terminal cursor bled through hidden beats (visibility on a child
  overrides a hidden parent), poster HUD text vanished on accent panels, and the cover sweep had
  no visible edge between two dark beats.
- Grain now stays on at every quality level (draft dropped it, which is what let banding show).
  Draft (CRF 28) still shows faint vignette banding under a gamma boost; standard does not.
- Not verified: max quality with the new looks, light themes with terminal and poster.

## 2026-12-15 films

- Four film styles beside the four looks: `rewrite` (the diff rewrites itself, then dissolves
  into the title), `city` (an isometric city of changed lines), `fingerprint` (strands grown
  from each changed line) and `frontpage` (a newspaper front page). They share one canvas shell
  in `src/films/`, author on a 20 s clock and fit the 1920x1080 stage into any `--size`.
  `auto` now hashes across all eight styles, so a repo on `auto` may get a different look.
- Verified: `npm test` 35/35; no page errors seeking each film at six points; CLI renders of
  each film on ky#881 at standard quality (1920x1080, 600 frames, 20.0 s; 74 to 131 s each);
  frames checked for the rewrite hunk pick (source/utils/body.ts, +3 -4) and the frontpage stamp.
- Not verified: light themes on the films, max quality, a rendered vertical size (only the fit
  transform is unit-tested).

## 2026-12-16 three more films

- `onetake` (one camera move with no cuts over cards of the whole PR, the changed lines
  typing themselves), `pen` (a pen of light draws the PR as git history; the branch rejoins
  main only when merged) and `depth` (title words fly out of the distance, the hunk as two
  orbiting layers). Built from the first three drafts, stretched to the 20 s clock, and on the
  shared shell. `auto` now spreads across eleven styles.
- Verified: `npm test` 38/38; no page errors in all three on ky#881, on it with no patch,
  and on it as an open PR; frames checked for each; CLI renders on ky#881 at standard quality
  (1920x1080, 600 frames, 20.0 s; 52 to 55 s each).
- Not verified: light themes, max quality, a rendered vertical size.

## 2026-12-15 smarter picks

- The signature hunk and key files are now chosen by rules instead of size alone: noise files
  (lock, generated, vendored, minified, snapshot) are skipped, source outweighs config, tests and
  docs, comment and import lines count for a quarter, PR-title words and changed signatures add a
  bonus, and key files lead with the signature file and mix kinds. Details in the README.
- Verified: `npm test` 42/42 (15 new pick tests). On ky#881 (diff rebuilt offline from git into
  `test/fixtures/ky-881.json`), the hunk moved from a 30-line test in `test/browser.ts` to the
  `flush()` fix in `source/utils/body.ts`, and key files now lead with the two source files.
- Not verified: an MP4 render with the new picks (no Chrome where this was built), and other live
  PRs through the API (the fetch was rate-limited there).

## 2026-12-15 highlights, issue titles and offline runs

- Beat 2 shows up to four highlight chips: breaking change, new / changed / removed functions
  and types, the function a change sits in, and net new tests. Beat 3's heading names the kind of
  change ("The fix", "The new code"). The WHY beat adds the linked issue's title when the body is
  only "Fixes #N" (one more endpoint, `GET /issues/{n}`, which fails quietly).
- CLI: `--explain` lists the top five hunk candidates with scores and reasons; `--save-raw` and
  `--raw` save the fetched PR data and re-run from it with no network.
- Verified: `npm test` 54/54 (12 new). On ky#881 from the fixture: chips "Inside withProgress()"
  and "3 new tests" (checked against the diff: three new test cases, one renamed), WHY "Closes #878
  - onDownloadProgress never emits percent: 1 for empty response bodies".
- Not verified: an MP4 render with the chips (no Chrome where this was built), so their spacing on
  the size beat has only been checked in the HTML, not on screen; and the live issue fetch, which
  has only been type-checked (the API was rate-limited there).

## 2026-12-15 steering, sharing and batch runs

- `--ignore`, `--focus` and `--hunk`, plus `ignore` / `focus` in `.shipreel.json`. Checked on
  ky#881 from saved data: ignoring `source/utils/**` moves the pick to `test/browser.ts`;
  `--hunk stream.ts:2` shows the second hunk of `test/stream.ts`; typos and ambiguous names
  are errors. Glob matching avoids RegExp, so a hostile pattern in a repo file stays fast (tested).
- `--post` (plain-text post) and `--captions` (.vtt or .srt, one cue per beat on the scene's own
  beat cuts). Both written and checked for ky#881.
- Several PRs in one run with `--out-dir`; one failure is reported and the rest carry on (tested
  with one good and one missing saved file).
- CLI polish: a flag with no value, an unknown option, or a bad `--fps` / `--size` now stops with
  a clear message; `--help` exits 0; summary labels line up.
- Not verified here: an MP4 render or a live GitHub fetch for this round, because this sandbox
  has no Chrome and the GitHub API was rate-limited. Everything else ran offline; 69 of 69 tests pass.

## 2026-12-16 landed PRs #1 to #3 on the films

- Smarter picks, highlight chips and `--explain` / `--raw`, and steering, post text, captions and
  batch runs (PRs #1 to #3) are on master as 470b554, d753bff and 3397548, on top of the films.
- Fixed where the two lines of work met: captions were timed to the five-beat cuts, which no film
  has, so each film now lists when it shows each fact (`cueTimes`); `rewrite` chose its own hunk
  and ignored `--hunk`, so it now follows the signature hunk; the README `--style` row had lost
  three films.
- Verified: `npm test` 81/81; a draft CLI run on ky#881 with `--style rewrite --captions --post`
  (1280x720, 480 frames, 20.0 s) whose captions start at the code (2.9 s) and whose hunk is the
  `flush()` fix in source/utils/body.ts; frames of all seven films on a light brand theme and at
  1080x1920, with no page errors.
- Known: at 1080x1920 the films are letterboxed into a 16:9 band (fitted, not cropped), which is
  small on a phone.

## 2026-12-16 films on a phone, and max quality

- A tall frame (`--size 1080x1920`) fits the film into a band across the middle and fills the
  space above with the repo and title and below with the numbers, files, state and reason
  (`portraitBands` in `src/films/shell.ts`). Wide and square frames are unchanged.
- Verified: `npm test` 82/82; frames of all seven films at 1080x1920; a CLI render of `city` at
  1080x1920 (600 frames, 20.0 s, 61 s); a `--quality max` render of `pen` on ky#881 (3840x2160,
  60 fps, 1200 frames, 20.0 s, 970 s, 144 MB) with a frame checked.

## 2026-12-16 films composed for a phone

- Tall frames (height at least 1.2x width) now get a 1080x1920 stage (`stageSize` in
  `src/films/shell.ts`), and each film has its own portrait composition: `rewrite` sizes its code
  to the stage and sets the numbers two by two, `city` and `fingerprint` keep the sky or the mark
  above the text, `frontpage` reads the page closer, `onetake` stacks its cards and travels down,
  `pen` runs main top to bottom, `depth` stacks into one column. This replaces the band layout.
- Verified: `npm test` 82/82; frames of all seven at 1080x1920 compared side by side with the band
  version; landscape frames of all seven unchanged; no page errors.
- Remote branches `smarter-picks`, `highlights`, `power` deleted (an in-memory merge of `power`
  into master added nothing but my own deliberate changes).
- Light brand theme checked on all seven portrait layouts (frames at 8 s and 17.5 s): text and
  lines read on the light ground; the code cards in `onetake` and `depth` stay dark by design.
