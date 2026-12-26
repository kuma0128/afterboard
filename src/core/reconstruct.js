// Builds the board by copying pixels. Nothing here blends, smooths or fills.
// Frames are ordered oldest first, so a higher index is always newer.

import { labelComponents } from './raster.js';

export const UNKNOWN = 255;
export const MAX_FRAMES = 4;

// A pixel counts as seen when it is inside the photo and not covered.
export function visibleMap(covered, mask) {
  const out = new Uint8Array(covered.length);
  for (let p = 0; p < out.length; p++) out[p] = covered[p] && !mask[p] ? 1 : 0;
  return out;
}

// For each pixel, the newest frame that sees it, or UNKNOWN.
export function freshestSource(visible) {
  const count = visible[0].length;
  const source = new Uint8Array(count).fill(UNKNOWN);
  for (let i = 0; i < visible.length; i++) {
    const seen = visible[i];
    for (let p = 0; p < count; p++) if (seen[p]) source[p] = i;
  }
  return source;
}

// The hatch that marks a pixel no photo shows.
export function hatchTone(x, y) {
  return (x + y) % 28 < 14 ? 24 : 238;
}

export function composite(frames, source, width, height) {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const o = p * 4;
      if (source[p] === UNKNOWN) {
        out[o] = out[o + 1] = out[o + 2] = hatchTone(x, y);
      } else {
        const from = frames[source[p]].data;
        out[o] = from[o];
        out[o + 1] = from[o + 1];
        out[o + 2] = from[o + 2];
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

// Share of the board taken from each frame, plus the unknown share. Sums to 1.
export function sourceShares(source, frameCount) {
  const counts = new Array(frameCount).fill(0);
  let unknown = 0;
  for (let p = 0; p < source.length; p++) {
    if (source[p] === UNKNOWN) unknown++;
    else counts[source[p]]++;
  }
  return {
    frames: counts.map((count) => count / source.length),
    unknown: unknown / source.length
  };
}

// Finds connected areas that share a source, largest first. Each patch carries its
// deepest point, a good place to look because it is far from any seam.
export function findPatches(source, width, height, cell = 8) {
  const w = Math.max(1, Math.floor(width / cell));
  const h = Math.max(1, Math.floor(height / cell));
  const half = cell >> 1;
  const grid = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) grid[y * w + x] = source[(y * cell + half) * width + x * cell + half];
  }

  const { labels, parts } = labelComponents(grid, w, h, {
    include: () => true,
    same: (a, b) => a === b
  });

  // Two-pass distance to the nearest cell of another patch, or to the board edge.
  const depth = new Float32Array(w * h);
  const look = (x, y, id) =>
    x < 0 || y < 0 || x >= w || y >= h || labels[y * w + x] !== id ? 0 : depth[y * w + x];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = labels[y * w + x];
      depth[y * w + x] = 1 + Math.min(look(x - 1, y, id), look(x, y - 1, id));
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const id = labels[y * w + x];
      depth[y * w + x] = Math.min(depth[y * w + x], 1 + look(x + 1, y, id), 1 + look(x, y + 1, id));
    }
  }

  const deepest = parts.map(() => ({ depth: 0, x: 0, y: 0 }));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const best = deepest[labels[y * w + x] - 1];
      if (depth[y * w + x] > best.depth) {
        best.depth = depth[y * w + x];
        best.x = x;
        best.y = y;
      }
    }
  }

  return parts
    .map((part, i) => ({
      source: part.value,
      share: part.area / (w * h),
      x: deepest[i].x * cell + half,
      y: deepest[i].y * cell + half,
      reach: deepest[i].depth * cell,
      box: { x: part.x0 * cell, y: part.y0 * cell, w: (part.x1 - part.x0) * cell, h: (part.y1 - part.y0) * cell }
    }))
    .sort((a, b) => b.share - a.share);
}

// Marks pixels near the border of any area that is not from the newest frame.
export function seamPixels(source, width, height, newest, thickness = 3) {
  const out = new Uint8Array(source.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const s = source[p];
      if (s === newest) continue;
      if (
        (x >= thickness && source[p - thickness] !== s) ||
        (x + thickness < width && source[p + thickness] !== s) ||
        (y >= thickness && source[p - thickness * width] !== s) ||
        (y + thickness < height && source[p + thickness * width] !== s)
      ) {
        out[p] = 1;
      }
    }
  }
  return out;
}
