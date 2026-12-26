// Exact geometry of the built-in example. No drawing here, so it can be tested in Node.
//
// A 3.2 m x 2.0 m board hangs at z = 0. One phone camera (same focal length) takes three
// photos from three seats. Board corners come from projecting the real board, and cover
// masks come from the same outlines that draw the students and the glare.
//
// Board positions use units of 2 mm: 1600 x 1000 across the board.

import { smoothLine } from '../core/curves.js';
import { applyHomography, invert3, rectangleQuad, solveHomography } from '../core/homography.js';

export const BOARD = Object.freeze({ width: 1600, height: 1000 });
export const PHOTO = Object.freeze({ width: 1600, height: 1200, focal: 1700 });
const METRES_PER_UNIT = 0.002;

// Places with a known answer. Used by the drawing code and by the tests.
export const SPOTS = Object.freeze({
  sign: [850, 268], //        clear in all three photos, edited before the third
  signArm: [850, 234], //     upper arm of the plus, wiped in the third
  note: [1403, 88], //        a note wiped before the third photo
  crossing: [1265, 610], //   blocked in photo 3, clear in photo 2
  firstOnly: [1130, 900], //  clear in photo 1 only
  hidden: [1365, 891] //      blocked in all three
});

export const SHOTS = Object.freeze([
  {
    board: 'before',
    seed: 11,
    clock: [10, 24],
    camera: { at: [-2.3, -0.1, -4.3], look: [-0.1, 0.12, 0], roll: -1.2 },
    light: { gain: [1.02, 0.985, 0.92], noise: 9 },
    grow: 0.009,
    students: [
      { at: [430, 905], r: 118, kind: 'long', soft: 7, lean: 0.03, hair: '#2a1d18', skin: '#4d372d', shirt: '#3b2a3a' },
      { at: [1390, 775], r: 80, kind: 'short', soft: 4, lean: -0.02, hair: '#17171a', skin: '#5a4034', shirt: '#22343f' }
    ],
    glares: [{ at: [1240, 300], rx: 92, ry: 66, angle: -14 }]
  },
  {
    board: 'before',
    seed: 23,
    clock: [10, 41],
    camera: { at: [0.1, 0.05, -4.6], look: [0.05, 0.12, 0], roll: 0.8 },
    light: { gain: [1, 1, 0.985], noise: 7 },
    grow: 0.009,
    students: [
      { at: [600, 985], r: 104, kind: 'short', soft: 5, lean: 0.02, hair: '#241a14', skin: '#6b4c3c', shirt: '#4a3b22' },
      { at: [1090, 815], r: 100, kind: 'bun', soft: 5, lean: 0.04, hair: '#191416', skin: '#553b30', shirt: '#2b3a2e' },
      { at: [1380, 775], r: 118, kind: 'short', soft: 6, lean: -0.03, hair: '#121316', skin: '#4b352b', shirt: '#26293d' }
    ],
    glares: []
  },
  {
    board: 'after',
    seed: 37,
    clock: [10, 49],
    camera: { at: [2.2, 0, -4.2], look: [0.15, 0.14, 0], roll: 1.5 },
    light: { gain: [0.93, 0.965, 1], noise: 8 },
    grow: 0.012,
    students: [
      { at: [170, 900], r: 95, kind: 'short', soft: 5, lean: 0.02, hair: '#1c1714', skin: '#5c4335', shirt: '#33353a' },
      { at: [1280, 470], r: 158, kind: 'long', soft: 11, lean: -0.02, hair: '#1b1412', skin: '#4d372d', shirt: '#1d2c44' }
    ],
    glares: [{ at: [300, 610], rx: 68, ry: 92, angle: 10 }]
  }
]);

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Pinhole projection of a board point (in board units) into photo pixels.
export function projectPoint(camera, x, y) {
  const [cx, cy, cz] = camera.at;
  const gaze = [camera.look[0] - cx, camera.look[1] - cy, camera.look[2] - cz];
  const length = Math.hypot(...gaze);
  const forward = gaze.map((value) => value / length);
  const level = Math.hypot(forward[0], forward[2]);
  const right0 = [forward[2] / level, 0, -forward[0] / level];
  const down0 = cross(forward, right0);
  const roll = (camera.roll * Math.PI) / 180;
  const right = right0.map((value, i) => value * Math.cos(roll) + down0[i] * Math.sin(roll));
  const down = down0.map((value, i) => value * Math.cos(roll) - right0[i] * Math.sin(roll));

  const ray = [
    (x - BOARD.width / 2) * METRES_PER_UNIT - cx,
    (y - BOARD.height / 2) * METRES_PER_UNIT - cy,
    -cz
  ];
  const depth = dot(ray, forward);
  return [
    PHOTO.width / 2 + (PHOTO.focal * dot(ray, right)) / depth,
    PHOTO.height / 2 + (PHOTO.focal * dot(ray, down)) / depth
  ];
}

export function boardCorners(shot) {
  return rectangleQuad(BOARD.width, BOARD.height).map(([x, y]) => projectPoint(shot.camera, x, y));
}

export function boardToPhoto(shot) {
  return solveHomography(rectangleQuad(BOARD.width, BOARD.height), boardCorners(shot));
}

// Right half of each outline, from the crown down, in units of the head radius.
const PROFILES = {
  short: [
    [0.5, 0.07], [0.86, 0.42], [0.98, 0.95], [1, 1.2], [1.11, 1.28], [1.1, 1.58], [0.96, 1.72],
    [0.8, 2.1], [0.58, 2.42], [0.6, 2.72], [1.15, 2.98], [2.05, 3.3], [2.55, 3.85], [2.75, 4.9], [2.8, 7]
  ],
  long: [
    [0.58, 0.08], [0.98, 0.52], [1.1, 1.1], [1.14, 1.8], [1.16, 2.5], [1.1, 2.95],
    [1.3, 3.12], [2.05, 3.38], [2.55, 3.9], [2.75, 4.9], [2.8, 7]
  ],
  bun: [
    [0.52, 0.07], [0.88, 0.42], [0.99, 0.95], [1, 1.3], [0.95, 1.72],
    [0.8, 2.1], [0.58, 2.42], [0.58, 2.72], [1.1, 2.98], [1.95, 3.3], [2.4, 3.85], [2.6, 4.9], [2.65, 7]
  ]
};

function ellipse(cx, cy, rx, ry, degrees = 0, count = 40) {
  const turn = (degrees * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    return [cx + x * Math.cos(turn) - y * Math.sin(turn), cy + x * Math.sin(turn) + y * Math.cos(turn)];
  });
}

// Student outlines in photo pixels. `at` is where the top of the head meets the board.
export function studentParts(shot, student) {
  const [cx, cy] = projectPoint(shot.camera, ...student.at);
  const { r, lean } = student;
  const right = PROFILES[student.kind].map(([x, y]) => [cx + x * r * (1 + lean), cy + y * r]);
  const left = PROFILES[student.kind].map(([x, y]) => [cx - x * r * (1 - lean), cy + y * r * 1.01]);
  const body = smoothLine([...left.reverse(), [cx, cy], ...right], { steps: 6 });
  const parts = [body];
  if (student.kind === 'bun') parts.push(ellipse(cx + r * 0.06, cy - r * 0.16, r * 0.44, r * 0.4));
  return { ...student, anchor: [cx, cy], parts };
}

export function glareShape(shot, glare) {
  const [cx, cy] = projectPoint(shot.camera, ...glare.at);
  return { ...glare, cx, cy, outline: ellipse(cx, cy, glare.rx * 0.92, glare.ry * 0.92, glare.angle) };
}

export function occludersFor(shot) {
  return {
    students: shot.students.map((student) => studentParts(shot, student)),
    glares: shot.glares.map((glare) => glareShape(shot, glare))
  };
}

// Cover masks for the live pipeline: photo outlines carried back onto the board.
export function maskOps(shot) {
  const photoToBoard = invert3(boardToPhoto(shot));
  const { students, glares } = occludersFor(shot);
  const outlines = [...students.flatMap((student) => student.parts), ...glares.map((glare) => glare.outline)];
  return outlines.map((outline) => ({
    kind: 'polygon',
    grow: shot.grow,
    points: outline.map(([x, y]) => {
      const [bx, by] = applyHomography(photoToBoard, x, y);
      return [bx / BOARD.width, by / BOARD.height];
    })
  }));
}
