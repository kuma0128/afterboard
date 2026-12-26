// Turns a chosen file into a clean canvas. The canvas holds pixels only, so camera
// details, location and file names go no further than this module.

import { judgeImage, LIMITS, MIME, workingSize } from '../core/imageheader.js';
import { makeCanvas } from './dom.js';

export class PhotoError extends Error {}

async function decode(blob) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      // Fall through to the image element, which some browsers handle better.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadPhoto(file) {
  if (file.size > LIMITS.bytes) throw new PhotoError('This file is over 30 MB. Use a smaller copy.');

  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new PhotoError('This file could not be read. Choose it again.');
  }
  const verdict = judgeImage(bytes);
  if (!verdict.ok) throw new PhotoError(verdict.reason);

  // Label the data with the type found in its bytes, not the one the file claims.
  let picture;
  try {
    picture = await decode(new Blob([bytes], { type: MIME[verdict.header.type] }));
  } catch {
    throw new PhotoError('This photo is damaged or uses an unsupported format.');
  }

  try {
    const width = picture.naturalWidth || picture.width;
    const height = picture.naturalHeight || picture.height;
    if (!width || !height || width * height > LIMITS.pixels) {
      throw new PhotoError('This photo has an unusable size.');
    }
    const size = workingSize(width, height);
    const canvas = makeCanvas(size.width, size.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new PhotoError('This browser ran out of memory for photos.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, 0, 0, size.width, size.height);
    return canvas;
  } finally {
    picture.close?.();
  }
}
