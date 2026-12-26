// Runs the example's exact cameras, outlines and masks through the live pipeline.
// The handwriting needs a canvas, so plain bars stand in for it here.

import assert from 'node:assert/strict';
import test from 'node:test';
import { applyHomography, checkQuad, invert3 } from '../src/core/homography.js';
import { rasterizeMask } from '../src/core/mask.js';
import { assemble, boardSize, straighten } from '../src/core/pipeline.js';
import { fillPolygon, rectify } from '../src/core/raster.js';
import { UNKNOWN } from '../src/core/reconstruct.js';
import {
  BOARD, boardCorners, boardToPhoto, maskOps, occludersFor, PHOTO, projectPoint, SHOTS, SPOTS
} from '../src/example/geometry.js';
import { GLYPHS, textWidth } from '../src/example/glyphs.js';
import { bar, blank, near } from './helpers.js';

const size = boardSize(BOARD.width / BOARD.height);
const index = ([x, y]) =>
  Math.floor((y * size.height) / BOARD.height) * size.width + Math.floor((x * size.width) / BOARD.width);

test('all four board corners are inside every photo', () => {
  for (const shot of SHOTS) {
    const corners = boardCorners(shot);
    assert.equal(checkQuad(corners, PHOTO.width, PHOTO.height).ok, true);
    for (const [x, y] of corners) {
      assert.ok(x > 0 && y > 0 && x < PHOTO.width && y < PHOTO.height, `${x}, ${y}`);
    }
  }
});

test('the homography agrees with the camera inside the board too', () => {
  for (const shot of SHOTS) {
    const m = boardToPhoto(shot);
    for (const spot of Object.values(SPOTS)) {
      const [ax, ay] = projectPoint(shot.camera, ...spot);
      const [bx, by] = applyHomography(m, ...spot);
      near(bx, ax, 1e-5);
      near(by, ay, 1e-5);
    }
  }
});

test('the masks tell the intended story', () => {
  const masks = SHOTS.map((shot) => rasterizeMask(maskOps(shot), size.width, size.height));
  const covered = (spot) => masks.map((mask) => mask[index(spot)]);
  assert.deepEqual(covered(SPOTS.sign), [0, 0, 0]);
  assert.deepEqual(covered(SPOTS.note), [0, 0, 0]);
  assert.deepEqual(covered(SPOTS.crossing), [0, 0, 1]);
  assert.deepEqual(covered(SPOTS.firstOnly), [0, 1, 1]);
  assert.deepEqual(covered(SPOTS.hidden), [1, 1, 1]);
});

test('three photos rebuild the board and keep the correction', () => {
  const texture = (state) => {
    const board = blank(BOARD.width, BOARD.height, 236);
    bar(board, 110, 70, 600, 11);
    bar(board, 140, 200, 14, 130);
    bar(board, 1000, 200, 14, 130);
    bar(board, 1020, 606, 510, 8);
    bar(board, 836, 890, 600, 10);
    bar(board, 130, 480, 9, 260);
    bar(board, 800, 260, 100, 16);
    if (state === 'before') bar(board, 842, 218, 16, 100);
    return board;
  };
  const layers = SHOTS.map((shot) => {
    const photo = blank(PHOTO.width, PHOTO.height, 120);
    const warped = rectify(texture(shot.board), invert3(boardToPhoto(shot)), PHOTO.width, PHOTO.height, 2);
    warped.covered.forEach((inside, p) => {
      if (inside) photo.data.set(warped.data.subarray(p * 4, p * 4 + 3), p * 4);
    });
    const blocked = new Uint8Array(PHOTO.width * PHOTO.height);
    const { students, glares } = occludersFor(shot);
    for (const outline of [...students.flatMap((student) => student.parts), ...glares.map((glare) => glare.outline)]) {
      fillPolygon(blocked, PHOTO.width, PHOTO.height, outline);
    }
    blocked.forEach((value, p) => {
      if (value) photo.data.fill(30, p * 4, p * 4 + 3);
    });
    const flat = straighten(photo, boardCorners(shot), size);
    return { data: flat.data, covered: flat.covered, mask: rasterizeMask(maskOps(shot), size.width, size.height) };
  });

  const { source, majority, comparison, shares, latestPixels } = assemble(layers, size);
  assert.equal(source[index(SPOTS.sign)], 2);
  assert.equal(source[index(SPOTS.crossing)], 1);
  assert.equal(source[index(SPOTS.firstOnly)], 0);
  assert.equal(source[index(SPOTS.hidden)], UNKNOWN);

  assert.equal(comparison.total, 1);
  const [finding] = comparison.findings;
  assert.equal(finding.kind, 'changed');
  assert.equal(finding.frame, 2);
  assert.deepEqual(finding.against, [0, 1]);
  assert.equal(finding.outvoted, true);
  near(((finding.box.x + finding.box.w / 2) * BOARD.width) / size.width, SPOTS.sign[0], 12);
  near(((finding.box.y + finding.box.h / 2) * BOARD.height) / size.height, SPOTS.sign[1], 12);

  const arm = index(SPOTS.signArm);
  assert.equal(source[arm], 2);
  assert.equal(majority[arm], 1);
  assert.ok(latestPixels[arm * 4] > 200, 'the arm of the plus is gone from the latest view');
  assert.ok(layers[1].data[arm * 4] < 90, 'the arm of the plus is present in photo 2');

  assert.ok(shares.unknown > 0.01 && shares.unknown < 0.06, `unknown share ${shares.unknown}`);
  assert.ok(shares.frames.every((share) => share > 0.004));
  near(shares.unknown + shares.frames.reduce((a, b) => a + b, 0), 1, 1e-9);
});

test('the stroke alphabet covers the lecture', () => {
  const lines = ['Why does ice melt?', '\u0394G = \u0394H', 'T\u0394S', 'ice', 'water', 'heat', 'solid', 'liquid',
    '\u0394H = 6.0 kJ/mol', '\u0394S = 22 J/mol K', 'T = \u0394H/\u0394S = 273 K', 'quiz Fri', '0'];
  for (const line of lines) assert.ok(textWidth(line, 50) > 0, line);
  for (const { strokes } of GLYPHS.values()) {
    for (const stroke of strokes) assert.ok(stroke.points.length >= 2 && stroke.points.flat().every(Number.isFinite));
  }
});
