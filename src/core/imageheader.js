// Reads type and size from the first bytes of a file, before any decoder sees it.
// File names and browser-reported types are ignored.

export const LIMITS = Object.freeze({
  bytes: 30 * 1024 * 1024,
  pixels: 64_000_000,
  longSide: 16_384,
  shortSide: 240,
  workingSide: 2400
});

export const MIME = Object.freeze({ jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' });

const be16 = (b, i) => (b[i] << 8) | b[i + 1];
const be32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b, i, text) => [...text].every((char, k) => b[i + k] === char.charCodeAt(0));

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function readPng(b) {
  if (b.length < 24 || !PNG_SIGNATURE.every((value, i) => b[i] === value)) return null;
  if (!ascii(b, 12, 'IHDR')) return null;
  return { type: 'png', width: be32(b, 16), height: be32(b, 20) };
}

function readJpeg(b) {
  if (b.length < 12 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = be16(b, i + 2);
    if (length < 2) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { type: 'jpeg', width: be16(b, i + 7), height: be16(b, i + 5) };
    i += 2 + length;
  }
  return null;
}

function readWebp(b) {
  if (b.length < 30 || !ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP')) return null;
  if (ascii(b, 12, 'VP8 ')) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { type: 'webp', width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  }
  if (ascii(b, 12, 'VP8L')) {
    if (b[20] !== 0x2f) return null;
    return {
      type: 'webp',
      width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
      height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))
    };
  }
  if (ascii(b, 12, 'VP8X')) {
    return { type: 'webp', width: 1 + le24(b, 24), height: 1 + le24(b, 27) };
  }
  return null;
}

export function readImageHeader(bytes) {
  return readPng(bytes) ?? readJpeg(bytes) ?? readWebp(bytes);
}

// Decides whether a file may be decoded. `reason` is shown to the user.
export function judgeImage(bytes) {
  const refuse = (reason) => ({ ok: false, reason });
  if (!bytes.length) return refuse('This file is empty.');
  if (bytes.length > LIMITS.bytes) return refuse('This file is over 30 MB. Use a smaller copy.');
  const header = readImageHeader(bytes);
  if (!header) return refuse('Use a JPEG, PNG or WebP photo.');
  const { width, height } = header;
  if (!width || !height) return refuse('This photo has no readable size.');
  if (Math.max(width, height) > LIMITS.longSide || width * height > LIMITS.pixels) {
    return refuse('This photo is over 64 megapixels. Use a smaller copy.');
  }
  if (Math.min(width, height) < LIMITS.shortSide) {
    return refuse('This photo is too small. The short side needs 240 pixels.');
  }
  return { ok: true, header };
}

// Photos are kept no larger than this while working. Small photos are never enlarged.
export function workingSize(width, height, longest = LIMITS.workingSide) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}
