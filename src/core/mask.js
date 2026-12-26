// A cover mask is stored as a list of operations, not as pixels. That makes undo exact
// and lets a mask survive a change of board size.
//
// Positions are fractions of the board: u of its width, v of its height.
// `radius` and `grow` are fractions of the board width.
//
//   { kind: 'polygon', points: [[u, v], ...], grow }
//   { kind: 'stroke', points: [[u, v], ...], radius, erase }
//   { kind: 'clear' }

import { fillPolygon, paintCapsule } from './raster.js';

export function applyOp(mask, width, height, op) {
  if (op.kind === 'clear') {
    mask.fill(0);
    return;
  }
  const points = op.points.map(([u, v]) => [u * width, v * height]);
  if (!points.length) return;

  if (op.kind === 'polygon') {
    fillPolygon(mask, width, height, points, 1);
    const grow = (op.grow ?? 0) * width;
    if (grow > 0) {
      for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        paintCapsule(mask, width, height, ax, ay, bx, by, grow, 1);
      }
    }
    return;
  }

  if (op.kind === 'stroke') {
    const radius = op.radius * width;
    const value = op.erase ? 0 : 1;
    const [sx, sy] = points[0];
    paintCapsule(mask, width, height, sx, sy, sx, sy, radius, value);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      paintCapsule(mask, width, height, ax, ay, bx, by, radius, value);
    }
    return;
  }

  throw new Error(`Unknown mask operation: ${op.kind}`);
}

export function rasterizeMask(ops, width, height) {
  const mask = new Uint8Array(width * height);
  for (const op of ops) applyOp(mask, width, height, op);
  return mask;
}
