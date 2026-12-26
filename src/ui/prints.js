// Pictures derived from the assembly: crops, tints, seams and grease pencil marks.

import { smoothLine } from '../core/curves.js';
import { mulberry32 } from '../core/random.js';
import { hatchTone, seamPixels, UNKNOWN } from '../core/reconstruct.js';
import { ageColor, toRgb } from './palette.js';

// Yellow and black stripes over covered areas. The photo stays visible below.
export function coverTone(out, o, x, y) {
  const light = (x + y) % 26 < 13;
  out[o] = light ? 255 : 19;
  out[o + 1] = light ? 201 : 19;
  out[o + 2] = light ? 31 : 19;
  out[o + 3] = light ? 168 : 128;
}

export function coverPixels(mask, width, height) {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) coverTone(out, (y * width + x) * 4, x, y);
    }
  }
  return out;
}

// The board tinted by the photo each pixel came from. Marks stay readable.
export function sourceMapPixels({ source, latestPixels, size }, count) {
  const { width, height } = size;
  const tints = Array.from({ length: count }, (_, i) =>
    toRgb(ageColor(i, count)).map((channel) => 255 * 0.4 + channel * 0.6));
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const o = p * 4;
      out[o + 3] = 255;
      if (source[p] === UNKNOWN) {
        out[o] = out[o + 1] = out[o + 2] = hatchTone(x, y);
        continue;
      }
      const tone = Math.min(latestPixels[o], latestPixels[o + 1], latestPixels[o + 2]) / 225;
      const tint = tints[source[p]];
      out[o] = tint[0] * tone;
      out[o + 1] = tint[1] * tone;
      out[o + 2] = tint[2] * tone;
    }
  }
  return out;
}

// Coloured borders around every area that is not from the newest photo.
export function seamOverlay(source, width, height, count) {
  const edge = seamPixels(source, width, height, count - 1, 4);
  const colors = Array.from({ length: count }, (_, i) => toRgb(ageColor(i, count)));
  const out = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < edge.length; p++) {
    if (!edge[p]) continue;
    const [r, g, b] = source[p] === UNKNOWN ? [19, 19, 19] : colors[source[p]];
    out[p * 4] = r;
    out[p * 4 + 1] = g;
    out[p * 4 + 2] = b;
    out[p * 4 + 3] = 255;
  }
  return out;
}

// Copies a square of the board into a small canvas. `cover` adds the painted stripes.
export function drawCrop(canvas, picture, view, cover = null) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#131313';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const layer of [picture, cover]) {
    if (layer) ctx.drawImage(layer, view.x, view.y, view.size, view.size, 0, 0, canvas.width, canvas.height);
  }
}

// A loose hand-drawn loop, a little more than one turn.
export function ringPath(cx, cy, rx, ry, seed = 1) {
  const random = mulberry32(seed * 7919);
  const points = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    const a = -2.2 + t * Math.PI * 2 * 1.16;
    const size = 0.96 + 0.11 * t + (random() - 0.5) * 0.045;
    points.push([cx + Math.cos(a) * rx * size, cy + Math.sin(a) * ry * size]);
  }
  return smoothLine(points, { steps: 4 })
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('');
}

// Labels for the areas that are older or unknown. Shared by the page and the export.
export function patchLabels(assembly, count) {
  const { height } = assembly.size;
  return assembly.patches
    .filter((patch) => patch.source !== count - 1 && patch.share > 0.006)
    .slice(0, 6)
    .map((patch) => {
      const { box } = patch;
      const middle = box.x + box.w / 2;
      if (patch.source === UNKNOWN) {
        return { source: UNKNOWN, text: `Hidden in all ${count}`, short: '?', x: patch.x, y: patch.y, side: 'middle' };
      }
      const label = { source: patch.source, text: `Photo ${patch.source + 1}, older`, short: `${patch.source + 1}`, x: middle };
      // Sit above the area. When it runs along the bottom rim, sit inside that rim instead.
      return box.y + box.h > height * 0.97
        ? { ...label, y: height - 6, side: 'above' }
        : { ...label, y: Math.max(box.y - 6, height * 0.06), side: 'above' };
    });
}
