// Turns a few control points into smooth, evenly spaced lines.

// Catmull-Rom curve through every point.
export function smoothLine(points, { closed = false, steps = 8 } = {}) {
  const n = points.length;
  if (n < 3) return points.map((point) => [...point]);
  const at = (i) => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const spans = closed ? n : n - 1;
  const out = [];
  for (let s = 0; s < spans; s++) {
    const [p0, p1, p2, p3] = [at(s - 1), at(s), at(s + 1), at(s + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([0, 1].map((axis) =>
        0.5 * (
          2 * p1[axis] +
          (p2[axis] - p0[axis]) * t +
          (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2 +
          (3 * p1[axis] - p0[axis] - 3 * p2[axis] + p3[axis]) * t3
        )));
    }
  }
  if (!closed) out.push([...points[n - 1]]);
  return out;
}

// Points roughly `step` apart along a polyline. Always keeps both ends.
export function resample(points, step) {
  if (points.length < 2) return points.map((point) => [...point]);
  const out = [[...points[0]]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const pieces = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= pieces; k++) {
      out.push([ax + ((bx - ax) * k) / pieces, ay + ((by - ay) * k) / pieces]);
    }
  }
  return out;
}
