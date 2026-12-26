# Afterboard

A teacher fixes a plus sign just before class ends. Two students took photos before the correction. One took a photo after. Which sign goes in your notes?

[Open Afterboard](https://kuma0128.github.io/afterboard/) · [Slides (PPTX)](docs/Afterboard.pptx) · [Slides (PDF)](docs/Afterboard.pdf)

## Two short experiments

1. Choose **Majority vote**, then **Latest view**. Watch the sign in ΔG = ΔH − TΔS. The three close-ups show exactly which stroke disappeared. Choose **Source map** and inspect the graph. Part of it comes from the second photo. Nobody saw the striped corner.
2. Open **Check a line** and **Try the art show puzzle**. Would you tell a friend to meet in A3 at 3 PM? The first notice said B7 at 3 PM. The teacher moved it to A3 at 5 PM. Each photo saw half of the line. The composite shows a meeting that was never posted.

![Two marked locations that no one photo saw together](docs/line-check.png)

The drawings and camera views in both experiments are simulated. The puzzle uses known ground truth to illustrate the risk. On an arbitrary board, Afterboard only measures visibility. A complete view can still contain the wrong answer.

## Try files from disk

Download the three new synthetic test photos [1](docs/seat-1.jpg), [2](docs/seat-2.jpg), [3](docs/seat-3.jpg). Or use two to four JPEG, PNG or WebP photos of the same flat board.

- Choose **Use my photos**. Order them oldest first. File times are only an initial guess.
- Mark the four board corners in each photo. Use **Cover** to brush over the red dot in photo 3, or over people and glare in your own pictures. Check the edges. After changing the outline, confirm each affected cover before building again.
- Build the board. In **Check a line**, drag a box around the equation. You can move the selection with the arrow keys and resize with Shift and an arrow. Shrink the box if it includes an obstruction.
- Save an evidence PNG. Compare it to [this example](docs/equation.png). The separate **Save image** button exports the entire board with its sources.

## Run locally

Node 20 or later. No package installation or build step.

```sh
node serve.mjs                 # http://127.0.0.1:4173
node --test
node bench/cameras.mjs         # 96 simulated triples
node bench/cameras.mjs --holdout  # 192 more
```

A static host also works. Opening index.html directly can block the ES modules.

## How the reconstruction works

1. Four corners define a homography. For each board pixel the inverse warp samples the photo bilinearly. Dense regions get four samples. Areas outside the photo and anything the user painted over count as invisible.
2. Each pixel comes from its newest unblocked photo. Pixels with no source stay hatched. The source map records the photo index at each point. Nothing fills missing ink. A separate majority comparison breaks ties in favor of more recent photos.
3. At half resolution, a local background estimate converts brightness to ink strength. Nearby matching ink can move up to four analysis pixels. The comparison ignores specks, rims and boundaries of covered areas. Strong disagreement in both directions can trigger an alignment warning. The user checks the original crops.
4. For a selection, each pixel has at most four visibility bits. The bitwise intersection across the box identifies every photo that saw the whole area. An empty bit pattern identifies a gap. When no one photo suffices, the app checks at most 16 subsets to find the fewest photos that cover the box.
5. A second question needs a different calculation. How few spots would demonstrate the problem to a classmate? A dynamic program stores the shortest list of spots for each remaining intersection. An empty intersection means no photo sees those spots together. Sometimes it takes three spots even though every pair shares a photo. For each spot the app picks an actual pixel nearest the center of its pattern.

See [reconstruction](src/core/pipeline.js), [ink comparison](src/core/compare.js), [line check](src/core/line.js), [cover review](src/ui/project.js) and [evidence export](src/ui/line.js).

## What the tests establish

[The line tests](tests/line.test.js) compare both minimum counts to a separate exhaustive search on all 65,536 visibility patterns for four spots and four photos. This checks the combinatorics given the masks. A person still has to mark them accurately.

In the first camera simulation the detector missed all 16 faint edits. The [pilot rerun](bench/pilot.json) includes the revised sensitivity and drift check. The [holdout](bench/holdout.json) changed the seed, lighting, perspective and corner errors. Each row below uses 32 new synthetic triples. A simple fixed pixel test checks for the vertical arm of the plus. It can misread pale ink or a misplaced sign.

| Holdout case | Observation |
| --- | --- |
| Dark plus corrected to minus | Latest view read minus 32 times. Majority read minus 0 times. |
| Unchanged dark plus | No change flags in 32 cases. |
| Fine, pale correction | 32 flags near the sign. The pixel test read minus in 26 latest views. |
| Unchanged, large corner errors | All 32 had false flags. The alignment warning appeared in 31. |
| Correction hidden in the last shot | All 32 selections pointed to an earlier complete view. |
| Hidden in every shot | All 32 selections were marked missing. |

These are controlled tests. There has been no classroom field trial.

## Limits and privacy

- The newest visible patch may be stale or wrong. Verify important details against the photographs. Pale strokes, color-only edits, curved boards and poor corners can defeat comparison.
- Order, corners and covers are manual. Automatic shape estimation assumes a full camera view. Selecting a known aspect can help.
- The page processes photos in memory. It has no upload or analytics code and its content policy blocks outgoing script connections. Reloading clears your work.
- The evidence image includes the selection and its visible source strips. The app replaces covered pixels with opaque stripes before resizing the strips. Neither export copies the original file metadata. An uncovered face or name can still be visible. Check the result before sharing.
- Input limits are 30 MB and 64 megapixels per file with a 240 px minimum short side. HEIC needs conversion first. Large photos can briefly pause the tab or strain phone memory.

## Credits

HACKRISE ’26 · Afterboard · Taisei Ito (aeoux5), individual entry. MIT license.

OpenAI Codex and Claude Opus 5.6 via Claude Code CLI contributed substantially to design, code, tests, writing and review. The demonstration uses synthetic narration from OpenAI Sound. The drawings, simulated camera images and test cases were made for this project. The running site uses JavaScript and the Canvas API, with no model service.
