// The editor: add and order photos, mark four corners, cover what hides the board.

import { orderCorners } from '../core/homography.js';
import { rasterizeMask } from '../core/mask.js';
import { paintCapsule } from '../core/raster.js';
import { MAX_FRAMES } from '../core/reconstruct.js';
import { clampPoint, fitContain, imageToView, nearestPoint, viewToImage } from '../core/viewfit.js';
import { $, el, makeCanvas, nextPaint } from './dom.js';
import { loadPhoto } from './intake.js';
import { coverTone } from './prints.js';
import { onBack } from '../core/state.js';
import { allCornersReady, approveCover, cornerCheck, createFrame, needsReview, pendingCover,
  projectSize, releaseFrame, releaseView, straightenFrame } from './project.js';

const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];
const GRAB = 32; //    how close a pointer must be to grab a corner, CSS pixels
const SLACK = 0.15; // how far outside the photo a corner may sit

export function createBench({ onClose, onBuild, onReset, announce }) {
  const root = $('#bench');
  const nodes = Object.fromEntries(
    ['benchTitle', 'benchClose', 'steps', 'buildBtn', 'notice', 'panePhotos', 'intake', 'fileInput', 'orderNote',
      'slots', 'clearAll', 'toCorners', 'paneStage', 'stageHelp', 'stage', 'stageCanvas', 'pins', 'coverTools',
      'brushSize', 'shapeTool', 'shape', 'undo', 'redo', 'resetFrame', 'next', 'thumbs']
      .map((id) => [id, $(`#${id}`, root)])
  );
  const stepButtons = [...nodes.steps.querySelectorAll('button')];
  const toolRadios = [...root.querySelectorAll('input[name="tool"]')];
  const canvas = nodes.stageCanvas;
  const ctx = canvas.getContext('2d');

  let project = null;
  let step = 'photos';
  let current = 0;
  let busy = false;
  let locked = false;
  let loads = 0; //    raised to abandon photo loads that are still running
  let ticket = 0; //   raised to abandon a pending cover view
  let view = { width: 1, height: 1, ratio: 1 };
  let fit = null;
  let draft = null; // corners while one is moving
  let drag = null; //  { index, dx, dy, pointer }
  let focused = -1; // corner with keyboard focus
  let cover = null; // { size, mask, overlay, image, picture }
  let stroke = null;
  let brush = null; // brush position in board pixels
  let drawRequest = 0;
  let clearTimer = 0;

  const frame = () => project.frames[current];
  const corners = () => draft ?? frame().corners.value;
  const erasing = () => toolRadios.some((radio) => radio.checked && radio.value === 'erase');
  const brushRadius = () => Number(nodes.brushSize.value) / 100;

  function notify(messages) {
    const list = [messages].flat().filter(Boolean);
    nodes.notice.hidden = !list.length;
    nodes.notice.textContent = list.join(' ');
  }

  // ---------- Photos ----------

  async function addFiles(fileList) {
    if (!project?.mine || busy) return;
    const files = [...fileList];
    if (!files.length) return;
    const room = MAX_FRAMES - project.frames.length;
    const problems = [];
    if (files.length > room) problems.push(`Four photos at most. ${files.length - room} skipped.`);
    const batch = files.slice(0, Math.max(0, room)).sort((a, b) => a.lastModified - b.lastModified);
    const run = ++loads;
    busy = true;
    refresh();
    for (const [index, file] of batch.entries()) {
      announce(`Loading photo ${index + 1} of ${batch.length}`);
      try {
        const picture = await loadPhoto(file);
        if (run !== loads) {
          picture.width = 0;
          return;
        }
        // A finished board is only valid for the photos and order it was built from.
        releaseView(project);
        project.frames.push(createFrame(picture));
        renderSlots();
      } catch (error) {
        if (run !== loads) return;
        problems.push(`${file.name}: ${error.message}`);
      }
    }
    busy = false;
    notify(problems);
    refresh();
  }

  function moveFrame(index, by) {
    const list = project.frames;
    const target = index + by;
    if (busy || target < 0 || target >= list.length) return;
    releaseView(project);
    [list[index], list[target]] = [list[target], list[index]];
    refresh();
    announce(`Photo moved to place ${target + 1} of ${list.length}`);
    const again = nodes.slots.children[target]?.querySelector(by < 0 ? '.earlier' : '.later');
    (again && !again.disabled ? again : nodes.slots.children[target]?.querySelector('button:not(:disabled)'))?.focus();
  }

  function removeFrame(index) {
    if (busy) return;
    releaseView(project);
    const [gone] = project.frames.splice(index, 1);
    releaseFrame(gone);
    current = Math.max(0, Math.min(current, project.frames.length - 1));
    refresh();
    nodes.fileInput.focus();
  }

  function thumbnail(source, long) {
    const scale = long / Math.max(source.width, source.height);
    const small = makeCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)));
    const pen = small.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(source.canvas, 0, 0, small.width, small.height);
    return small;
  }

  function renderSlots() {
    const { frames, mine } = project;
    const total = frames.length;
    const items = frames.map((entry, index) => {
      const age = index === 0 ? 'Oldest' : index === total - 1 ? 'Newest' : '';
      return el('li', { class: 'slot' },
        el('div', { class: 'slot-photo' }, thumbnail(entry, 520)),
        el('p', {}, el('b', { text: `${index + 1}` }), ` ${age}`),
        mine && el('div', { class: 'slot-actions' },
          el('button', { type: 'button', class: 'btn dark small earlier', disabled: index === 0, onclick: () => moveFrame(index, -1), 'aria-label': `Move photo ${index + 1} earlier`, text: 'Earlier' }),
          el('button', { type: 'button', class: 'btn dark small later', disabled: index === total - 1, onclick: () => moveFrame(index, 1), 'aria-label': `Move photo ${index + 1} later`, text: 'Later' }),
          el('button', { type: 'button', class: 'btn dark small', onclick: () => removeFrame(index), 'aria-label': `Remove photo ${index + 1}`, text: 'Remove' })));
    });
    if (mine) {
      for (let i = total; i < MAX_FRAMES; i++) {
        items.push(el('li', { class: 'slot empty', 'aria-hidden': 'true' },
          el('div', { class: 'slot-photo' }), el('p', {}, el('b', { text: `${i + 1}` }), i === 0 ? ' Oldest' : i < 2 ? ' Needed' : ' Optional')));
      }
    }
    nodes.slots.replaceChildren(...items);
    nodes.orderNote.hidden = !(mine && total > 1);
  }

  function renderThumbs() {
    nodes.thumbs.replaceChildren(...project.frames.map((entry, index) => {
      const ready = cornerCheck(entry).ok;
      const state = step === 'corners'
        ? (ready ? 'Corners set' : 'Needs corners')
        : (entry.cover.value.length ? 'Cover added' : 'No cover');
      return el('li', {}, el('button', {
        type: 'button',
        'aria-current': index === current ? 'true' : null,
        onclick: () => {
          go(step, index);
          nodes.thumbs.children[index]?.querySelector('button').focus({ preventScroll: true });
        },
        'aria-label': `Photo ${index + 1}. ${state}.`
      }, thumbnail(entry, 200), el('span', {}, el('b', { text: `${index + 1}` }), ` ${state}`)));
    }));
  }

  // ---------- Steps ----------

  function go(nextStep, index = current) {
    if (!project) return;
    if (nextStep !== 'photos' && project.frames.length < 1) nextStep = 'photos';
    if (nextStep === 'cover' && !allCornersReady(project)) nextStep = 'corners';
    step = nextStep;
    current = Math.max(0, Math.min(index, project.frames.length - 1));
    draft = null;
    drag = null;
    stroke = null;
    brush = null;
    cover = null;
    focused = -1;
    ticket++;
    notify('');
    refresh();
    if (step === 'cover') openCover();
  }

  function refresh() {
    const ready = allCornersReady(project);
    const total = project.frames.length;
    nodes.panePhotos.hidden = step !== 'photos';
    nodes.paneStage.hidden = step === 'photos';
    nodes.intake.hidden = !project.mine;
    nodes.clearAll.textContent = project.mine ? 'Clear all' : 'Reset example';
    nodes.clearAll.disabled = project.mine && total === 0 && !busy;
    nodes.fileInput.disabled = busy || total >= MAX_FRAMES;
    nodes.intake.classList.toggle('off', nodes.fileInput.disabled);
    nodes.toCorners.disabled = busy || total < 2;
    nodes.buildBtn.disabled = busy || !ready;
    for (const button of stepButtons) {
      const name = button.dataset.step;
      button.setAttribute('aria-current', name === step ? 'step' : 'false');
      button.disabled = busy || (name === 'corners' && total < 2) || (name === 'cover' && !ready);
    }
    if (step === 'photos') {
      renderSlots();
      return;
    }
    nodes.coverTools.hidden = step !== 'cover';
    nodes.shapeTool.hidden = step !== 'corners';
    nodes.shape.value = [...nodes.shape.options].some((option) => option.value === String(project.aspect))
      ? String(project.aspect) : 'auto';
    canvas.tabIndex = step === 'cover' ? 0 : -1;
    canvas.setAttribute('role', step === 'cover' ? 'application' : 'img');
    canvas.setAttribute('aria-label', step === 'cover'
      ? `Photo ${current + 1}, straightened. Arrow keys move the brush. Space covers. E switches the eraser. Brackets change the size.`
      : `Photo ${current + 1}. Mark the four corners of the board.`);
    renderThumbs();
    refreshStage();
  }

  function reviewing() {
    return step === 'cover' && cover && needsReview(frame(), cover.size);
  }

  function refreshStage() {
    const history = step === 'cover' ? frame().cover : frame().corners;
    nodes.undo.disabled = !history.canUndo;
    nodes.redo.disabled = !history.canRedo;
    nodes.resetFrame.disabled = history.value.length === 0;
    const last = current === project.frames.length - 1;
    const check = cornerCheck(frame());
    nodes.next.textContent = step === 'corners' ? (last ? 'Cover people and glare' : 'Next photo') : (last ? 'Build board' : 'Next photo');
    nodes.next.disabled = busy || (step === 'corners' ? !check.ok || (last && !allCornersReady(project)) : last && !allCornersReady(project));
    nodes.buildBtn.disabled = busy || !allCornersReady(project);
    for (const button of stepButtons) {
      if (button.dataset.step === 'cover') button.disabled = busy || !allCornersReady(project);
    }

    let help;
    const review = reviewing();
    if (review) {
      help = 'Outline changed. Repaint any gaps, then confirm the cover.';
      nodes.next.textContent = 'Confirm cover';
    } else if (step === 'cover') help = 'Paint over anything that hides the board. People, glare, hands.';
    else if (corners().length < 4) help = `Tap the ${CORNER_NAMES[corners().length]} corner of the board.`;
    else help = check.ok ? 'Drag a corner to adjust it.' : check.message;
    nodes.stageHelp.textContent = `Photo ${current + 1}. ${help}`;
    nodes.stageHelp.classList.toggle('warn', Boolean(review || (step === 'corners' && corners().length === 4 && !check.ok)));
    layoutPins();
    queueDraw();
  }

  // ---------- Stage ----------

  function measure() {
    const box = nodes.stage.getBoundingClientRect();
    if (!box.width || !box.height || !project) return false;
    const ratio = Math.min(2.5, window.devicePixelRatio || 1);
    view = { width: box.width, height: box.height, ratio };
    const w = Math.round(box.width * ratio);
    const h = Math.round(box.height * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const size = step === 'cover' ? cover?.size : frame();
    fit = size ? fitContain(view.width, view.height, size.width, size.height, step === 'cover' ? 10 : 30) : null;
    return true;
  }

  function queueDraw() {
    if (!drawRequest) drawRequest = requestAnimationFrame(draw);
  }

  function draw() {
    drawRequest = 0;
    if (!project || root.hidden || step === 'photos' || !project.frames.length || !measure()) return;
    ctx.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.imageSmoothingQuality = 'high';
    if (step === 'corners') drawCorners();
    else drawCover();
    layoutPins();
  }

  function drawCorners() {
    ctx.drawImage(frame().canvas, fit.x, fit.y, fit.width, fit.height);
    const points = corners().map(([x, y]) => imageToView(fit, x, y));
    const trace = () => {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (points.length === 4) ctx.closePath();
    };
    if (points.length === 4) {
      trace();
      ctx.rect(0, 0, view.width, view.height);
      ctx.fillStyle = 'rgba(10,10,12,.5)';
      ctx.fill('evenodd');
    }
    if (points.length > 1) {
      trace();
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(10,10,12,.8)';
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffc91f';
      ctx.stroke();
    }
    const active = drag ? drag.index : focused;
    points.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x, y, i === active ? 13 : 10, 0, Math.PI * 2);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10,10,12,.85)';
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = i === active ? '#fff' : '#ffc91f';
      ctx.stroke();
      ctx.fillStyle = '#ffc91f';
      ctx.fillRect(x - 1, y - 1, 2, 2);
    });
    if (active >= 0 && points[active]) drawMagnifier(corners()[active], points[active]);
  }

  // A close-up kept away from the finger.
  function drawMagnifier([ix, iy], [vx, vy]) {
    const radius = Math.min(66, view.width * 0.19);
    const near = vx < view.width / 2 && vy < radius * 2 + 60;
    const cx = near ? view.width - radius - 8 : radius + 8;
    const cy = radius + 8;
    const reach = radius / Math.max(1.5, fit.scale * 4);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#131313';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(frame().canvas, ix - reach, iy - reach, reach * 2, reach * 2, cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.strokeStyle = 'rgba(224,40,26,.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx - 5, cy);
    ctx.moveTo(cx + 5, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy - 5);
    ctx.moveTo(cx, cy + 5);
    ctx.lineTo(cx, cy + radius);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffc91f';
    ctx.stroke();
  }

  function drawCover() {
    if (!cover) {
      ctx.fillStyle = '#fff';
      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Straightening', view.width / 2, view.height / 2);
      return;
    }
    ctx.drawImage(cover.picture, fit.x, fit.y, fit.width, fit.height);
    ctx.drawImage(cover.overlay, fit.x, fit.y, fit.width, fit.height);
    if (brush) {
      const [x, y] = imageToView(fit, brush[0], brush[1]);
      const radius = brushRadius() * cover.size.width * fit.scale;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(10,10,12,.8)';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#fff';
      ctx.setLineDash(erasing() ? [5, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ---------- Corners ----------

  function layoutPins() {
    const show = step === 'corners' && fit && project?.frames.length;
    [...nodes.pins.children].forEach((pin, index) => {
      const point = show ? corners()[index] : null;
      pin.hidden = !point;
      if (!point) return;
      const [x, y] = imageToView(fit, point[0], point[1]);
      pin.style.left = `${x}px`;
      pin.style.top = `${y}px`;
    });
  }

  function commitCorners() {
    if (!draft) return;
    const before = frame().corners.value;
    // Taps may come in any order. Sort once, when the outline is first complete.
    const next = draft.length === 4 && before.length < 4 ? orderCorners(draft) : draft;
    draft = null;
    if (JSON.stringify(before) !== JSON.stringify(next)) frame().corners.push(next);
    renderThumbs();
    refreshStage();
  }

  nodes.pins.append(...CORNER_NAMES.map((name, index) => el('button', {
    type: 'button',
    class: 'pin',
    hidden: true,
    'aria-label': `${name} corner. Arrow keys move it. Hold Shift for bigger steps.`,
    onfocus: () => { focused = index; queueDraw(); },
    onblur: () => { focused = -1; commitCorners(); queueDraw(); },
    onkeyup: () => commitCorners(),
    onkeydown: (event) => {
      const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const move = moves[event.key];
      if (!move || !fit) return;
      event.preventDefault();
      const stride = (event.shiftKey ? 12 : 1) * Math.max(0.5, 0.5 / fit.scale);
      draft = corners().map((point) => [...point]);
      const [x, y] = draft[index];
      draft[index] = clampPoint([x + move[0] * stride, y + move[1] * stride], frame().width, frame().height, SLACK);
      queueDraw();
    }
  })));

  // ---------- Cover ----------

  async function openCover() {
    const mine = ++ticket;
    const target = frame();
    queueDraw();
    await nextPaint();
    if (mine !== ticket) return;
    try {
      const size = projectSize(project);
      const flat = straightenFrame(target, size);
      const overlay = makeCanvas(size.width, size.height);
      cover = { size, picture: flat.canvas, overlay, image: null, mask: null };
      repaintCover();
      refreshStage();
    } catch (error) {
      notify(error.message);
    }
    queueDraw();
  }

  function repaintCover() {
    const { width, height } = cover.size;
    cover.mask = rasterizeMask(frame().cover.value, width, height);
    cover.image = new ImageData(width, height);
    paintOverlay({ x0: 0, y0: 0, x1: width, y1: height });
  }

  // Copies one box of the mask into the visible overlay.
  function paintOverlay(box) {
    if (!box) return;
    const { width } = cover.size;
    const { data } = cover.image;
    for (let y = box.y0; y < box.y1; y++) {
      for (let x = box.x0; x < box.x1; x++) {
        const p = y * width + x;
        if (cover.mask[p]) coverTone(data, p * 4, x, y);
        else data[p * 4 + 3] = 0;
      }
    }
    cover.overlay.getContext('2d').putImageData(cover.image, 0, 0, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  }

  function dab(x, y) {
    const { width, height } = cover.size;
    const point = [x / width, y / height];
    const last = stroke.points.at(-1);
    const radius = stroke.radius * width;
    if (last) {
      const [ax, ay] = [last[0] * width, last[1] * height];
      if (Math.hypot(x - ax, y - ay) < Math.max(1.5, radius * 0.12)) return;
      paintOverlay(paintCapsule(cover.mask, width, height, ax, ay, x, y, radius, stroke.erase ? 0 : 1));
    } else {
      paintOverlay(paintCapsule(cover.mask, width, height, x, y, x, y, radius, stroke.erase ? 0 : 1));
    }
    stroke.points.push(point);
  }

  function startStroke() {
    stroke = { kind: 'stroke', points: [], radius: brushRadius(), erase: erasing() };
  }

  function endStroke() {
    if (!stroke) return;
    const op = stroke;
    stroke = null;
    if (op.points.length) {
      approveCover(frame(), cover.size, [op]);
      frame().cover.push([...frame().cover.value, op]);
    }
    renderThumbs();
    refreshStage();
  }

  // ---------- Pointer and keys ----------

  function pointer(event) {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || busy || !fit || drag || stroke) return;
    const [x, y] = pointer(event);
    if (step === 'corners') {
      const list = corners();
      const hit = nearestPoint(list.map(([px, py]) => imageToView(fit, px, py)), x, y, GRAB);
      if (hit >= 0) {
        const [px, py] = imageToView(fit, ...list[hit]);
        drag = { index: hit, dx: px - x, dy: py - y, pointer: event.pointerId };
        draft = list.map((point) => [...point]);
      } else if (list.length < 4) {
        const point = clampPoint(viewToImage(fit, x, y), frame().width, frame().height, SLACK);
        draft = [...list.map((entry) => [...entry]), point];
        drag = { index: list.length, dx: 0, dy: 0, pointer: event.pointerId };
      } else {
        return;
      }
    } else {
      if (!cover) return;
      startStroke();
      stroke.pointer = event.pointerId;
      brush = viewToImage(fit, x, y);
      dab(...brush);
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    queueDraw();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!fit) return;
    if (step === 'corners') {
      if (!drag || drag.pointer !== event.pointerId) return;
      const [x, y] = pointer(event);
      draft[drag.index] = clampPoint(
        viewToImage(fit, x + drag.dx, y + drag.dy), frame().width, frame().height, SLACK
      );
      queueDraw();
      return;
    }
    if (!cover) return;
    if (stroke && stroke.pointer === event.pointerId) {
      const moves = event.getCoalescedEvents?.() ?? [];
      for (const move of moves.length ? moves : [event]) dab(...viewToImage(fit, ...pointer(move)));
    }
    brush = viewToImage(fit, ...pointer(event));
    queueDraw();
  });

  function release(event) {
    if (drag && drag.pointer === event.pointerId) {
      drag = null;
      commitCorners();
    }
    if (stroke && stroke.pointer === event.pointerId) {
      delete stroke.pointer;
      endStroke();
    }
    queueDraw();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => {
    if (step === 'cover' && !stroke) {
      brush = null;
      queueDraw();
    }
  });

  canvas.addEventListener('keydown', (event) => {
    if (step !== 'cover' || !cover || event.ctrlKey || event.metaKey || event.altKey) return;
    const { width, height } = cover.size;
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!brush) brush = [width / 2, height / 2];
    if (moves[event.key]) {
      const stride = event.shiftKey ? 80 : 20;
      brush = clampPoint(
        [brush[0] + moves[event.key][0] * stride, brush[1] + moves[event.key][1] * stride], width, height
      );
    } else if (event.key === ' ' || event.key === 'Enter') {
      startStroke();
      dab(...brush);
      endStroke();
    } else if (event.key === '[' || event.key === ']') {
      nodes.brushSize.value = String(Number(nodes.brushSize.value) + (event.key === ']' ? 0.75 : -0.75));
    } else if (event.key.toLowerCase() === 'e') {
      const erase = !erasing();
      for (const radio of toolRadios) radio.checked = (radio.value === 'erase') === erase;
      announce(erase ? 'Eraser' : 'Cover brush');
    } else return;
    event.preventDefault();
    queueDraw();
  });

  function travel(direction) {
    if (step === 'photos' || !project?.frames.length || drag || stroke) return;
    const history = step === 'cover' ? frame().cover : frame().corners;
    draft = null;
    if (!history[direction]()) return;
    if (step === 'cover' && cover) repaintCover();
    renderThumbs();
    refreshStage();
  }

  document.addEventListener('keydown', (event) => {
    if (root.hidden || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z') travel(event.shiftKey ? 'redo' : 'undo');
    else if (key === 'y') travel('redo');
    else return;
    event.preventDefault();
  });

  // ---------- Controls ----------

  nodes.undo.addEventListener('click', () => travel('undo'));
  nodes.redo.addEventListener('click', () => travel('redo'));
  nodes.resetFrame.addEventListener('click', () => {
    if (step === 'cover') {
      frame().cover.push([]);
      if (cover) repaintCover();
    } else {
      draft = null;
      frame().corners.push([]);
    }
    renderThumbs();
    refreshStage();
  });
  nodes.shape.addEventListener('change', () => {
    project.aspect = nodes.shape.value === 'auto' ? 'auto' : Number(nodes.shape.value);
  });
  nodes.brushSize.addEventListener('input', queueDraw);
  for (const radio of toolRadios) radio.addEventListener('change', queueDraw);

  nodes.next.addEventListener('click', () => {
    if (reviewing()) {
      if (stroke) return;
      approveCover(frame(), cover.size);
      refreshStage();
      const pending = pendingCover(project);
      if (pending >= 0) go('cover', pending);
      else announce('Cover confirmed. Ready to build.');
      return;
    }
    const last = current === project.frames.length - 1;
    if (!last) go(step, current + 1);
    else if (step === 'corners') go('cover', 0);
    else build();
  });
  nodes.toCorners.addEventListener('click', () => go('corners', 0));
  for (const button of stepButtons) button.addEventListener('click', () => go(button.dataset.step));

  nodes.fileInput.addEventListener('change', async () => {
    const files = [...nodes.fileInput.files];
    nodes.fileInput.value = '';
    await addFiles(files);
  });
  for (const type of ['dragenter', 'dragover']) {
    root.addEventListener(type, () => nodes.intake.classList.add('over'));
  }
  root.addEventListener('dragleave', (event) => {
    if (!root.contains(event.relatedTarget)) nodes.intake.classList.remove('over');
  });
  root.addEventListener('drop', (event) => {
    nodes.intake.classList.remove('over');
    if (step === 'photos' && event.dataTransfer) addFiles(event.dataTransfer.files);
  });

  function disarmClear() {
    clearTimeout(clearTimer);
    clearTimer = 0;
    nodes.clearAll.classList.remove('armed');
    if (project) nodes.clearAll.textContent = project.mine ? 'Clear all' : 'Reset example';
  }

  nodes.clearAll.addEventListener('click', async () => {
    if (!clearTimer) {
      nodes.clearAll.classList.add('armed');
      nodes.clearAll.textContent = project.mine ? 'Clear all photos?' : 'Discard edits?';
      clearTimer = setTimeout(disarmClear, 4000);
      return;
    }
    disarmClear();
    if (!project.mine) {
      if (locked) return;
      locked = root.inert = true;
      nodes.clearAll.textContent = 'Redrawing';
      try {
        await onReset();
      } catch (error) {
        notify(error.message);
      } finally {
        locked = root.inert = false;
        if (!root.hidden) refresh();
      }
      return;
    }
    loads++;
    busy = false;
    for (const entry of project.frames) releaseFrame(entry);
    releaseView(project);
    project.frames = [];
    project.aspect = 'auto';
    cover = null;
    current = 0;
    notify('');
    refresh();
    announce('All photos cleared');
  });

  async function build() {
    if (busy || stroke || drag || !allCornersReady(project)) return;
    const pending = pendingCover(project);
    if (pending >= 0) {
      if (step !== 'cover' || current !== pending) go('cover', pending);
      announce('Check the cover on photo ' + (pending + 1) + ' and choose Confirm cover.');
      if (current === pending) nodes.next.focus();
      return;
    }
    busy = true;
    locked = root.inert = true;
    nodes.buildBtn.textContent = 'Building';
    refresh();
    try {
      await onBuild(project);
    } catch (error) {
      notify(error.message || 'The board could not be built. Check the corners.');
    } finally {
      busy = false;
      locked = root.inert = false;
      nodes.buildBtn.textContent = 'Build board';
      if (!root.hidden) refresh();
    }
  }
  nodes.buildBtn.addEventListener('click', build);
  nodes.benchClose.addEventListener('click', () => {
    if (locked) return;
    if (busy) {
      loads++;
      busy = false;
    }
    const action = onBack(project, allCornersReady(project));
    if (action === 'build') {
      build();
      return;
    }
    if (action === 'finish') {
      notify('Mark all four corners, undo the last change or choose Photos and Reset example.');
      return;
    }
    if (action === 'draft') {
      releaseView(project);
      announce('Photo edits kept. Finish the corners to rebuild.');
    }
    onClose();
  });

  new ResizeObserver(queueDraw).observe(nodes.stage);

  return {
    root,
    open(next, { step: nextStep = 'photos', index = 0 } = {}) {
      project = next;
      disarmClear();
      root.hidden = false;
      go(nextStep, index);
      nodes.benchTitle.focus();
    },
    close() {
      ticket++;
      cover = null;
      stroke = null;
      drag = null;
      draft = null;
      root.hidden = true;
    }
  };
}
