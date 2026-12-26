// Finds places where photos that can both see the board show different marks.
//
// Three guards keep small problems out of the results:
//   1. Marks are measured against the nearby board tone, so exposure does not matter.
//   2. A mark only counts as missing when nothing similar sits within a few pixels,
//      so slight misalignment does not matter.
//   3. Specks below a minimum size are dropped.

import { boxBlur, labelComponents, maxFilter } from './raster.js';
import { UNKNOWN } from './reconstruct.js';

export const COMPARE = Object.freeze({
  step: 2, //          analysis runs at 1 / step of the board size
  shift: 4, //         allowed misalignment, in analysis pixels
  inkFloor: 0.25, //   usual ink threshold, 0 to 1
  faintFloor: 0.098, // lighter strokes need a stronger relative difference
  driftShare: 0.11, // warn if substantial dark ink is unmatched in both directions
  keep: 0.45, //       a mark is missing when the other photo has less than this share of it
  join: 6, //          margin that ties pieces of one mark together, in analysis pixels
  merge: 6, //         further margin that ties nearby differences into one finding
  minPixels: 28, //    smallest difference, at an analysis width of 720
  border: 0.014, //    board rim ignored, as a share of the width
  limit: 6 //          most findings returned
});

const GONE = 1; //  in the older photo only
const NEW = 2; //   in the newer photo only

export const pairKey = (older, newer) => older * 8 + newer;

// Darkest channel averaged per block. Any marker colour lowers at least one channel.
function shrink(frame, width, height, step) {
  const w = Math.floor(width / step);
  const h = Math.floor(height / step);
  const tone = new Float32Array(w * h);
  const visible = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let seen = 1;
      for (let dy = 0; dy < step; dy++) {
        for (let dx = 0; dx < step; dx++) {
          const p = (y * step + dy) * width + x * step + dx;
          const o = p * 4;
          sum += Math.min(frame.data[o], frame.data[o + 1], frame.data[o + 2]);
          if (!frame.visible[p]) seen = 0;
        }
      }
      tone[y * w + x] = sum / (step * step);
      visible[y * w + x] = seen;
    }
  }
  return { tone, visible, w, h };
}

// Turns brightness into ink strength: 0 for clean board, near 1 for solid marker.
export function inkStrength(tone, w, h, cell = 12) {
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  let grid = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / cell) * gw;
    for (let x = 0; x < w; x++) {
      const g = row + Math.floor(x / cell);
      if (tone[y * w + x] > grid[g]) grid[g] = tone[y * w + x];
    }
  }
  grid = boxBlur(maxFilter(grid, gw, gh, 1), gw, gh, 1);

  const ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / cell - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = gx - x0;
      const board =
        (grid[y0 * gw + x0] * (1 - tx) + grid[y0 * gw + x1] * tx) * (1 - ty) +
        (grid[y1 * gw + x0] * (1 - tx) + grid[y1 * gw + x1] * tx) * ty;
      const strength = (board - tone[y * w + x]) / Math.max(board, 24);
      ink[y * w + x] = strength > 0 ? Math.min(1, strength) : 0;
    }
  }
  return ink;
}

function observe(frame, width, height, o) {
  const { tone, visible, w, h } = shrink(frame, width, height, o.step);
  const ink = inkStrength(boxBlur(boxBlur(tone, w, h, 1), w, h, 1), w, h);
  const spread = maxFilter(ink, w, h, o.shift);
  const hidden = visible.map((value) => (value ? 0 : 1));
  const nearHidden = maxFilter(hidden, w, h, o.shift + 2);
  const rim = Math.max(2, Math.round(o.border * w));
  const clear = new Uint8Array(w * h);
  for (let y = rim; y < h - rim; y++) {
    for (let x = rim; x < w - rim; x++) clear[y * w + x] = nearHidden[y * w + x] ? 0 : 1;
  }
  return { ink, spread, visible, clear, w, h };
}

// raw:  GONE / NEW bits where the two photos disagree.
// zone: the same places with a small margin, used to treat one mark as one unit.
function comparePair(older, newer, o, minPixels) {
  const { w, h } = older;
  const raw = new Uint8Array(w * h);
  let oldInk = 0, newInk = 0, erased = 0, added = 0;
  for (let p = 0; p < raw.length; p++) {
    if (!older.clear[p] || !newer.clear[p]) continue;
    const a = older.ink[p];
    const b = newer.ink[p];
    if (a > o.inkFloor) {
      oldInk++;
      if (newer.spread[p] < a * o.keep) { raw[p] |= GONE; erased++; }
    } else if (a > o.faintFloor && newer.spread[p] < a * 0.33) raw[p] |= GONE;
    if (b > o.inkFloor) {
      newInk++;
      if (older.spread[p] < b * o.keep) { raw[p] |= NEW; added++; }
    } else if (b > o.faintFloor && older.spread[p] < b * 0.33) raw[p] |= NEW;
  }
  const { labels, parts } = labelComponents(maxFilter(raw, w, h, o.join), w, h);
  const sizes = new Uint32Array(parts.length + 1);
  for (let p = 0; p < raw.length; p++) if (raw[p]) sizes[labels[p]]++;
  const zone = new Uint8Array(w * h);
  for (let p = 0; p < raw.length; p++) {
    if (labels[p] && sizes[labels[p]] >= minPixels) zone[p] = 1;
    else raw[p] = 0;
  }
  // A shifted board leaves both disappearing and newly appearing dark
  // edges. A real rewrite can too. Ask for a corner check in either case.
  const drift = Math.min(added,erased) >= minPixels &&
    Math.min(added/newInk,erased/oldInk) >= o.driftShare;
  return { raw, zone, drift };
}

function inkInBox(look, box, w) {
  let sum = 0;
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const p = y * w + x;
      if (look.visible[p] && look.ink[p] > 0.2) sum += look.ink[p];
    }
  }
  return sum;
}

const RANK = { changed: 0, erased: 1, added: 2 };

// frames: [{ data, visible }], oldest first, all width x height.
export function compareFrames(frames, width, height, options = {}) {
  const o = { ...COMPARE, ...options };
  const looks = frames.map((frame) => observe(frame, width, height, o));
  const { w, h } = looks[0];
  const n = w * h;
  const minPixels = Math.max(10, Math.round(o.minPixels * (w / 720) ** 2));

  const pairs = new Map();
  for (let j = 1; j < looks.length; j++) {
    for (let i = 0; i < j; i++) pairs.set(pairKey(i, j), comparePair(looks[i], looks[j], o, minPixels));
  }

  // At each place, compare every older photo with the freshest one that sees it.
  const freshest = new Uint8Array(n).fill(UNKNOWN);
  const compared = new Uint8Array(n);
  looks.forEach((look, i) => {
    for (let p = 0; p < n; p++) {
      if (!look.visible[p]) continue;
      if (freshest[p] !== UNKNOWN) compared[p] = 1;
      freshest[p] = i;
    }
  });
  const any = new Uint8Array(n);
  const union = new Uint8Array(n);
  for (const [key, pair] of pairs) {
    const newer = key % 8;
    for (let p = 0; p < n; p++) {
      if (!pair.zone[p]) continue;
      any[p] = 1;
      if (freshest[p] === newer) union[p] = 1;
    }
  }

  const { labels, parts } = labelComponents(maxFilter(union, w, h, o.merge), w, h);
  const all = [];
  for (const part of parts) {
    const votes = new Uint32Array(looks.length);
    const against = new Uint32Array(looks.length);
    const box = { x0: w, y0: h, x1: 0, y1: 0 };
    let gone = 0;
    let fresh = 0;
    for (let y = part.y0; y < part.y1; y++) {
      for (let x = part.x0; x < part.x1; x++) {
        const p = y * w + x;
        const f = freshest[p];
        if (labels[p] !== part.id || f === UNKNOWN) continue;
        let touched = false;
        for (let i = 0; i < f; i++) {
          const bits = pairs.get(pairKey(i, f)).raw[p];
          if (!bits) continue;
          touched = true;
          against[i]++;
          if (bits & GONE) gone++;
          if (bits & NEW) fresh++;
        }
        if (!touched) continue;
        votes[f]++;
        box.x0 = Math.min(box.x0, x);
        box.y0 = Math.min(box.y0, y);
        box.x1 = Math.max(box.x1, x + 1);
        box.y1 = Math.max(box.y1, y + 1);
      }
    }
    if (!gone && !fresh) continue;

    const frame = votes.indexOf(Math.max(...votes));
    const most = Math.max(...against);
    const older = [...against.keys()].filter((i) => i < frame && against[i] >= most * 0.25);
    if (!older.length) continue;

    // Marks left near the spot tell an edit from a full wipe or a new note.
    const pad = Math.min(16, Math.max(6, Math.round(Math.max(box.x1 - box.x0, box.y1 - box.y0) * 0.35)));
    const around = {
      x0: Math.max(0, box.x0 - pad),
      y0: Math.max(0, box.y0 - pad),
      x1: Math.min(w, box.x1 + pad),
      y1: Math.min(h, box.y1 + pad)
    };
    const before = inkInBox(looks[older.at(-1)], around, w);
    const after = inkInBox(looks[frame], around, w);
    let kind = 'changed';
    if (fresh < gone * 0.2 && after < before * 0.3) kind = 'erased';
    if (gone < fresh * 0.2 && before < after * 0.3) kind = 'added';

    all.push({
      kind,
      frame,
      against: older,
      weight: gone + fresh,
      box: {
        x: box.x0 * o.step,
        y: box.y0 * o.step,
        w: (box.x1 - box.x0) * o.step,
        h: (box.y1 - box.y0) * o.step
      }
    });
  }
  // An edited mark is easier to miss than a wiped or added one, so it goes first.
  all.sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.weight - a.weight);

  let flagged = 0;
  let shared = 0;
  for (let p = 0; p < n; p++) {
    flagged += union[p];
    shared += compared[p];
  }

  return {
    findings: all.slice(0, o.limit),
    total: all.length,
    // Many differences at once usually mean a corner is off.
    drift: [...pairs.values()].some(pair => pair.drift),
    crowded: all.length > 12 || (shared > 0 && flagged / shared > 0.12),
    grid: { step: o.step, w, h, minPixels },
    pairs,
    any
  };
}

// Counts disagreeing analysis pixels between two frames inside a board-pixel box.
export function countDisagreement(comparison, older, newer, box) {
  const { step, w, h } = comparison.grid;
  const { raw } = comparison.pairs.get(pairKey(older, newer));
  const x0 = Math.max(0, Math.floor(box.x / step));
  const y0 = Math.max(0, Math.floor(box.y / step));
  const x1 = Math.min(w, Math.ceil((box.x + box.w) / step));
  const y1 = Math.min(h, Math.ceil((box.y + box.h) / step));
  let count = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (raw[y * w + x]) count++;
  return count;
}

// What a plain vote would pick: the mark most visible photos agree on.
// Within the winning group, and on a tie, the newest photo is used.
export function majoritySource(visible, comparison, latest, width, height) {
  const { step, w, h } = comparison.grid;
  const source = latest.slice();
  const count = visible.length;
  for (let y = 0; y < height; y++) {
    const ay = Math.min(h - 1, Math.floor(y / step));
    for (let x = 0; x < width; x++) {
      const q = ay * w + Math.min(w - 1, Math.floor(x / step));
      if (!comparison.any[q]) continue;
      const p = y * width + x;
      let best = 0;
      for (let i = count - 1; i >= 0; i--) {
        if (!visible[i][p]) continue;
        let votes = 1;
        for (let j = 0; j < count; j++) {
          if (j === i || !visible[j][p]) continue;
          const pair = comparison.pairs.get(pairKey(Math.min(i, j), Math.max(i, j)));
          if (!pair.zone[q]) votes++;
        }
        if (votes > best) {
          best = votes;
          source[p] = i;
        }
      }
    }
  }
  return source;
}
