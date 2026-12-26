import { SHOTS } from './geometry.js';

// Both the room and time changed. The earlier photo only sees the time.
// The later one only sees the room. The masks come from the drawings.
export const MEETING = [
  { ...SHOTS[0], seed:56, glares:[], clock:[10,20],
    students:[{ ...SHOTS[0].students[0], at:[385,214], r:215, soft:6, lean:0 }] },
  { ...SHOTS[2], seed:89, glares:[], clock:[10,44],
    students:[{ ...SHOTS[2].students[1], at:[1215,214], r:215, soft:6, lean:0 }] }
];
export const NOTICE = [{room:'B7', time:'3 PM'}, {room:'A3', time:'5 PM'}];
export const LINE = {x:0.09, y:0.385, w:0.82, h:0.246};
