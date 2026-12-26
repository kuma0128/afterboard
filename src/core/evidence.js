// Answers "what does each photo show here?" for one spot on the board.

import { countDisagreement } from './compare.js';
import { UNKNOWN } from './reconstruct.js';

// A square window kept inside the board.
export function cropWindow(x, y, size, width, height) {
  const side = Math.min(size, width, height);
  return {
    x: Math.min(width - side, Math.max(0, x - side / 2)),
    y: Math.min(height - side, Math.max(0, y - side / 2)),
    size: side
  };
}

// Status per frame:
//   used     the freshest clear view, shown on the board
//   differs  an older clear view with other marks
//   same     an older clear view with the same marks
//   blocked  covered, or outside the photo
export function inspectSpot(assembly, x, y, size) {
  const { width, height } = assembly.size;
  const { source, visible, comparison } = assembly;
  const radius = Math.max(4, size * 0.16);
  const seen = new Array(visible.length).fill(0);
  const votes = new Map();
  let total = 0;
  for (let py = Math.max(0, Math.floor(y - radius)); py < Math.min(height, y + radius); py++) {
    for (let px = Math.max(0, Math.floor(x - radius)); px < Math.min(width, x + radius); px++) {
      if (Math.hypot(px + 0.5 - x, py + 0.5 - y) > radius) continue;
      const p = py * width + px;
      total++;
      votes.set(source[p], (votes.get(source[p]) ?? 0) + 1);
      for (let i = 0; i < visible.length; i++) seen[i] += visible[i][p];
    }
  }

  let frame = UNKNOWN;
  let most = 0;
  for (const [value, count] of votes) {
    if (count > most) {
      frame = value;
      most = count;
    }
  }

  const view = cropWindow(x, y, size, width, height);
  const box = { x: view.x, y: view.y, w: view.size, h: view.size };
  const rows = visible.map((_, index) => {
    if (index === frame) return { index, status: 'used' };
    if (frame === UNKNOWN || index > frame || !total || seen[index] / total < 0.5) {
      return { index, status: 'blocked' };
    }
    const count = countDisagreement(comparison, index, frame, box);
    return { index, status: count >= comparison.grid.minPixels ? 'differs' : 'same' };
  });
  return { frame, rows, view };
}
