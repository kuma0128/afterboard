// Small synthetic pictures for the tests.

export function blank(width, height, level = 235) {
  const data = new Uint8ClampedArray(width * height * 4).fill(level);
  for (let p = 0; p < width * height; p++) data[p * 4 + 3] = 255;
  return { data, width, height };
}

export function bar(image, x, y, w, h, level = 25) {
  for (let py = Math.max(0, y); py < Math.min(image.height, y + h); py++) {
    for (let px = Math.max(0, x); px < Math.min(image.width, x + w); px++) {
      const o = (py * image.width + px) * 4;
      image.data[o] = image.data[o + 1] = image.data[o + 2] = level;
    }
  }
  return image;
}

export function dim(image, factor) {
  const data = image.data.slice();
  for (let o = 0; o < data.length; o++) if (o % 4 !== 3) data[o] = image.data[o] * factor;
  return { ...image, data };
}

export const ones = (count) => new Uint8Array(count).fill(1);

export function near(actual, expected, tolerance, message = '') {
  if (!(Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`${message} expected ${expected} within ${tolerance}, got ${actual}`);
  }
}
