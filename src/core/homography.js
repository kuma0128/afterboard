// Plane-to-plane perspective maths.
//
// Conventions used everywhere in this project:
//   - A point is [x, y]. x runs right, y runs down.
//   - Coordinates are continuous. The centre of pixel (i, j) is (i + 0.5, j + 0.5).
//   - A quad lists its corners clockwise: top left, top right, bottom right, bottom left.
//   - A homography is nine numbers in row-major order.

export class GeometryError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'GeometryError';
    this.code = code;
  }
}

export function multiply3(a, b) {
  const out = new Array(9);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      out[row * 3 + col] =
        a[row * 3] * b[col] + a[row * 3 + 1] * b[col + 3] + a[row * 3 + 2] * b[col + 6];
    }
  }
  return out;
}

function unitScale(m) {
  return Math.abs(m[8]) > 1e-12 ? m.map((value) => value / m[8]) : m;
}

export function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const p = e * i - f * h;
  const q = f * g - d * i;
  const r = d * h - e * g;
  const det = a * p + b * q + c * r;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-15) {
    throw new GeometryError('singular', 'These corners do not form a usable outline.');
  }
  return unitScale(
    [
      p, c * h - b * i, b * f - c * e,
      q, a * i - c * g, c * d - a * f,
      r, b * g - a * h, a * e - b * d
    ].map((value) => value / det)
  );
}

export function applyHomography(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  if (Math.abs(w) < 1e-12) return [NaN, NaN];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

// Hartley normalisation: centre the points and scale them to a mean distance of sqrt(2).
function normalizer(points) {
  let cx = 0;
  let cy = 0;
  for (const [x, y] of points) {
    cx += x / points.length;
    cy += y / points.length;
  }
  let spread = 0;
  for (const [x, y] of points) spread += Math.hypot(x - cx, y - cy) / points.length;
  if (!(spread > 1e-9)) {
    throw new GeometryError('flat', 'The corners sit on top of each other.');
  }
  const s = Math.SQRT2 / spread;
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

// Gaussian elimination with partial pivoting. `rows` is an augmented matrix.
function solveLinear(rows) {
  const n = rows.length;
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(rows[row][col]) > Math.abs(rows[best][col])) best = row;
    }
    if (!(Math.abs(rows[best][col]) > 1e-9)) {
      throw new GeometryError('singular', 'These corners do not form a usable outline.');
    }
    [rows[col], rows[best]] = [rows[best], rows[col]];
    for (let row = col + 1; row < n; row++) {
      const k = rows[row][col] / rows[col][col];
      if (k === 0) continue;
      for (let j = col; j <= n; j++) rows[row][j] -= k * rows[col][j];
    }
  }
  const out = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = rows[row][n];
    for (let j = row + 1; j < n; j++) sum -= rows[row][j] * out[j];
    out[row] = sum / rows[row][row];
  }
  return out;
}

// Returns the homography that carries each of four `from` points to its `to` point.
export function solveHomography(from, to) {
  if (from.length !== 4 || to.length !== 4) {
    throw new GeometryError('count', 'Mark all four corners.');
  }
  const nFrom = normalizer(from);
  const nTo = normalizer(to);
  const rows = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = applyHomography(nFrom, from[i][0], from[i][1]);
    const [u, v] = applyHomography(nTo, to[i][0], to[i][1]);
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const core = [...solveLinear(rows), 1];
  return unitScale(multiply3(invert3(nTo), multiply3(core, nFrom)));
}

export function rectangleQuad(width, height) {
  return [[0, 0], [width, 0], [width, height], [0, height]];
}

export function quadArea(quad) {
  let sum = 0;
  for (let i = 0; i < quad.length; i++) {
    const [ax, ay] = quad[i];
    const [bx, by] = quad[(i + 1) % quad.length];
    sum += ax * by - bx * ay;
  }
  return Math.abs(sum) / 2;
}

// Sorts four taps into clockwise order, starting with the one nearest the top left.
export function orderCorners(points) {
  if (points.length !== 4) return points.map((point) => [...point]);
  const cx = points.reduce((sum, point) => sum + point[0], 0) / 4;
  const cy = points.reduce((sum, point) => sum + point[1], 0) / 4;
  const around = points
    .map((point) => [...point])
    .sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let first = 0;
  for (let i = 1; i < 4; i++) {
    if (around[i][0] + around[i][1] < around[first][0] + around[first][1]) first = i;
  }
  return [...around.slice(first), ...around.slice(0, first)];
}

// Checks that a marked quad can be straightened. Messages are shown to the user.
export function checkQuad(quad, width, height) {
  const fail = (code, message) => ({ ok: false, code, message });
  if (!Array.isArray(quad) || quad.length !== 4) return fail('count', 'Mark all four corners.');
  if (!quad.flat().every(Number.isFinite)) return fail('finite', 'A corner is missing. Mark it again.');

  const sines = [];
  const turns = [];
  let shortest = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const c = quad[(i + 2) % 4];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const vx = c[0] - b[0];
    const vy = c[1] - b[1];
    const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const turn = ux * vy - uy * vx;
    shortest = Math.min(shortest, Math.hypot(ux, uy));
    turns.push(turn);
    sines.push(lengths > 0 ? turn / lengths : 0);
  }
  if (turns.every((turn) => turn < 0)) {
    return fail('mirrored', 'The corners run the wrong way round. Reset and mark them again.');
  }
  if (turns.some((turn) => turn <= 0)) {
    return fail('crossed', 'The outline folds over itself. Drag the corners apart.');
  }
  if (shortest < 40 || quadArea(quad) < width * height * 0.02) {
    return fail('small', 'The board is too small here. Check the corners.');
  }
  if (sines.some((sine) => sine < 0.17)) {
    return fail('narrow', 'The outline is too narrow. Check the corners.');
  }
  return { ok: true, code: 'ok', message: '' };
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function sideAspect(quad) {
  const side = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [tl, tr, br, bl] = quad;
  return (side(tl, tr) + side(bl, br)) / (side(tl, bl) + side(tr, br));
}

// Estimates the real width / height of the board from one perspective view.
// Assumes square pixels and an optical centre at the middle of the photo, so a
// cropped photo gives a biased answer. When the focal length cannot be recovered,
// an ordinary phone lens is assumed.
export function estimateAspect(quad, width, height) {
  const long = Math.max(width, height);
  const [m1, m2, m4, m3] = quad.map(([x, y]) => [x - width / 2, y - height / 2, 1]);
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((value, i) => k2 * value - m1[i]);
  const n3 = m3.map((value, i) => k3 * value - m1[i]);

  let focal = Math.sqrt(-(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]));
  let method = 'camera';
  if (!Number.isFinite(focal) || focal < long * 0.4 || focal > long * 4) {
    focal = long * 0.85;
    method = 'assumed-lens';
  }
  const length = (n) => Math.hypot(n[0] / focal, n[1] / focal, n[2]);
  let aspect = length(n2) / length(n3);
  if (!Number.isFinite(aspect) || aspect <= 0) {
    aspect = sideAspect(quad);
    method = 'sides';
  }
  return { aspect, method };
}
