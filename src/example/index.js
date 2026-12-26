import { nextPaint } from '../ui/dom.js';
import { createFrame, createProject } from '../ui/project.js';
import { BOARD, boardCorners, maskOps, SHOTS, SPOTS } from './geometry.js';
import { MEETING, NOTICE } from './meeting.js';
import { drawNotice, drawBoards } from './lecture.js';
import { takePhoto } from './scene.js';

// Draws the three photos and wraps them as a normal project. From here on the example is
// handled exactly like a user's photos: same corners, same masks, same pipeline.
export async function loadExample(report = () => {}) {
  report('Drawing the board');
  await nextPaint();
  const boards = drawBoards();
  const frames = [];
  for (const [index, shot] of SHOTS.entries()) {
    report(`Drawing photo ${index + 1} of ${SHOTS.length}`);
    await nextPaint();
    frames.push(createFrame(takePhoto(shot, boards[shot.board]), {
      corners: boardCorners(shot),
      ops: maskOps(shot)
    }));
  }
  return createProject({
    mine: false,
    frames,
    aspect: BOARD.width / BOARD.height,
    // Shown only while the leading finding is still at this place.
    story: {
      at: [SPOTS.sign[0] / BOARD.width, SPOTS.sign[1] / BOARD.height],
      older: 'plus',
      newer: 'minus',
      line: 'With plus, ice never melts. With minus, it melts when warm enough.'
    }
  });
}
export async function loadMeeting(report) {
  const frames = [];
  for (const [index, shot] of MEETING.entries()) {
    report('Drawing notice ' + (index + 1) + ' of 2');
    await nextPaint();
    const board = drawNotice(NOTICE[index]);
    frames.push(createFrame(takePhoto(shot, board), {
      corners: boardCorners(shot), ops: maskOps(shot)
    }));
    board.width = board.height = 0;
  }
  return createProject({mine:false, frames, aspect:BOARD.width / BOARD.height});
}
