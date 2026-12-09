# templates/

The scene is a single HTML template with five beats. Because every value in it
(title, diffstat, hunk, files, colours) comes from the PR, the template is built
in code - `src/scene.ts` is its single source of truth. That file holds the full
HTML and CSS and exposes `window.__seek(ms)` so the renderer can drive it frame
by frame.

`example.html` in this folder is a real generated scene (from sindresorhus/ky#881).
Open it in any browser to watch the animation auto-play - it is exactly what the
renderer screenshots into the MP4.

Regenerate it for any PR with:

```bash
node dist/index.js <pr-url> --no-render --html templates/example.html
```
