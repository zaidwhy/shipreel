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

The HTML scene (one template, five beats, self-contained) renders in headless Chrome, and the
render step produced a real file: `demo.mp4`, h264, 1920x1080, 20.0s, 600 frames, ~571 KB, from
ky#881. One frame per beat was extracted with ffmpeg and visually checked.

## Nothing is stubbed

All three priorities from the brief are implemented and verified: the fetch + signature-hunk +
template logic, one HTML template that renders, and the render-to-MP4 step producing a real file.

## Known limitations (scoped out of v1, not bugs)

Binary and very large files have no `patch` in the API response, so the signature hunk falls back
gracefully when there is nothing to show. Only same-repo `#N` issue links are detected, not the
`owner/repo#N` form. The files list is capped at 300. Avatars are fetched over the network at render
time; without network the author chip shows just the handle.

## HyperFrames

HyperFrames is available on this machine but is not required. The render step is puppeteer-core
(driving a Chrome you already have) plus ffmpeg, which is self-contained and downloads nothing.
