# Pool Shot Planner

A website that reads a photo (or a video frame) of a pool table and suggests
the best next shot: which ball, which pocket, how full to hit it, where to
strike the cue ball, how hard, and where the cue ball will finish.

Everything runs in the browser (plain HTML/CSS/JS modules, no build step, no
server). Photos and videos are never uploaded.

## Run it

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk won't work: browsers block ES modules on `file://`.)

## Using it

1. **Upload a photo or video** of the table, or press *Use example photo*.
   A photo from one end of the table, showing all four corners, works best.
2. The page finds the **table edges**, the **six pockets** and **every ball**,
   and shows them on the photo. If something is wrong, tap a ball to change its
   colour, drag it into place, add a missing ball, or use *Fix table edges*.
3. Choose **You're on**: *Open table*, *Reds* or *Yellows*.
4. Tick the **shots you can play**: straight shot (centre ball), forward
   (top spin), stun, back spin and side (English), and how often you pot.
5. Read the **best next shot**, drawn on the photo: white dashed aim line to the
   ghost ball, gold object-ball path into the pocket, blue cue-ball path and
   the ring where it finishes, plus the shot it leaves you. *Other shots* lists
   the alternatives, and *Run-out plan* looks further ahead.

Reds & yellows (English / Australian 8-ball) is the default. Numbered balls
(American pool) are also supported under *Balls*.

## How it works

| File | What it does |
| --- | --- |
| `js/vision.js` | Finds the cloth by its dominant colour and fits the four edges. Works out which edges are the long rails from the side-pocket gaps and the measured ball size (an end-on photo makes the long rails look short). Locates the pockets. Finds balls in the photo itself (colour blobs, plus a separate dark-blob pass for the black, which often reflects the cloth), splits touching balls, rejects shadows and pocket nets, and corrects for perspective: you see a ball's middle, one radius above where it touches the cloth. Calibrates ball size and estimates the table size. |
| `js/physics.js` | Ghost-ball geometry for direct and one-cushion bank shots, blocking checks, pocket acceptance angles, a pot-probability model from cut angle, distances and the player's accuracy, and the cue ball's path after contact for each technique (natural roll, top spin, stun, back spin that wears off with distance, side spin bending the first cushion rebound) at five powers, with scratch and kiss checks. |
| `js/planner.js` | Rates every available shot by pot chance x quality of the next shot, and runs a beam search for a whole run-out to break ties. Handles open table, reds and yellows (and the black last). |
| `js/render.js` | Draws the shot over the photo (projected at ball height) and on a top-down table turned to match the photo. |
| `js/app.js` | UI: uploads, video still-frame finder, editing, settings. |
| `assets/example-table.jpg` | Example photo (cropped to the table). |

Limits: it assumes a level table, ignores throw, swerve and combination
shots, and colour reading can be fooled by unusual lighting. Percentages are
for comparing shots.

## Tests

```sh
node tests/planner.test.mjs
```
