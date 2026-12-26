import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '../src/core/history.js';
import { rasterizeMask } from '../src/core/mask.js';
import { clampPoint, fitContain, imageToView, nearestPoint, viewToImage } from '../src/core/viewfit.js';
import { near } from './helpers.js';

const count = (mask) => mask.reduce((total, value) => total + value, 0);

test('letterboxing centres the photo and maps both ways', () => {
  const fit = fitContain(1000, 500, 1600, 1200, 20);
  near(fit.scale, 460 / 1200, 1e-9);
  near(fit.x, (1000 - 1600 * fit.scale) / 2, 1e-9);
  near(fit.y, 20, 1e-9);
  for (const [x, y] of [[0, 0], [1600, 1200], [417.5, 963.25]]) {
    const [u, v] = viewToImage(fit, ...imageToView(fit, x, y));
    near(u, x, 1e-9);
    near(v, y, 1e-9);
  }
});

test('portrait photos get bars at the sides', () => {
  const fit = fitContain(800, 600, 900, 1200);
  near(fit.x, 175, 1e-9);
  near(fit.y, 0, 1e-9);
});

test('corners may sit slightly outside the photo, not far', () => {
  assert.deepEqual(clampPoint([-500, 50], 1000, 800, 0.15), [-150, 50]);
  assert.deepEqual(clampPoint([1100, 990], 1000, 800, 0.15), [1100, 800 * 1.15]);
  assert.deepEqual(clampPoint([1100, 990], 1000, 800), [1000, 800]);
});

test('nearestPoint respects the reach', () => {
  const points = [[0, 0], [30, 0], [100, 100]];
  assert.equal(nearestPoint(points, 20, 0, 32), 1);
  assert.equal(nearestPoint(points, 60, 60, 32), -1);
});

test('history undoes, redoes and drops the redo path after a new edit', () => {
  const history = new History('a');
  history.push('b');
  history.push('c');
  assert.equal(history.undo(), true);
  assert.equal(history.value, 'b');
  assert.equal(history.redo(), true);
  assert.equal(history.value, 'c');
  history.undo();
  history.push('d');
  assert.equal(history.canRedo, false);
  history.undo();
  history.undo();
  assert.equal(history.value, 'a');
  assert.equal(history.undo(), false);
});

test('history forgets the oldest step past its limit', () => {
  const history = new History(0, 2);
  [1, 2, 3].forEach((value) => history.push(value));
  history.undo();
  history.undo();
  assert.equal(history.undo(), false);
  assert.equal(history.value, 1);
});

test('masks replay strokes, erasing and clearing in order', () => {
  const dot = { kind: 'stroke', points: [[0.5, 0.5]], radius: 0.1, erase: false };
  const wipe = { ...dot, radius: 0.15, erase: true };
  assert.ok(count(rasterizeMask([dot], 100, 60)) > 280);
  assert.equal(count(rasterizeMask([dot, wipe], 100, 60)), 0);
  assert.ok(count(rasterizeMask([wipe, dot], 100, 60)) > 280);
  assert.equal(count(rasterizeMask([dot, { kind: 'clear' }], 100, 60)), 0);
});

test('growing a polygon only adds area', () => {
  const points = [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]];
  const plain = rasterizeMask([{ kind: 'polygon', points }], 100, 100);
  const grown = rasterizeMask([{ kind: 'polygon', points, grow: 0.05 }], 100, 100);
  assert.equal(count(plain), 1600);
  assert.ok(count(grown) > 2300 && count(grown) < 2600);
  plain.forEach((value, p) => assert.ok(grown[p] >= value));
});
