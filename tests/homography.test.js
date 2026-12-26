import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyHomography, checkQuad, estimateAspect, GeometryError, invert3, orderCorners, quadArea,
  rectangleQuad, solveHomography
} from '../src/core/homography.js';
import { boardCorners, PHOTO, SHOTS } from '../src/example/geometry.js';
import { near } from './helpers.js';

const QUAD = [[210, 160], [1290, 240], [1250, 830], [260, 960]];

test('solveHomography maps every corner to its target', () => {
  const from = rectangleQuad(1440, 900);
  const m = solveHomography(from, QUAD);
  from.forEach(([x, y], i) => {
    const [u, v] = applyHomography(m, x, y);
    near(u, QUAD[i][0], 1e-6);
    near(v, QUAD[i][1], 1e-6);
  });
});

test('the inverse returns to the starting point', () => {
  const m = solveHomography(rectangleQuad(1440, 900), QUAD);
  const back = invert3(m);
  for (const [x, y] of [[3, 7], [720, 450], [1400, 880]]) {
    const [u, v] = applyHomography(back, ...applyHomography(m, x, y));
    near(u, x, 1e-6);
    near(v, y, 1e-6);
  }
});

test('straight lines stay straight under perspective', () => {
  const m = solveHomography(rectangleQuad(100, 100), QUAD);
  const [a, b, c] = [[10, 20], [50, 50], [90, 80]].map(([x, y]) => applyHomography(m, x, y));
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  near(area, 0, 1e-5);
});

test('collapsed corners are refused', () => {
  const same = [[5, 5], [5, 5], [5, 5], [5, 5]];
  assert.throws(() => solveHomography(rectangleQuad(10, 10), same), GeometryError);
  const line = [[0, 0], [10, 10], [20, 20], [30, 30]];
  assert.throws(() => solveHomography(line, rectangleQuad(10, 10)), GeometryError);
});

test('orderCorners accepts taps in any order', () => {
  for (const order of [[2, 0, 3, 1], [3, 2, 1, 0], [1, 3, 0, 2]]) {
    assert.deepEqual(orderCorners(order.map((i) => QUAD[i])), QUAD);
  }
});

test('checkQuad explains what is wrong', () => {
  assert.equal(checkQuad(QUAD, 1600, 1200).ok, true);
  assert.equal(checkQuad(QUAD.slice(0, 3), 1600, 1200).code, 'count');
  assert.equal(checkQuad([QUAD[0], QUAD[2], QUAD[1], QUAD[3]], 1600, 1200).code, 'crossed');
  assert.equal(checkQuad([...QUAD].reverse(), 1600, 1200).code, 'mirrored');
  assert.equal(checkQuad([[0, 0], [60, 0], [60, 60], [0, 60]], 1600, 1200).code, 'small');
  assert.equal(checkQuad([[NaN, 0], [60, 0], [60, 60], [0, 60]], 1600, 1200).code, 'finite');
});

test('quadArea uses the shoelace formula', () => {
  assert.equal(quadArea(rectangleQuad(30, 20)), 600);
});

test('the board shape is recovered from a real camera view', () => {
  for (const shot of SHOTS) {
    const { aspect } = estimateAspect(boardCorners(shot), PHOTO.width, PHOTO.height);
    near(aspect, 1.6, 0.02, `seed ${shot.seed}`);
  }
});

test('a head-on view gives the plain side ratio', () => {
  const { aspect } = estimateAspect([[300, 300], [1300, 300], [1300, 800], [300, 800]], 1600, 1200);
  near(aspect, 2, 1e-6);
});
