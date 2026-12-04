# Pool Shot Planner

A website that reads a photo or video of a pool table and maps out every shot
of the run-out: which ball, which pocket, how to hit it, and where the cue ball
should end up for the next shot.

Works with both ball sets:

- **Numbered balls** (American pool, 2¼″ balls 1–15) for 8-ball, 9-ball,
  10-ball or clearing the table, on 7, 8 or 9 ft tables.
- **Reds & yellows** (English blackball pool, 2″ balls, 7 reds, 7 yellows and
  the black) on 6 or 7 ft tables with the tighter English pockets.

Everything runs in the browser (plain HTML/CSS/JS modules, no build step, no
server). Photos and videos are never uploaded.

## Run it

Any static file server works, e.g.

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk won't work because browsers block ES
modules on `file://`.)

## Using it

1. **Upload a photo or video** (or drag it onto the table). For video, the page
   finds the last moment the balls were still; you can also pause anywhere and
   press *Use this frame*.
2. **Check the detection.** In the *Photo* tab, drag the four numbered corners
   onto the outer corners of the cloth if they're off. In the *Shot map* tab,
   drag balls to fix positions, tap a ball to change its number, or add/remove
   balls. Orange rings mark balls the detector was unsure about.
3. **Pick the balls** (numbered, or reds & yellows), **the game** (8-ball /
   blackball with open table or your group, 9-ball, 10-ball, or clear the
   table), your level and table size.
4. **Follow the plan.** Step through each shot to see the aim line, ghost ball,
   object-ball path, cue tip position, speed, and where the cue ball stops.

## How it works

| File | What it does |
| --- | --- |
| `js/vision.js` | Finds the cloth by its dominant colour, fits the four table edges, rectifies to a top-down view with a homography, finds balls as non-cloth blobs (splitting touching balls with k-means) and identifies numbers from colour and stripe/solid white fraction. |
| `js/physics.js` | Ghost-ball shot geometry for direct and one-rail bank shots, blocking checks, pocket acceptance angles, a make-probability model based on cut angle, distances and the player's aim error, and cue-ball travel after contact (stun/follow/draw at five speeds, cushion rebounds, scratch and kiss checks). |
| `js/planner.js` | Beam search over whole shot sequences with game rules, scoring each line by the chance of making every shot while leaving a makeable next shot. |
| `js/render.js` | Canvas drawing of the table, balls and plan overlay. |
| `js/sample.js` | Renders a synthetic perspective photo for the built-in example (also a detector self-test). |
| `js/app.js` | UI wiring: uploads, video frame picking, editing, settings. |

Limits: it assumes a level table and typical cloth, ignores side spin, throw and
combination shots, and colour identification can be fooled by lighting or by a
ball the same colour as the cloth. Percentages are for comparing shots, not exact.

## Tests

```sh
node tests/planner.test.mjs
```
