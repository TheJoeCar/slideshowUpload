# Transition QA tools

Headless-Chromium tools for checking `/view` transitions. They need `node` (with a
global `WebSocket`), Chromium (`CHROME=/path/to/chrome` to override), ImageMagick
(`montage`) and a **scratch** copy of the app — never the real one — on
`QA_BASE` (default `http://127.0.0.1:8765`) with at least two photos in it.

```bash
export QA_DIR=/tmp/slideshow-qa/app          # scratch copy (defaults to this)
export QA_PASSWORD_FILE=/tmp/slideshow-qa/pw # scratch app's ADMIN_PASSWORD
export QA_PHOTOS=/tmp/slideshow-qa/photos    # test photos to upload

tools/qa/qa.sh sync && tools/qa/qa.sh start && tools/qa/qa.sh seed
tools/qa/qa.sh config '{"slide_duration": 2}'   # fast photos; compat_mode, decorations, …
tools/qa/runall.sh /tmp/shots 3 lights tree bells snowman   # frames + sheet-<name>.jpg
tools/qa/audit.mjs "$QA_BASE" x --slow 12 lights tree bells | tools/qa/audit-report.py -
```

| Tool | What it does |
|------|--------------|
| `capture.mjs` | Screenshots of one transition at exact offsets of animation time. The page runs for real, but when the transition under test starts (the second one on the page, the first photo → photo) everything time-based is slowed by `--slow`: `performance.now`, rAF timestamps, long timers and animation playback. Frames can lag a few hundred ms of animation time under software rendering, so trust `audit.mjs` over screenshots for timing questions. |
| `runall.sh` | Runs `capture.mjs` per transition (one browser each; background pages get throttled), prints `summary.py` and builds a 3x3 contact sheet per transition. |
| `summary.py` | Lists each capture: when the effects were cleared, console errors, leftover effects, or whether the transition hit the slideshow's safety timeout. |
| `audit.mjs` + `audit-report.py` | Freezes each transition mid-run and checks every script-made animation for keyframes that blend towards the element's own value: `HEAD` = a property's first keyframe is not at offset 0, `TAIL` = its last keyframe is not at offset 1. `END BAD` means a slide is not back to its base transform/opacity/filter once the effects are cleared. `play()` blends back on purpose; `playHeld()` holds the last keyframe. |
| `kfscan.py` | Static version of the same check for one block of `static/view.js`: `kfscan.py static/view.js '    snowfall: {'`. `??` lines are keyframes built by a helper, which it cannot read. |

`qa.sh sync` patches the scratch `view.js` so the slideshow logs transition errors
instead of swallowing them; `capture.mjs` reports them as `errors=…`.
