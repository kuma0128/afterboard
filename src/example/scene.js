// "Takes" a photo of the drawn board from one seat. Everything on the wall goes through
// the same board-to-photo homography. The board itself is warped by the same rectify()
// that later straightens it, run in the other direction.

import { applyHomography, invert3 } from '../core/homography.js';
import { mulberry32 } from '../core/random.js';
import { rectify } from '../core/raster.js';
import { makeCanvas } from '../ui/dom.js';
import { BOARD, boardToPhoto, occludersFor, PHOTO } from './geometry.js';

function pathOf(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

// Fills a shape given in board units, on the plane of the wall.
function onWall(ctx, H, points, color) {
  pathOf(ctx, points.map(([x, y]) => applyHomography(H, x, y)));
  ctx.fillStyle = color;
  ctx.fill();
}

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const disc = (x, y, r) =>
  Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r];
  });

function drawClock(ctx, H, [hours, minutes]) {
  const [x, y, r] = [1786, 150, 82];
  onWall(ctx, H, disc(x + 8, y + 12, r + 5), 'rgba(20,30,30,.32)');
  onWall(ctx, H, disc(x, y, r), '#25292b');
  onWall(ctx, H, disc(x, y, r - 9), '#eceee8');
  const hand = (turn, length, half, tail = 10) => {
    const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
    return [
      [x - dx * tail - dy * half, y - dy * tail + dx * half],
      [x + dx * length - dy * half * 0.6, y + dy * length + dx * half * 0.6],
      [x + dx * length + dy * half * 0.6, y + dy * length - dx * half * 0.6],
      [x - dx * tail + dy * half, y - dy * tail - dx * half]
    ];
  };
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [dx, dy] = [Math.sin(a), -Math.cos(a)];
    const at = (d, s) => [x + dx * d - dy * s, y + dy * d + dx * s];
    onWall(ctx, H, [at(56, -2.4), at(67, -2.4), at(67, 2.4), at(56, 2.4)], '#25292b');
  }
  const minuteTurn = (minutes / 60) * Math.PI * 2;
  onWall(ctx, H, hand(((hours % 12) / 12) * Math.PI * 2 + minuteTurn / 12, 36, 4.5), '#25292b');
  onWall(ctx, H, hand(minuteTurn, 56, 3.4), '#25292b');
}

function drawRoom(ctx, H, shot) {
  const wall = ctx.createLinearGradient(0, 0, PHOTO.width, PHOTO.height);
  wall.addColorStop(0, '#8fa8a5');
  wall.addColorStop(0.5, '#7d9794');
  wall.addColorStop(1, '#5d7472');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, PHOTO.width, PHOTO.height);

  onWall(ctx, H, rect(-1300, 1130, 4400, 1500), '#3f5250');
  onWall(ctx, H, rect(-1300, 1118, 4400, 16), '#a5b5b1');

  // A chart of small coloured cells, pinned left of the board.
  onWall(ctx, H, rect(-352, 128, 262, 352), 'rgba(20,30,30,.3)');
  onWall(ctx, H, rect(-360, 118, 262, 352), '#e6e5dc');
  const colors = ['#d9803a', '#4b86a8', '#d8b545', '#6b9b74', '#a85a62'];
  const random = mulberry32(4001);
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 8; col++) {
      if ((row < 2 && col > 0 && col < 7 - row) || (row === 7 && col < 1)) continue;
      const color = colors[Math.min(4, Math.floor(col / 2 + random() * 1.6))];
      onWall(ctx, H, rect(-346 + col * 29.5, 150 + row * 33, 26, 29), color);
    }
  }

  onWall(ctx, H, rect(1742, 640, 54, 82), 'rgba(20,30,30,.25)');
  onWall(ctx, H, rect(1736, 632, 54, 82), '#dfe2dc');
  onWall(ctx, H, rect(1752, 652, 22, 42), '#c3c8c3');
  drawClock(ctx, H, shot.clock);
}

function placeBoard(ctx, H, board) {
  onWall(ctx, H, rect(-6, 4, 1640, 1062), 'rgba(18,28,28,.4)');
  onWall(ctx, H, rect(-17, -17, BOARD.width + 34, BOARD.height + 34), '#9fa7a8');
  onWall(ctx, H, rect(-13, -13, BOARD.width + 26, BOARD.height + 26), '#ccd2d1');
  onWall(ctx, H, rect(-3, -3, BOARD.width + 6, BOARD.height + 6), '#868f90');
  for (const [x, y] of [[-20, -20], [1586, -20], [1586, 986], [-20, 986]]) {
    onWall(ctx, H, rect(x, y, 34, 34), '#2c3233');
  }

  const texture = board.getContext('2d').getImageData(0, 0, BOARD.width, BOARD.height);
  const warped = rectify(texture, invert3(H), PHOTO.width, PHOTO.height, 2);
  const photo = ctx.getImageData(0, 0, PHOTO.width, PHOTO.height);
  for (let p = 0; p < warped.covered.length; p++) {
    if (!warped.covered[p]) continue;
    photo.data[p * 4] = warped.data[p * 4];
    photo.data[p * 4 + 1] = warped.data[p * 4 + 1];
    photo.data[p * 4 + 2] = warped.data[p * 4 + 2];
  }
  ctx.putImageData(photo, 0, 0);

  onWall(ctx, H, rect(150, 1014, 1300, 34), '#b9c0bf');
  onWall(ctx, H, rect(150, 1040, 1300, 9), '#737c7c');
  const pens = [[260, '#1c47b4'], [352, '#1b1e24'], [470, '#c4302a'], [566, '#13714a']];
  for (const [x, color] of pens) {
    onWall(ctx, H, rect(x, 1006, 74, 14), '#e9ebe8');
    onWall(ctx, H, rect(x + 54, 1006, 24, 14), color);
  }
  onWall(ctx, H, rect(716, 1002, 120, 26), '#2f3a4b');
  onWall(ctx, H, rect(716, 1018, 120, 12), '#c9c2a8');
}

function drawGlare(ctx, { cx, cy, rx, ry, angle }) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.scale(rx, ry);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.6, 'rgba(255,255,253,.97)');
  glow.addColorStop(0.8, 'rgba(255,255,250,.5)');
  glow.addColorStop(1, 'rgba(255,255,248,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function drawStudent(ctx, student, random) {
  const { anchor: [cx, cy], r, kind, parts, soft, hair, skin, shirt } = student;

  ctx.save();
  ctx.shadowColor = hair;
  ctx.shadowBlur = soft;
  ctx.fillStyle = hair;
  for (const part of parts) {
    pathOf(ctx, part);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  pathOf(ctx, parts[0]);
  ctx.clip();

  if (kind !== 'long') {
    ctx.fillStyle = skin;
    ctx.fillRect(cx - r * 1.2, cy + r * 1.2, r * 2.4, r * 1.9);
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 1.08, r * 1.02, r * 1.17, 0, 0, Math.PI * 2);
    ctx.fill();
    if (kind === 'short') {
      // Ears catch a little of the light coming off the board.
      ctx.fillStyle = skin;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(cx + side * r * 1.03, cy + r * 1.44, r * 0.1, r * 0.2, side * 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.fillStyle = shirt;
  ctx.beginPath();
  ctx.moveTo(cx - r * 3.2, cy + r * 8);
  ctx.lineTo(cx - r * 3.2, cy + r * 2.9);
  ctx.quadraticCurveTo(cx - r * 1.2, cy + r * 2.9, cx - r * 0.66, cy + r * 2.62);
  ctx.quadraticCurveTo(cx, cy + r * 2.98, cx + r * 0.66, cy + r * 2.62);
  ctx.quadraticCurveTo(cx + r * 1.2, cy + r * 2.9, cx + r * 3.2, cy + r * 2.9);
  ctx.lineTo(cx + r * 3.2, cy + r * 8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.09)';
  ctx.lineWidth = r * 0.05;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.8, cy + r * 2.76);
  ctx.quadraticCurveTo(cx, cy + r * 3.2, cx + r * 0.8, cy + r * 2.76);
  ctx.stroke();

  if (kind === 'long') {
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 1.62, r * 1.22, r * 1.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Strands fall from the crown.
  const length = kind === 'long' ? 3 : 1.9;
  ctx.lineWidth = Math.max(1, r * 0.013);
  for (let i = 0; i < 110; i++) {
    const side = random() * 2 - 1;
    const reach = length * (0.62 + random() * 0.36) - Math.abs(side) * 0.25;
    ctx.strokeStyle = `rgba(255,232,206,${(0.03 + random() * 0.09).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx + side * r * 0.16, cy + r * 0.2);
    ctx.bezierCurveTo(
      cx + side * r * 0.95, cy + r * 0.24,
      cx + side * r * 1.12, cy + r * reach * 0.6,
      cx + side * r * 1.02, cy + r * reach
    );
    ctx.stroke();
  }

  pathOf(ctx, parts[0]);
  ctx.strokeStyle = 'rgba(222,238,238,.3)';
  ctx.lineWidth = r * 0.06;
  ctx.stroke();

  const floor = ctx.createLinearGradient(0, cy + r * 2, 0, PHOTO.height);
  floor.addColorStop(0, 'rgba(5,8,10,0)');
  floor.addColorStop(1, 'rgba(5,8,10,.5)');
  ctx.fillStyle = floor;
  ctx.fillRect(0, cy + r * 2, PHOTO.width, PHOTO.height);
  ctx.restore();

  if (parts[1]) {
    pathOf(ctx, parts[1]);
    ctx.strokeStyle = 'rgba(222,238,238,.18)';
    ctx.lineWidth = r * 0.03;
    ctx.stroke();
  }
}

// Exposure, corner falloff and sensor noise.
function develop(ctx, shot) {
  const { width, height } = PHOTO;
  const photo = ctx.getImageData(0, 0, width, height);
  const { data } = photo;
  const random = mulberry32(shot.seed);
  const grain = Float32Array.from({ length: 65536 }, () => (random() + random() + random() - 1.5) * shot.light.noise);
  const [gr, gg, gb] = shot.light.gain;
  for (let y = 0; y < height; y++) {
    const ny = y / height - 0.5;
    let g = Math.floor(random() * 65536);
    for (let x = 0; x < width; x++) {
      const nx = x / width - 0.5;
      const light = 1 - 0.34 * (nx * nx + ny * ny);
      const o = (y * width + x) * 4;
      const speck = grain[g & 65535];
      data[o] = data[o] * gr * light + speck + grain[(g + 911) & 65535] * 0.3;
      data[o + 1] = data[o + 1] * gg * light + speck;
      data[o + 2] = data[o + 2] * gb * light + speck + grain[(g + 3571) & 65535] * 0.4;
      g++;
    }
  }
  ctx.putImageData(photo, 0, 0);
}

export function takePhoto(shot, board) {
  const canvas = makeCanvas(PHOTO.width, PHOTO.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const H = boardToPhoto(shot);
  drawRoom(ctx, H, shot);
  placeBoard(ctx, H, board);
  const { students, glares } = occludersFor(shot);
  for (const glare of glares) drawGlare(ctx, glare);
  const random = mulberry32(shot.seed + 900);
  for (const student of students) drawStudent(ctx, student, random);
  develop(ctx, shot);
  return canvas;
}
