// The board is a mosaic across time. A complete mosaic doesn't mean any
// single photo showed a line. Test the marked geometry, without OCR.
import { hatchTone, MAX_FRAMES } from './reconstruct.js';

function bounds({ x, y, w, h }, { width, height }) {
  if (![x, y, w, h, width, height].every(Number.isSafeInteger) ||
      x < 0 || y < 0 || w <= 0 || h <= 0 ||
      x + w > width || y + h > height) throw new RangeError('Select a box on the board.');
}

const indices = (mask, n) => Array.from({ length:n }, (_, i) => i).filter(i => mask & (1 << i));

// An AND of zero means no photo saw all the points. Keep the shortest
// list of real witnesses for every attainable intersection. At most
// 16 sets of photos can occur, whatever the resolution of the board.
function certificate(groups, all) {
  const best = Array(all + 1);
  best[all] = [];
  const candidates = groups.filter(g => g.count && g.mask !== all)
    .sort((a, b) => b.count - a.count || a.mask - b.mask);
  for (const group of candidates) {
    for (let mask = 1; mask <= all; mask++) {
      const previous = best[mask];
      if (!previous) continue;
      const next = mask & group.mask;
      if (!best[next] || previous.length + 1 < best[next].length) {
        best[next] = [...previous, group];
      }
    }
  }
  return best[0] ?? [];
}

export function inspectLine({ size, visible }, box) {
  bounds(box, size);
  const n = visible.length;
  if (n < 2 || n > MAX_FRAMES || visible.some(v => v.length !== size.width * size.height)) {
    throw new RangeError('Use two to four matching visibility maps.');
  }
  const all = (1 << n) - 1;
  const groups = Array.from({ length: all + 1 }, (_, mask) => ({
    mask, count:0, sumX:0, sumY:0, distance:Infinity
  }));
  const seen = Array(n).fill(0);
  const used = Array(n).fill(0);
  const map = new Uint8Array(box.w * box.h);
  let joint = all;
  for (let y = box.y, k = 0; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const p = y * size.width + x;
      let mask = 0, newest = -1;
      for (let i = 0; i < n; i++) if (visible[i][p]) {
        mask |= 1 << i;
        seen[i]++;
        newest = i;
      }
      if (newest >= 0) used[newest]++;
      joint &= mask;
      const group = groups[mask];
      map[k++] = mask;
      group.count++;
      group.sumX += x;
      group.sumY += y;
    }
  }

  // Pick an actual pixel nearest each group's centroid. A centroid by
  // itself could sit on the wrong side of a mask or in a hole.
  const target = joint ? [] : certificate(groups, all);
  if (target.length) {
    for (let k = 0; k < map.length; k++) {
      const g = groups[map[k]];
      const x = box.x + k % box.w, y = box.y + Math.floor(k / box.w);
      const d = (x - g.sumX / g.count) ** 2 + (y - g.sumY / g.count) ** 2;
      if (d < g.distance) Object.assign(g, {x, y, distance:d});
    }
  }
  const complete = indices(joint, n);
  // Exact minimum number of photos whose union covers the selection,
  // preferring more recent photos when tied. Null if coverage is impossible.
  const active = groups.filter(g => g.count);
  let cover = null;
  for (let set = all; set && !groups[0].count; set--) {
    const members = indices(set, n);
    if ((!cover || members.length < cover.length) && active.every(g => g.mask & set)) cover = members;
  }
  const state = groups[0].count ? 'missing' : !joint ? 'split' :
    (joint & (1 << (n - 1))) ? 'current' : 'earlier';
  return {
    state, box:{...box}, area:box.w * box.h, seen, used, complete, cover, missing:groups[0].count,
    pins:target.map(({x, y, mask}) => ({x, y, frames:indices(mask, n)})).sort((a,b) => a.x-b.x || a.y-b.y)
  };
}

// Produce a NEW opaque crop with no hidden RGB or alpha from excluded pixels.
// Redact before resizing, since a filtered draw could expose the next pixel.
export function cutEvidence(data, visible, size, box) {
  bounds(box, size);
  if (data.length !== size.width * size.height * 4 || visible.length !== size.width * size.height) {
    throw new RangeError('Crop dimensions differ.');
  }
  const pixels = new Uint8ClampedArray(box.w * box.h * 4);
  let o = 0;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const p = y * size.width + x;
      if (visible[p]) {
        pixels[o] = data[p * 4];
        pixels[o+1] = data[p * 4 + 1];
        pixels[o+2] = data[p * 4 + 2];
      } else {
        pixels[o] = pixels[o+1] = pixels[o+2] = hatchTone(x, y);
      }
      pixels[o+3] = 255;
      o += 4;
    }
  }
  return pixels;
}
// Pins are already sorted by x. Reserve one slot per pin even when
// several happen to lie on the same column or at the very bottom.
export function pinPositions(pins, width, radius) {
  const gap = 2.4 * radius;
  let last = -radius;
  return pins.map(({ x }, i) => {
    last = Math.min(width - 1.2*radius - gap*(pins.length-1-i),
      Math.max(x + .5, last + gap, 1.2*radius));
    return last;
  });
}
