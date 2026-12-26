import assert from 'node:assert/strict';
import test from 'node:test';
import { compareFrames, majoritySource } from '../src/core/compare.js';
import { cropWindow, inspectSpot } from '../src/core/evidence.js';
import { assemble, boardSize } from '../src/core/pipeline.js';
import {
  composite, findPatches, freshestSource, hatchTone, sourceShares, UNKNOWN, visibleMap
} from '../src/core/reconstruct.js';
import { bar, blank, dim, near, ones } from './helpers.js';

const W = 720;
const H = 450;
const COUNT = W * H;

// Marks that never change, spread over the board.
function lesson(shift = 0) {
  const board = blank(W, H);
  bar(board, 60 + shift, 60 + shift, 180, 9);
  bar(board, 60 + shift, 330 + shift, 9, 80);
  bar(board, 420 + shift, 90 + shift, 160, 8);
  bar(board, 520 + shift, 300 + shift, 8, 100);
  return board;
}

const plus = (board) => bar(bar(board, 320, 219, 80, 12), 354, 185, 12, 80);
const minus = (board) => bar(board, 320, 219, 80, 12);

const layer = (board, mask = new Uint8Array(COUNT)) => ({ data: board.data, covered: ones(COUNT), mask });
const seen = (board) => ({ data: board.data, visible: ones(COUNT) });

function boxMask(x, y, w, h) {
  const mask = new Uint8Array(COUNT);
  for (let py = y; py < y + h; py++) mask.fill(1, py * W + x, py * W + x + w);
  return mask;
}

test('the newest visible frame wins and gaps stay unknown', () => {
  const visible = [
    Uint8Array.from([1, 1, 1, 0]),
    Uint8Array.from([1, 1, 0, 0]),
    Uint8Array.from([1, 0, 0, 0])
  ];
  assert.deepEqual([...freshestSource(visible)], [2, 1, 0, UNKNOWN]);
});

test('a pixel is visible only inside the photo and outside the cover', () => {
  assert.deepEqual([...visibleMap(Uint8Array.from([1, 1, 0, 0]), Uint8Array.from([0, 1, 0, 1]))], [1, 0, 0, 0]);
});

test('every known pixel is an exact copy and every unknown pixel is hatch', () => {
  const [w, h] = [6, 4];
  const a = blank(w, h, 100);
  const b = blank(w, h, 200);
  const source = Uint8Array.from({ length: 24 }, (_, p) => (p % 3 === 2 ? UNKNOWN : p % 3));
  const out = composite([a, b], source, w, h);
  source.forEach((from, p) => {
    const expected = from === UNKNOWN ? hatchTone(p % w, Math.floor(p / w)) : [100, 200][from];
    assert.equal(out[p * 4], expected);
    assert.equal(out[p * 4 + 3], 255);
  });
});

test('shares account for the whole board', () => {
  const shares = sourceShares(Uint8Array.from([0, 1, 1, UNKNOWN]), 2);
  assert.deepEqual(shares, { frames: [0.25, 0.5], unknown: 0.25 });
});

test('patches report their source, size and a point inside', () => {
  const source = new Uint8Array(80 * 80).fill(1);
  for (let y = 16; y < 56; y++) source.fill(0, y * 80 + 24, y * 80 + 64);
  const patches = findPatches(source, 80, 80);
  assert.deepEqual(patches.map((patch) => patch.source), [1, 0]);
  near(patches[1].share, 0.25, 1e-9);
  assert.deepEqual(patches[1].box, { x: 24, y: 16, w: 40, h: 40 });
  assert.equal(source[patches[1].y * 80 + patches[1].x], 0);
});

test('a brightness change and a small shift are not findings', () => {
  const result = compareFrames([seen(lesson()), seen(dim(lesson(3), 0.78))], W, H);
  assert.equal(result.total, 0);
  assert.equal(result.crowded, false);
});

test('one changed sign is found, with the frames that disagree', () => {
  const result = compareFrames([seen(plus(lesson())), seen(plus(lesson(2))), seen(minus(lesson(1)))], W, H);
  assert.equal(result.total, 1);
  const [finding] = result.findings;
  assert.equal(finding.kind, 'changed');
  assert.equal(finding.frame, 2);
  assert.deepEqual(finding.against, [0, 1]);
  near(finding.box.x + finding.box.w / 2, 360, 6);
  near(finding.box.y + finding.box.h / 2, 225, 6);
});

test('wiped and added marks are told apart', () => {
  const empty = seen(lesson());
  const noted = seen(plus(lesson()));
  assert.equal(compareFrames([noted, empty], W, H).findings[0].kind, 'erased');
  assert.equal(compareFrames([empty, noted], W, H).findings[0].kind, 'added');
});

test('covered areas are never compared', () => {
  const hidden = boxMask(300, 165, 120, 120).map((value) => 1 - value);
  const result = compareFrames([seen(plus(lesson())), { data: minus(lesson()).data, visible: hidden }], W, H);
  assert.equal(result.total, 0);
});

test('a vote restores the old sign, the latest view does not', () => {
  const frames = [plus(lesson()), plus(lesson()), minus(lesson())];
  const visible = frames.map(() => ones(COUNT));
  const latest = freshestSource(visible);
  const majority = majoritySource(visible, compareFrames(frames.map(seen), W, H), latest, W, H);
  const arm = 195 * W + 360;
  assert.equal(latest[arm], 2);
  assert.equal(majority[arm], 1);
  assert.equal(majority[60 * W + 100], 2, 'the vote changes nothing where photos agree');
});

test('a one-to-one tie goes to the newer photo', () => {
  const frames = [plus(lesson()), minus(lesson())];
  const visible = frames.map(() => ones(COUNT));
  const latest = freshestSource(visible);
  const majority = majoritySource(visible, compareFrames(frames.map(seen), W, H), latest, W, H);
  assert.deepEqual(majority, latest);
});

test('the loupe names the source and the state of every frame', () => {
  const cover = boxMask(560, 280, 160, 170);
  const all = boxMask(60, 320, 60, 100);
  const both = cover.map((value, p) => value | all[p]);
  const assembly = assemble(
    [layer(plus(lesson()), all), layer(plus(lesson()), all), layer(minus(lesson()), both)],
    { width: W, height: H }
  );
  const sign = inspectSpot(assembly, 360, 225, 130);
  assert.equal(sign.frame, 2);
  assert.deepEqual(sign.rows.map((row) => row.status), ['differs', 'differs', 'used']);

  const older = inspectSpot(assembly, 640, 360, 90);
  assert.equal(older.frame, 1);
  assert.deepEqual(older.rows.map((row) => row.status), ['same', 'used', 'blocked']);

  const gap = inspectSpot(assembly, 90, 370, 60);
  assert.equal(gap.frame, UNKNOWN);
  assert.ok(gap.rows.every((row) => row.status === 'blocked'));
  assert.ok(assembly.comparison.findings[0].outvoted);
});

test('crop windows stay on the board', () => {
  assert.deepEqual(cropWindow(5, 5, 100, 400, 300), { x: 0, y: 0, size: 100 });
  assert.deepEqual(cropWindow(395, 295, 100, 400, 300), { x: 300, y: 200, size: 100 });
  assert.deepEqual(cropWindow(200, 150, 900, 400, 300), { x: 50, y: 0, size: 300 });
});

test('assemble checks its input', () => {
  const size = { width: W, height: H };
  assert.throws(() => assemble([layer(lesson())], size), RangeError);
  assert.throws(() => assemble([layer(lesson()), layer(blank(10, 10))], size), RangeError);
});

test('board sizes keep the long side fixed', () => {
  assert.deepEqual(boardSize(1.6), { width: 1440, height: 900 });
  assert.deepEqual(boardSize(0.75), { width: 1080, height: 1440 });
});
