// Draws the whiteboard for the built-in example, before and after the correction.
//
// The lesson: ice melts when dG = dH - T dS drops below zero. Both dH and dS are positive
// for melting. With a plus sign dG can never be negative, so ice would never melt.
// The graph was right all along: it slopes down and crosses zero.

import { resample, smoothLine } from '../core/curves.js';
import { hashText, mulberry32, smoothNoise } from '../core/random.js';
import { makeCanvas } from '../ui/dom.js';
import { BOARD, SPOTS } from './geometry.js';
import { GLYPH_GAP, GLYPHS, SPACE } from './glyphs.js';

const INK = { black: '#1b1e24', blue: '#1c47b4', green: '#13714a', red: '#c4302a' };

function newLayer() {
  const canvas = makeCanvas(BOARD.width, BOARD.height);
  return canvas.getContext('2d', { willReadFrequently: true });
}

// One marker stroke: uneven width, a slight hand wobble and dry streaks along its length.
function trace(ctx, points, { width, color, seed, wobble = width * 0.09 }) {
  const random = mulberry32(seed);
  const press = smoothNoise(random);
  const sway = smoothNoise(random);
  const dry = smoothNoise(random);
  const path = resample(points, Math.max(2.5, width * 0.35)).map(([x, y], i) => [
    x + sway(i / 9) * wobble,
    y + sway(i / 9 + 90) * wobble
  ]);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (let i = 1; i < path.length; i++) {
    ctx.lineWidth = width * (0.95 + 0.15 * press(i / 6));
    ctx.beginPath();
    ctx.moveTo(...path[i - 1]);
    ctx.lineTo(...path[i]);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'butt';
  ctx.lineWidth = Math.max(0.8, width * 0.1);
  for (const side of [-0.3, 0.04, 0.29]) {
    for (let i = 2; i < path.length - 1; i++) {
      const strength = 0.1 + 0.3 * dry(i / 4 + side * 60);
      if (strength < 0.06) continue;
      const [ax, ay] = path[i - 1];
      const [bx, by] = path[i];
      const length = Math.hypot(bx - ax, by - ay) || 1;
      const ox = (-(by - ay) / length) * width * side;
      const oy = ((bx - ax) / length) * width * side;
      ctx.globalAlpha = strength;
      ctx.beginPath();
      ctx.moveTo(ax + ox, ay + oy);
      ctx.lineTo(bx + ox, by + oy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function write(ctx, text, x, y, cap, color, width) {
  const random = mulberry32(hashText(`${text}@${x},${y}`));
  let pen = x;
  for (const char of text) {
    if (char === ' ') {
      pen += SPACE * cap;
      continue;
    }
    const glyph = GLYPHS.get(char);
    const lift = (random() - 0.5) * 0.05 * cap;
    const scale = 0.97 + random() * 0.06;
    for (const stroke of glyph.strokes) {
      const line = stroke.smooth ? smoothLine(stroke.points, { steps: 7 }) : stroke.points;
      const placed = line.map(([gx, gy]) => [
        pen + (gx + (1 - gy) * 0.05) * cap * scale,
        y + lift + gy * cap * scale
      ]);
      trace(ctx, placed, { width, color, seed: Math.floor(random() * 1e9), wobble: cap * 0.008 });
    }
    pen += (glyph.width + GLYPH_GAP) * cap;
  }
  return pen;
}

function drawIce(ctx) {
  const side = 56;
  const across = Math.sqrt(3) * side;
  const vertices = new Map();
  const bonds = new Map();
  const add = (x, y) => {
    const key = `${Math.round(x / 6)},${Math.round(y / 6)}`;
    if (!vertices.has(key)) vertices.set(key, [x, y]);
    return key;
  };
  const rows = [[172, 540, 3], [172 + across / 2, 540 + side * 1.5, 2], [172, 540 + side * 3, 3]];
  for (const [x0, y, count] of rows) {
    for (let k = 0; k < count; k++) {
      const cx = x0 + k * across;
      const ring = [90, 150, 210, 270, 330, 30].map((degrees) => {
        const a = (degrees * Math.PI) / 180;
        return add(cx + Math.cos(a) * side, y + Math.sin(a) * side);
      });
      ring.forEach((key, i) => {
        const next = ring[(i + 1) % 6];
        bonds.set([key, next].sort().join('|'), [key, next]);
      });
    }
  }
  let seed = 500;
  for (const [from, to] of bonds.values()) {
    const [ax, ay] = vertices.get(from);
    const [bx, by] = vertices.get(to);
    const at = (t) => [ax + (bx - ax) * t, ay + (by - ay) * t];
    trace(ctx, [at(0.2), at(0.8)], { width: 6, color: INK.blue, seed: seed++ });
  }
  for (const [x, y] of vertices.values()) {
    const dot = Array.from({ length: 9 }, (_, i) => [
      x + Math.cos(i * 0.9) * 4.5, y + Math.sin(i * 0.9) * 4.5
    ]);
    trace(ctx, dot, { width: 9, color: INK.blue, seed: seed++, wobble: 0.6 });
  }
}

function circle(x, y, r, turns = 1.06) {
  return Array.from({ length: 27 }, (_, i) => {
    const a = -1.4 + (i / 26) * Math.PI * 2 * turns;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.97];
  });
}

function drawWater(ctx) {
  // A beaker with loose molecules: same parts as the ice, no order.
  trace(ctx, smoothLine([[606, 462], [602, 640], [610, 770], [632, 790], [760, 792], [886, 790], [906, 770], [912, 640], [908, 462]], { steps: 6 }),
    { width: 7, color: INK.black, seed: 71 });
  trace(ctx, smoothLine([[610, 512], [660, 502], [710, 515], [760, 504], [812, 516], [862, 503], [906, 512]], { steps: 6 }),
    { width: 6, color: INK.blue, seed: 72 });
  const molecules = [
    [662, 566, 0.4], [748, 560, 2.3], [846, 574, 4.1], [690, 652, 5.4],
    [782, 640, 1.2], [862, 668, 2.9], [660, 736, 3.7], [752, 730, 0.8], [846, 744, 5.7]
  ];
  molecules.forEach(([x, y, turn], i) => {
    trace(ctx, circle(x, y, 13), { width: 6, color: INK.blue, seed: 80 + i });
    for (const side of [-0.91, 0.91]) {
      const a = turn + side;
      const reach = (r) => [x + Math.cos(a) * r, y + Math.sin(a) * r];
      trace(ctx, [reach(17), reach(27)], { width: 5, color: INK.blue, seed: 100 + i });
      trace(ctx, circle(...reach(33), 4.5), { width: 5, color: INK.black, seed: 120 + i, wobble: 0.4 });
    }
  });
}

function drawArrow(ctx) {
  const options = { width: 9, color: INK.red };
  trace(ctx, smoothLine([[452, 640], [505, 632], [566, 638]], { steps: 8 }), { ...options, seed: 141 });
  trace(ctx, [[540, 614], [570, 638], [542, 664]], { ...options, seed: 142 });
  write(ctx, 'heat', 457, 556, 48, INK.red, 8);
}

function drawGraph(ctx) {
  const axis = { width: 7, color: INK.black };
  trace(ctx, [[1040, 806], [1040, 404]], { ...axis, seed: 161 });
  trace(ctx, [[1026, 424], [1040, 400], [1055, 424]], { ...axis, seed: 162 });
  trace(ctx, [[1018, 610], [1534, 610]], { ...axis, seed: 163 });
  trace(ctx, [[1512, 595], [1538, 610], [1512, 626]], { ...axis, seed: 164 });
  write(ctx, '\u0394G', 1064, 392, 50, INK.black, 8);
  write(ctx, 'T', 1500, 640, 48, INK.black, 8);
  write(ctx, '0', 986, 590, 40, INK.black, 7);

  const top = [1052, 470];
  const end = [1500, 765];
  const slope = (end[1] - top[1]) / (end[0] - top[0]);
  for (let x = 1296; x < 1492; x += 24) {
    const y = top[1] + slope * (x - top[0]);
    trace(ctx, [[x, 620], [x - 5, y - 12]], { width: 4, color: INK.green, seed: x });
  }
  trace(ctx, [top, end], { width: 12, color: INK.green, seed: 166 });
  trace(ctx, circle(SPOTS.crossing[0], SPOTS.crossing[1], 19), { width: 7, color: INK.red, seed: 167 });
  write(ctx, 'solid', 1076, 640, 46, INK.black, 7);
  write(ctx, 'liquid', 1332, 520, 46, INK.black, 7);
}

function drawShared(ctx) {
  write(ctx, 'Why does ice melt?', 110, 54, 72, INK.blue, 10);
  write(ctx, '\u0394G = \u0394H', 110, 190, 140, INK.black, 16);
  write(ctx, 'T\u0394S', 950, 190, 140, INK.black, 16);
  write(ctx, 'ice', 128, 386, 54, INK.blue, 8);
  write(ctx, 'water', 676, 386, 54, INK.blue, 8);
  drawIce(ctx);
  drawArrow(ctx);
  drawWater(ctx);
  drawGraph(ctx);
  write(ctx, '\u0394H = 6.0 kJ/mol', 100, 822, 44, INK.black, 7);
  write(ctx, '\u0394S = 22 J/mol K', 100, 888, 44, INK.black, 7);
  write(ctx, 'T = \u0394H/\u0394S = 273 K', 836, 862, 62, INK.black, 9);
}

// Marks that exist only before the correction: the plus sign and a side note.
function drawBefore(ctx) {
  const [x, y] = SPOTS.sign;
  trace(ctx, [[x - 50, y + 1], [x + 50, y - 1]], { width: 17, color: INK.black, seed: 201 });
  trace(ctx, [[x + 1, y - 50], [x - 1, y + 50]], { width: 17, color: INK.black, seed: 202 });
  write(ctx, 'quiz Fri', 1290, 54, 60, INK.green, 8);
  trace(ctx, [[1262, 32], [1546, 28], [1549, 144], [1264, 148], [1261, 30]], { width: 6, color: INK.green, seed: 203 });
}

function drawAfter(ctx) {
  const [x, y] = SPOTS.sign;
  trace(ctx, [[x - 54, y + 1], [x + 54, y - 2]], { width: 19, color: INK.black, seed: 211 });
}

function smear(ctx, x0, y0, x1, y1, color, seed) {
  const random = mulberry32(seed);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  for (let i = 0; i < 9; i++) {
    const y = y0 + ((y1 - y0) * (i + 0.5)) / 9;
    ctx.globalAlpha = 0.018 + random() * 0.018;
    ctx.lineWidth = 16 + random() * 20;
    ctx.beginPath();
    ctx.moveTo(x0 + random() * 20, y + random() * 12);
    ctx.quadraticCurveTo((x0 + x1) / 2, y - 14 + random() * 28, x1 - random() * 20, y + random() * 12);
    ctx.stroke();
  }
  ctx.restore();
}

function drawEnamel(ctx) {
  const { width, height } = BOARD;
  const shade = ctx.createLinearGradient(0, 0, width * 0.4, height);
  shade.addColorStop(0, '#f6f8f6');
  shade.addColorStop(0.55, '#eff2f0');
  shade.addColorStop(1, '#e5e9e8');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  // Traces of earlier lectures. Far too faint to read or to count as marks.
  smear(ctx, 60, 380, 960, 820, '#5b6b8c', 301);
  smear(ctx, 900, 180, 1540, 480, '#6d7f78', 302);
  smear(ctx, 80, 40, 900, 350, '#7a7484', 303);
  smear(ctx, 700, 780, 1560, 980, '#5b6b8c', 304);
}

// Returns { before, after }: two canvases of the same board.
export function drawBoards() {
  const shared = newLayer();
  const old = newLayer();
  const fixed = newLayer();
  drawShared(shared);
  drawBefore(old);
  drawAfter(fixed);

  const boards = {};
  for (const state of ['before', 'after']) {
    const ctx = newLayer();
    drawEnamel(ctx);
    ctx.globalCompositeOperation = 'multiply';
    if (state === 'after') {
      const [x, y] = SPOTS.sign;
      ctx.globalAlpha = 0.07;
      ctx.drawImage(old.canvas, 0, 0);
      smear(ctx, x - 70, y - 66, x + 74, y + 62, '#4b5058', 311);
      smear(ctx, 1256, 26, 1556, 152, '#3f7f66', 312);
    }
    ctx.globalAlpha = 0.94;
    ctx.drawImage(shared.canvas, 0, 0);
    ctx.drawImage((state === 'after' ? fixed : old).canvas, 0, 0);
    boards[state] = ctx.canvas;
  }
  return boards;
}
// A second lesson. Each phone sees only one half of the announcement.
export function drawNotice({room, time}) {
  const ink = newLayer();
  const pen = (points, width, color, seed) => trace(ink, points, {width, color, seed});
  write(ink, 'Art Show', 542, 55, 116, INK.blue, 11);
  pen([[495,208],[787,205],[1146,198]], 7, INK.green, 393);
  pen([[800,261],[803,520],[796,686]], 7, INK.blue, 394);
  write(ink, 'Room', 295, 270, 80, INK.green, 9);
  write(ink, 'Time', 1100, 270, 80, INK.green, 9);
  write(ink, room, 287, 427, 166, INK.black, 17);
  write(ink, time, 979, 425, 159, INK.black, 17);
  for (const [i,x] of [108,1490].entries()) {
    pen([[x,110],[x+75,136],[x,153],[x-13,222],[x-31,148],[x-78,127],[x-28,110],[x-12,41],[x,110]], 7, INK.red, 397+i);
  }
  pen([[122,700],[789,709],[1486,698]], 6, INK.green, 410);
  write(ink, 'Free', 664, 790, 88, INK.red, 9);
  const paper = newLayer();
  drawEnamel(paper);
  paper.globalCompositeOperation = 'multiply';
  paper.drawImage(ink.canvas,0,0);
  return paper.canvas;
}
