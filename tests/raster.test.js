import assert from 'node:assert/strict';
import test from 'node:test';
import { invert3, rectangleQuad, solveHomography } from '../src/core/homography.js';
import {
  boxBlur, fillPolygon, labelComponents, maxFilter, paintCapsule, rectify, sampleBilinear
} from '../src/core/raster.js';
import { blank, near } from './helpers.js';

const sum = (values) => values.reduce((total, value) => total + value, 0);

test('sampleBilinear reads pixel centres and midpoints', () => {
  const image = blank(2, 1, 0);
  image.data.set([10, 20, 30, 255, 110, 120, 130, 255]);
  const rgb = new Float64Array(3);
  assert.equal(sampleBilinear(image, 0.5, 0.5, rgb), true);
  assert.deepEqual([...rgb], [10, 20, 30]);
  assert.equal(sampleBilinear(image, 1, 0.5, rgb), true);
  assert.deepEqual([...rgb], [60, 70, 80]);
  assert.equal(sampleBilinear(image, 2.01, 0.5, rgb), false);
  assert.equal(sampleBilinear(image, NaN, 0.5, rgb), false);
});

test('an identity warp copies the picture', () => {
  const image = blank(8, 6, 0);
  for (let p = 0; p < 48; p++) image.data[p * 4] = p * 5;
  const out = rectify(image, [1, 0, 0, 0, 1, 0, 0, 0, 1], 8, 6);
  assert.deepEqual([...out.data], [...image.data]);
  assert.equal(sum([...out.covered]), 48);
});

test('pixels outside the photo stay uncovered and transparent', () => {
  const image = blank(10, 10);
  const out = rectify(image, [1, 0, 5, 0, 1, 0, 0, 0, 1], 10, 10);
  assert.equal(out.covered[4], 1);
  assert.equal(out.covered[5], 0);
  assert.equal(out.data[5 * 4 + 3], 0);
});

test('projecting to perspective and back keeps the picture', () => {
  const board = blank(320, 200, 0);
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 320; x++) {
      const o = (y * 320 + x) * 4;
      board.data[o] = 128 + 90 * Math.sin(x / 24);
      board.data[o + 1] = 128 + 90 * Math.cos(y / 19);
      board.data[o + 2] = 128 + 60 * Math.sin((x + y) / 31);
    }
  }
  const quad = [[60, 40], [540, 80], [525, 370], [75, 430]];
  const m = solveHomography(rectangleQuad(320, 200), quad);
  const photo = rectify(board, invert3(m), 600, 480);
  const back = rectify(photo, m, 320, 200);
  let error = 0;
  let count = 0;
  for (let y = 5; y < 195; y++) {
    for (let x = 5; x < 315; x++) {
      const o = (y * 320 + x) * 4;
      for (let c = 0; c < 3; c++) error += Math.abs(back.data[o + c] - board.data[o + c]);
      count += 3;
    }
  }
  assert.ok(error / count < 1.5, `mean error ${error / count}`);
});

test('fillPolygon fills pixel centres and clips to the picture', () => {
  const mask = new Uint8Array(100);
  fillPolygon(mask, 10, 10, [[2, 2], [6, 2], [6, 5], [2, 5]]);
  assert.equal(sum([...mask]), 12);
  mask.fill(0);
  fillPolygon(mask, 10, 10, [[-50, -50], [50, -50], [50, 50], [-50, 50]]);
  assert.equal(sum([...mask]), 100);
});

test('paintCapsule covers a disc, reports its box and erases', () => {
  const mask = new Uint8Array(400);
  const box = paintCapsule(mask, 20, 20, 10, 10, 10, 10, 4);
  near(sum([...mask]), Math.PI * 16, 6);
  for (let p = 0; p < 400; p++) {
    const x = p % 20;
    const y = Math.floor(p / 20);
    if (mask[p]) assert.ok(x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1);
  }
  paintCapsule(mask, 20, 20, 10, 10, 10, 10, 5, 0);
  assert.equal(sum([...mask]), 0);
  assert.equal(paintCapsule(mask, 20, 20, 90, 90, 95, 95, 3), null);
});

test('maxFilter grows a point into a square', () => {
  const values = new Float32Array(49);
  values[24] = 0.5;
  const out = maxFilter(values, 7, 7, 1);
  assert.equal([...out].filter((value) => value === 0.5).length, 9);
});

test('boxBlur keeps flat areas flat, edges included', () => {
  const out = boxBlur(new Float32Array(60).fill(7), 10, 6, 2);
  for (const value of out) near(value, 7, 1e-5);
});

test('labelComponents separates and measures groups', () => {
  const values = Uint8Array.from([
    1, 1, 0, 0, 0,
    0, 1, 0, 0, 1,
    0, 0, 0, 1, 0
  ]);
  const { labels, parts } = labelComponents(values, 5, 3);
  assert.equal(parts.length, 2);
  assert.deepEqual(parts.map((part) => part.area), [3, 2]);
  assert.deepEqual([parts[1].x0, parts[1].y0, parts[1].x1, parts[1].y1], [3, 1, 5, 3]);
  assert.equal(labels[2], 0);
});
