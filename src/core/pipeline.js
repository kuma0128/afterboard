// The one path from marked photos to a finished board. The built-in example and the
// user's own photos both go through these functions.

import { compareFrames, majoritySource } from './compare.js';
import {
  checkQuad, estimateAspect, GeometryError, quadArea, rectangleQuad, solveHomography
} from './homography.js';
import { rectify } from './raster.js';
import {
  composite, findPatches, freshestSource, MAX_FRAMES, sourceShares, visibleMap
} from './reconstruct.js';

export const BOARD_LONG_SIDE = 1440;

export function boardSize(aspect) {
  const safe = Math.min(4, Math.max(0.4, aspect));
  const width = safe >= 1 ? BOARD_LONG_SIDE : BOARD_LONG_SIDE * safe;
  const height = safe >= 1 ? BOARD_LONG_SIDE / safe : BOARD_LONG_SIDE;
  return { width: Math.round(width / 2) * 2, height: Math.round(height / 2) * 2 };
}

// Middle estimate across photos. frames: [{ corners, width, height }].
export function chooseAspect(frames) {
  const values = frames
    .map((frame) => estimateAspect(frame.corners, frame.width, frame.height).aspect)
    .sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 ? values[mid] : Math.sqrt(values[mid - 1] * values[mid]);
}

// Flattens one photo onto the board. Throws GeometryError when the corners are unusable.
export function straighten(image, corners, size) {
  const check = checkQuad(corners, image.width, image.height);
  if (!check.ok) throw new GeometryError(check.code, check.message);
  const boardToPhoto = solveHomography(rectangleQuad(size.width, size.height), corners);
  const shrinkage = Math.sqrt(quadArea(corners) / (size.width * size.height));
  const flat = rectify(image, boardToPhoto, size.width, size.height, shrinkage > 1.35 ? 2 : 1);
  return { ...flat, boardToPhoto };
}

// layers: [{ data, covered, mask }], oldest first.
export function assemble(layers, size) {
  const { width, height } = size;
  const count = width * height;
  if (layers.length < 2 || layers.length > MAX_FRAMES) {
    throw new RangeError('Use two to four photos.');
  }
  for (const { data, covered, mask } of layers) {
    if (data.length !== count * 4 || covered.length !== count || mask.length !== count) {
      throw new RangeError('Every layer must match the board size.');
    }
  }

  const visible = layers.map((layer) => visibleMap(layer.covered, layer.mask));
  const source = freshestSource(visible);
  const comparison = compareFrames(
    layers.map((layer, i) => ({ data: layer.data, visible: visible[i] })), width, height
  );
  const majority = majoritySource(visible, comparison, source, width, height);

  for (const finding of comparison.findings) {
    const { x, y, w, h } = finding.box;
    let moved = 0;
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) {
        if (majority[py * width + px] !== source[py * width + px]) moved++;
      }
    }
    finding.outvoted = moved > w * h * 0.25;
  }

  return {
    size,
    visible,
    source,
    majority,
    comparison,
    shares: sourceShares(source, layers.length),
    votedShares: sourceShares(majority, layers.length),
    patches: findPatches(source, width, height),
    latestPixels: composite(layers, source, width, height),
    majorityPixels: composite(layers, majority, width, height)
  };
}
