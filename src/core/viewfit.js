// Letterboxing. Maps between a view (CSS pixels) and the picture drawn inside it.

export function fitContain(viewWidth, viewHeight, width, height, pad = 0) {
  const roomX = Math.max(1, viewWidth - pad * 2);
  const roomY = Math.max(1, viewHeight - pad * 2);
  const scale = Math.min(roomX / width, roomY / height);
  return {
    scale,
    x: (viewWidth - width * scale) / 2,
    y: (viewHeight - height * scale) / 2,
    width: width * scale,
    height: height * scale
  };
}

export function viewToImage(fit, x, y) {
  return [(x - fit.x) / fit.scale, (y - fit.y) / fit.scale];
}

export function imageToView(fit, x, y) {
  return [fit.x + x * fit.scale, fit.y + y * fit.scale];
}

// Keeps a point on the picture, or within `slack` (a fraction of its size) around it.
// The slack lets people mark a board corner that the photo cut off.
export function clampPoint([x, y], width, height, slack = 0) {
  return [
    Math.min(width * (1 + slack), Math.max(-width * slack, x)),
    Math.min(height * (1 + slack), Math.max(-height * slack, y))
  ];
}

// Index of the nearest point within `reach`, or -1.
export function nearestPoint(points, x, y, reach) {
  let best = -1;
  let distance = reach;
  points.forEach(([px, py], index) => {
    const d = Math.hypot(px - x, py - y);
    if (d <= distance) {
      best = index;
      distance = d;
    }
  });
  return best;
}
