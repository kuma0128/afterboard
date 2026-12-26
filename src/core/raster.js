// Pixel work on plain typed arrays. No DOM, so everything here runs in Node tests.
// An image is { data: Uint8ClampedArray (RGBA), width, height }.

// Reads one continuous position. Returns false when it lies outside the image.
export function sampleBilinear(image, x, y, rgb) {
  const { data, width, height } = image;
  if (!(x >= 0 && y >= 0 && x <= width && y <= height)) return false;
  let fx = x - 0.5;
  let fy = y - 0.5;
  if (fx < 0) fx = 0;
  else if (fx > width - 1) fx = width - 1;
  if (fy < 0) fy = 0;
  else if (fy > height - 1) fy = height - 1;
  const x0 = fx | 0;
  const y0 = fy | 0;
  const x1 = x0 < width - 1 ? x0 + 1 : x0;
  const y1 = y0 < height - 1 ? y0 + 1 : y0;
  const tx = fx - x0;
  const ty = fy - y0;
  const a = (y0 * width + x0) * 4;
  const b = (y0 * width + x1) * 4;
  const c = (y1 * width + x0) * 4;
  const d = (y1 * width + x1) * 4;
  const wa = (1 - tx) * (1 - ty);
  const wb = tx * (1 - ty);
  const wc = (1 - tx) * ty;
  const wd = tx * ty;
  rgb[0] = data[a] * wa + data[b] * wb + data[c] * wc + data[d] * wd;
  rgb[1] = data[a + 1] * wa + data[b + 1] * wb + data[c + 1] * wc + data[d + 1] * wd;
  rgb[2] = data[a + 2] * wa + data[b + 2] * wb + data[c + 2] * wc + data[d + 2] * wd;
  return true;
}

// Inverse warp. For each output pixel, look up where it came from in `image`.
// `covered` is 1 only where every sample landed inside the source.
// `taps` = 2 averages a 2 x 2 grid per pixel, for when the output is much smaller.
export function rectify(image, outToSource, width, height, taps = 1) {
  const data = new Uint8ClampedArray(width * height * 4);
  const covered = new Uint8Array(width * height);
  const rgb = new Float64Array(3);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = outToSource;
  const wanted = taps * taps;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let found = 0;
      for (let j = 0; j < taps; j++) {
        const py = y + (j + 0.5) / taps;
        for (let i = 0; i < taps; i++) {
          const px = x + (i + 0.5) / taps;
          const w = h6 * px + h7 * py + h8;
          if (w > -1e-12 && w < 1e-12) continue;
          const sx = (h0 * px + h1 * py + h2) / w;
          const sy = (h3 * px + h4 * py + h5) / w;
          if (sampleBilinear(image, sx, sy, rgb)) {
            r += rgb[0];
            g += rgb[1];
            b += rgb[2];
            found++;
          }
        }
      }
      if (found !== wanted) continue;
      const p = y * width + x;
      data[p * 4] = r / wanted;
      data[p * 4 + 1] = g / wanted;
      data[p * 4 + 2] = b / wanted;
      data[p * 4 + 3] = 255;
      covered[p] = 1;
    }
  }
  return { data, covered, width, height };
}

// Fills a simple polygon (even-odd) by testing pixel centres.
export function fillPolygon(mask, width, height, points, value = 1) {
  let top = Infinity;
  let bottom = -Infinity;
  for (const [, y] of points) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const y0 = Math.max(0, Math.floor(top));
  const y1 = Math.min(height, Math.ceil(bottom));
  for (let y = y0; y < y1; y++) {
    const cy = y + 0.5;
    const hits = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) {
        hits.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
      }
    }
    hits.sort((a, b) => a - b);
    for (let k = 0; k + 1 < hits.length; k += 2) {
      const from = Math.max(0, Math.ceil(hits[k] - 0.5));
      const to = Math.min(width - 1, Math.floor(hits[k + 1] - 0.5));
      if (to >= from) mask.fill(value, y * width + from, y * width + to + 1);
    }
  }
}

// Sets every pixel whose centre lies within `radius` of the segment.
// Returns the touched box { x0, y0, x1, y1 } with exclusive ends, or null.
export function paintCapsule(mask, width, height, ax, ay, bx, by, radius, value = 1) {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - radius));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by) - radius));
  const x1 = Math.min(width, Math.ceil(Math.max(ax, bx) + radius) + 1);
  const y1 = Math.min(height, Math.ceil(Math.max(ay, by) + radius) + 1);
  if (x0 >= x1 || y0 >= y1) return null;
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const reach = radius * radius;
  for (let y = y0; y < y1; y++) {
    const py = y + 0.5 - ay;
    for (let x = x0; x < x1; x++) {
      const px = x + 0.5 - ax;
      let t = length2 > 0 ? (px * dx + py * dy) / length2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const ex = px - t * dx;
      const ey = py - t * dy;
      if (ex * ex + ey * ey <= reach) mask[y * width + x] = value;
    }
  }
  return { x0, y0, x1, y1 };
}

// Square maximum filter. Works on any numeric typed array.
export function maxFilter(source, width, height, radius) {
  const across = new source.constructor(source.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const from = Math.max(0, x - radius);
      const to = Math.min(width - 1, x + radius);
      let best = source[row + from];
      for (let k = from + 1; k <= to; k++) if (source[row + k] > best) best = source[row + k];
      across[row + x] = best;
    }
  }
  const out = across.slice();
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const from = Math.max(0, y - radius);
    const to = Math.min(height - 1, y + radius);
    for (let k = from; k <= to; k++) {
      const other = k * width;
      for (let x = 0; x < width; x++) {
        if (across[other + x] > out[row + x]) out[row + x] = across[other + x];
      }
    }
  }
  return out;
}

// Box average. The window shrinks at the edges instead of reading past them.
export function boxBlur(source, width, height, radius) {
  const across = new Float32Array(source.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    let count = 0;
    for (let x = 0; x < Math.min(radius, width); x++) {
      sum += source[row + x];
      count++;
    }
    for (let x = 0; x < width; x++) {
      if (x + radius < width) {
        sum += source[row + x + radius];
        count++;
      }
      if (x - radius - 1 >= 0) {
        sum -= source[row + x - radius - 1];
        count--;
      }
      across[row + x] = sum / count;
    }
  }
  const out = new Float32Array(source.length);
  const sums = new Float64Array(width);
  let rows = 0;
  for (let y = 0; y < Math.min(radius, height); y++) {
    for (let x = 0; x < width; x++) sums[x] += across[y * width + x];
    rows++;
  }
  for (let y = 0; y < height; y++) {
    if (y + radius < height) {
      const row = (y + radius) * width;
      for (let x = 0; x < width; x++) sums[x] += across[row + x];
      rows++;
    }
    if (y - radius - 1 >= 0) {
      const row = (y - radius - 1) * width;
      for (let x = 0; x < width; x++) sums[x] -= across[row + x];
      rows--;
    }
    for (let x = 0; x < width; x++) out[y * width + x] = sums[x] / rows;
  }
  return out;
}

// Groups touching pixels that satisfy `same(a, b)`. Pixels where `include` is false stay 0.
// Eight-way connected. Parts are numbered from 1.
export function labelComponents(values, width, height, options = {}) {
  const include = options.include ?? ((value) => value !== 0);
  const same = options.same ?? (() => true);
  const labels = new Int32Array(values.length);
  const parts = [];
  const stack = [];
  for (let start = 0; start < values.length; start++) {
    if (labels[start] || !include(values[start])) continue;
    const id = parts.length + 1;
    const part = { id, value: values[start], area: 0, x0: width, y0: height, x1: 0, y1: 0 };
    labels[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop();
      const x = p % width;
      const y = (p - x) / width;
      part.area++;
      if (x < part.x0) part.x0 = x;
      if (y < part.y0) part.y0 = y;
      if (x + 1 > part.x1) part.x1 = x + 1;
      if (y + 1 > part.y1) part.y1 = y + 1;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const q = ny * width + nx;
          if (labels[q] || !include(values[q]) || !same(values[p], values[q])) continue;
          labels[q] = id;
          stack.push(q);
        }
      }
    }
    parts.push(part);
  }
  return { labels, parts };
}
