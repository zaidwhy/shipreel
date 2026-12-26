# ShipReel handoff (2026-12-26)

## State

- Public, MIT, v0.1.0 released with `demo.mp4` and `demo.vtt`. Not on npm.
- `npm test` 82 of 82; CI on Linux and Windows, Node 22 and 24.
- Eleven styles: four looks and seven films in `src/films/`, each with a landscape and a portrait layout.
- `STATUS.md` is the dated record of what was checked and what was not.

## Next

Nothing is open. Ideas: check `terminal` and `poster` on a light theme; try a repo that commits its own `.shipreel.json`.

## Things that will bite

- Render time on a laptop: about a minute and a half for `standard`, over 20 minutes for `max`.
- Films do not have the five-beat cuts. A new film must list when it shows each fact (`cueTimes`), or its captions drift.
- `.github/demo.webp` shows four frames of the release video. If the default look changes, replace both together.
