// A project is an ordered list of frames plus the board built from them.
// This file joins the pure pipeline to canvases. It knows nothing about page layout.

import { viewStamp } from '../core/state.js';
import { History } from '../core/history.js';
import { checkQuad } from '../core/homography.js';
import { rasterizeMask } from '../core/mask.js';
import { assemble, boardSize, chooseAspect, straighten } from '../core/pipeline.js';
import { canvasFrom, nextPaint, releaseCanvas } from './dom.js';
import { coverPixels, seamOverlay, sourceMapPixels } from './prints.js';

let nextId = 1;

export function createFrame(canvas, { corners = [], ops = [] } = {}) {
  return {
    id: nextId++,
    canvas,
    width: canvas.width,
    height: canvas.height,
    corners: new History(corners),
    cover: new History(ops),
    reviewedAt: new WeakMap(),
    straight: null
  };
}

export function createProject({ mine, frames = [], aspect = 'auto', story = null }) {
  const project = { mine, frames, aspect, story, view: null };
  // Example masks are already drawn for this exact projection.
  if (!mine && allCornersReady(project)) {
    const size = projectSize(project);
    for (const frame of frames) approveCover(frame, size);
  }
  return project;
}

export function cornerCheck(frame) {
  return checkQuad(frame.corners.value, frame.width, frame.height);
}

export function allCornersReady(project) {
  return project.frames.length >= 2 && project.frames.every((frame) => cornerCheck(frame).ok);
}

// Needs valid corners on every frame.
export function projectSize(project) {
  const aspect = project.aspect === 'auto'
    ? chooseAspect(project.frames.map((frame) => ({
      corners: frame.corners.value, width: frame.width, height: frame.height
    })))
    : project.aspect;
  return boardSize(aspect);
}

function projectionKey(frame, size) {
  return JSON.stringify([size.width, size.height, frame.corners.value]);
}

// Track the projection of each stroke, so undoing a clear cannot silently
// bring back a cover approved for a different shape. Old history can be freed.
export function approveCover(frame, size, ops = frame.cover.value) {
  const key = projectionKey(frame, size);
  for (const op of ops) frame.reviewedAt.set(op, key);
}

export function needsReview(frame, size) {
  const key = projectionKey(frame, size);
  return frame.cover.value.some(op => frame.reviewedAt.get(op) !== key);
}

export function pendingCover(project) {
  const size = projectSize(project);
  return project.frames.findIndex(frame => needsReview(frame, size));
}

// Flattens one photo, or returns the cached result when nothing changed.
export function straightenFrame(frame, size) {
  const corners = frame.corners.value;
  const key = projectionKey(frame, size);
  if (frame.straight?.key === key) return frame.straight;
  const ctx = frame.canvas.getContext('2d', { willReadFrequently: true });
  const photo = ctx.getImageData(0, 0, frame.width, frame.height);
  const flat = straighten(photo, corners, size);
  frame.straight = { key, ...flat, canvas: canvasFrom(flat.data, size.width, size.height) };
  return frame.straight;
}

export async function buildProject(project, report = () => {}) {
  if (pendingCover(project) >= 0) throw new Error('Check the cover after changing the board outline.');
  const stamp = viewStamp(project);
  const size = projectSize(project);
  const layers = [];
  const views = [];
  for (const [index, frame] of project.frames.entries()) {
    report(`Straightening photo ${index + 1} of ${project.frames.length}`);
    await nextPaint();
    const flat = straightenFrame(frame, size);
    const mask = rasterizeMask(frame.cover.value, size.width, size.height);
    layers.push({ data: flat.data, covered: flat.covered, mask });
    views.push({
      masked: mask.includes(1),
      straight: flat.canvas,
      corners: frame.corners.value,
      cover: canvasFrom(coverPixels(mask, size.width, size.height), size.width, size.height),
      boardToPhoto: flat.boardToPhoto
    });
  }
  report('Comparing photos');
  await nextPaint();
  if (stamp !== viewStamp(project)) throw new Error('An edit arrived. Build the board again.');
  const assembly = assemble(layers, size);
  const { width, height } = size;
  const count = project.frames.length;
  releaseView(project);
  project.view = {
    stamp,
    size,
    assembly,
    frames: views,
    latest: canvasFrom(assembly.latestPixels, width, height),
    majority: canvasFrom(assembly.majorityPixels, width, height),
    map: canvasFrom(sourceMapPixels(assembly, count), width, height),
    seams: canvasFrom(seamOverlay(assembly.source, width, height, count), width, height)
  };
}

export function releaseView(project) {
  const { view } = project;
  if (!view) return;
  for (const canvas of [view.latest, view.majority, view.map, view.seams]) releaseCanvas(canvas);
  for (const frame of view.frames) releaseCanvas(frame.cover);
  project.view = null;
}

export function releaseFrame(frame) {
  releaseCanvas(frame.canvas);
  releaseCanvas(frame.straight?.canvas);
  frame.straight = null;
}
