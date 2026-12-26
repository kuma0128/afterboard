// The result page: headline, contact strip, board, loupe and places to look.

import { cropWindow, inspectSpot } from '../core/evidence.js';
import { applyHomography, rectangleQuad } from '../core/homography.js';
import { UNKNOWN } from '../core/reconstruct.js';
import { $, el, makeCanvas, svg } from './dom.js';
import { ageColor } from './palette.js';
import { drawCrop, patchLabels, ringPath } from './prints.js';

const COUNT = ['No', 'One', 'Two', 'Three', 'Four'];
const FINDING_TITLES = { changed: 'Mark changed', erased: 'Wiped off', added: 'Added later' };
const FINDING_TAGS = { changed: 'Changed', erased: 'Wiped off', added: 'Added' };

export function listPhotos(indexes) {
  const names = indexes.map((index) => index + 1);
  if (names.length === 1) return `photo ${names[0]}`;
  return `photos ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

function findingPlace(finding, size) {
  const { box } = finding;
  const wanted = Math.max(box.w, box.h) * 1.75;
  return {
    x: box.x + box.w / 2,
    y: box.y + box.h / 2,
    size: Math.min(size.height * 0.6, Math.max(110, wanted))
  };
}

function placesFor(project) {
  const { assembly, size } = project.view;
  const count = project.frames.length;
  const places = assembly.comparison.findings.slice(0, 4).map((finding) => ({
    ...findingPlace(finding, size),
    title: assembly.comparison.drift || assembly.comparison.crowded ? 'Check alignment' : FINDING_TITLES[finding.kind],
    note: `Photo ${finding.frame + 1} differs from ${listPhotos(finding.against)}.`,
    finding
  }));
  const patchSize = (patch) => Math.min(320, Math.max(150, patch.reach * 2.4));
  for (let i = count - 2; i >= 0; i--) {
    const patch = assembly.patches.find((entry) => entry.source === i && entry.share > 0.002);
    if (!patch) continue;
    const blocked = count - 1 - i;
    places.push({
      x: patch.x,
      y: patch.y,
      size: patchSize(patch),
      title: `From photo ${i + 1}`,
      note: blocked === 1 ? 'The newer photo is blocked here.' : 'Newer photos are blocked here.'
    });
  }
  const gap = assembly.patches.find((patch) => patch.source === UNKNOWN && patch.share > 0.0008);
  if (gap) {
    places.push({
      x: gap.x,
      y: gap.y,
      size: patchSize(gap),
      title: `Hidden in all ${count}`,
      note: 'Left blank. Nothing is guessed.'
    });
  }
  return places;
}

export function createSheet({ onEditFrame, announce }) {
  const root = $('#sheet');
  const nodes = Object.fromEntries(
    ['headline', 'subline', 'stripList', 'stripNote', 'board', 'boardCanvas', 'boardMarks', 'boardTags',
      'boardNote', 'busy', 'legend', 'loupeTitle', 'loupeNote', 'loupeRows', 'closer', 'wider', 'places']
      .map((id) => [id, $(`#${id}`, root)])
  );
  const radios = [...root.querySelectorAll('input[name="view"]')];

  let project = null;
  let mode = 'latest';
  const toggle = $('#marksToggle');
  let clean = false;
  toggle.addEventListener('click', () => {
    if (!project?.view) return;
    clean = !clean;
    toggle.setAttribute('aria-pressed', String(clean));
    toggle.textContent = clean ? 'Show marks' : 'Hide marks';
    nodes.board.classList.toggle('no-marks', clean);
    renderBoard();
  });
  let spot = { x: 0, y: 0, size: 200 };
  let places = [];
  let chosen = -1;
  let prints = [];
  let rows = [];
  let placeButtons = [];
  let speakTimer = 0;
  let frameRequest = 0;

  // ---------- Headline ----------

  function headlineCrop(frame, place, label) {
    const { size } = project.view;
    const canvas = makeCanvas(168, 168);
    canvas.className = 'inline-print';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
    drawCrop(canvas, project.view.frames[frame].straight, cropWindow(place.x, place.y, place.size, size.width, size.height));
    return canvas;
  }

  function storyFor(place) {
    const { story, view } = project;
    if (!story) return null;
    const dx = Math.abs(place.x / view.size.width - story.at[0]);
    const dy = Math.abs(place.y / view.size.height - story.at[1]);
    return dx < 0.03 && dy < 0.05 ? story : null;
  }

  function renderHeadline() {
    const { comparison } = project.view.assembly;
    const top = comparison.findings[0];
    const recheck = comparison.drift || comparison.crowded;
    nodes.headline.parentElement.classList.toggle('check-again', recheck);
    if (recheck) {
      nodes.headline.replaceChildren(el('span', { text:'Check the corners first.' }));
      nodes.subline.textContent = 'Marks moved or changed. Tap each photo to check alignment before using this board.';
      return;
    }
    if (!top) {
      nodes.headline.replaceChildren(el('span', { text: 'No changed marks found.' }));
      nodes.subline.textContent = 'Small changes can be missed. Tap the board to check.';
      return;
    }
    const place = findingPlace(top, project.view.size);
    const story = storyFor(place);
    const many = top.against.length;
    const says = top.kind === 'changed' ? 'say' : 'show';
    const last = top.frame === project.frames.length - 1;
    nodes.headline.replaceChildren(
      el('span', {},
        `${COUNT[many]} ${many === 1 ? 'photo' : 'photos'} ${says}${many === 1 ? 's' : ''} `,
        el('span', { class: 'stick' }, headlineCrop(top.against.at(-1), place, story?.older ?? 'the older mark'), '.')),
      ' ',
      el('span', {},
        `${last ? 'The last one' : `Photo ${top.frame + 1}`} ${says}s `,
        el('span', { class: 'stick' }, headlineCrop(top.frame, place, story?.newer ?? 'the newer mark'), '.'))
    );
    nodes.subline.textContent = story?.line ?? 'Tap any part of the board to compare the photos.';
  }

  // ---------- Contact strip ----------

  function renderStrip() {
    const count = project.frames.length;
    prints = project.frames.map((frame, index) => {
      const width = 640;
      const picture = makeCanvas(width, Math.round((width * frame.height) / frame.width));
      const ctx = picture.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(frame.canvas, 0, 0, picture.width, picture.height);
      const ring = svg('path', { class: 'print-ring' });
      const outline = svg('polygon', {
        class: 'print-outline',
        // Corners as built, not corners still being edited.
        points: project.view.frames[index].corners.map((point) => point.map((n) => n.toFixed(1)).join()).join(' ')
      });
      const marks = svg('svg', { viewBox: `0 0 ${frame.width} ${frame.height}`, 'aria-hidden': 'true' }, outline, ring);
      const age = index === count - 1 ? 'newest' : index === 0 ? 'oldest' : '';
      const swatch = el('i', { class: 'swatch' });
      swatch.style.background = ageColor(index, count);
      const item = el('li', {},
        el('button', {
          type: 'button',
          class: 'print',
          'aria-label': `Photo ${index + 1}${age ? `, ${age}` : ''}. Edit corners and cover.`,
          onclick: () => onEditFrame(index)
        }, picture, marks),
        el('p', { class: 'edge', 'aria-hidden': 'true' }, swatch, el('b', { text: `${index + 1}` }), el('span', { text: age }), el('em', { text: 'Edit' })));
      return { frame, picture, ring, outline, item };
    });
    nodes.stripList.replaceChildren(...prints.map((print) => print.item));
    nodes.stripList.dataset.count = count;
    nodes.stripNote.textContent = project.mine ? 'Your photos. They stay on this device.' : 'Drawn example. Not real photos.';
  }

  function renderStripRings(report) {
    prints.forEach((print, index) => {
      const { boardToPhoto } = project.view.frames[index];
      const { x, y, size } = report.view;
      const corners = rectangleQuad(size, size).map(([dx, dy]) => applyHomography(boardToPhoto, x + dx, y + dy));
      const xs = corners.map((point) => point[0]);
      const ys = corners.map((point) => point[1]);
      const perPixel = print.frame.width / Math.max(1, print.picture.clientWidth || 240);
      const rx = Math.max(13 * perPixel, (Math.max(...xs) - Math.min(...xs)) * 0.46);
      const ry = Math.max(13 * perPixel, (Math.max(...ys) - Math.min(...ys)) * 0.46);
      const [cx, cy] = applyHomography(boardToPhoto, x + size / 2, y + size / 2);
      print.ring.setAttribute('d', ringPath(cx, cy, rx, ry, index + 3));
      print.ring.setAttribute('stroke-width', (3 * perPixel).toFixed(2));
      print.outline.setAttribute('stroke-width', (1.25 * perPixel).toFixed(2));
      const { status } = report.rows[index];
      print.ring.setAttribute('class', `print-ring ${status}`);
      // Broken loop: this photo cannot see the spot.
      print.ring.setAttribute('stroke-dasharray', status === 'blocked' ? `${4 * perPixel} ${7 * perPixel}` : 'none');
    });
  }

  // ---------- Board ----------

  function unitsPerPixel() {
    return project.view.size.width / Math.max(1, nodes.board.clientWidth);
  }

  function renderBoard() {
    const { size, latest, majority, map, seams } = project.view;
    const canvas = nodes.boardCanvas;
    if (canvas.width !== size.width) canvas.width = size.width;
    if (canvas.height !== size.height) canvas.height = size.height;
    nodes.board.style.setProperty('--aspect', String(size.width / size.height));
    root.style.setProperty('--aspect', String(size.width / size.height));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(mode === 'majority' ? majority : mode === 'map' ? map : latest, 0, 0);
    if (mode === 'latest' && !clean) ctx.drawImage(seams, 0, 0);
    renderLegend();
    renderNote();
    renderMarks(false);
  }

  function renderNote() {
    const { findings } = project.view.assembly.comparison;
    const outvoted = findings.filter((finding) => finding.outvoted).length;
    let text;
    if (mode === 'latest') {
      text = outvoted && !project.mine
        ? 'Switch to Majority vote. Watch the sign.'
        : 'The newest clear photo wins each patch.';
    } else if (mode === 'majority') {
      text = outvoted
        ? `Older marks win the vote in ${outvoted} ${outvoted === 1 ? 'place' : 'places'}.`
        : 'The vote agrees with the latest view.';
    } else {
      text = 'Color shows which photo each patch came from.';
    }
    nodes.boardNote.textContent = text;
  }

  function placeTag(x, y, side, className, long, short) {
    const { size } = project.view;
    const tag = el('span', { class: `tag ${side} ${className}` }, el('span', { class: 'long', text: long }), el('span', { class: 'short', text: short }));
    tag.style.left = `${(x / size.width) * 100}%`;
    tag.style.top = `${(y / size.height) * 100}%`;
    return tag;
  }

  function renderMarks(animate) {
    const { size, assembly } = project.view;
    const unit = unitsPerPixel();
    const count = project.frames.length;
    nodes.boardMarks.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);

    const tags = [];
    const shapes = [];
    assembly.comparison.findings.forEach((finding, index) => {
      const { box } = finding;
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      let rx = Math.max(17 * unit, box.w * 0.62 + 9 * unit);
      let ry = Math.max(17 * unit, box.h * 0.62 + 7 * unit);
      // Hold a small, thin change, such as a wiped upright, inside a rounder loop.
      if (Math.max(rx, ry) < 48 * unit) {
        rx = Math.max(rx, ry * 0.86);
        ry = Math.max(ry, rx * 0.86);
      }
      shapes.push(svg('path', {
        class: `ring${animate && index === 0 ? ' draw' : ''}`,
        d: ringPath(cx, cy, rx, ry, index + 1),
        'stroke-width': (3.4 * unit).toFixed(2),
        pathLength: 1
      }));
      const text = assembly.comparison.drift || assembly.comparison.crowded ? 'Check' :
        mode === 'majority' && finding.outvoted ? 'Old mark wins' : FINDING_TAGS[finding.kind];
      const top = cy - ry - 4 * unit;
      const tight = top < 26 * unit;
      tags.push(placeTag(cx, tight ? cy + ry + 4 * unit : top, tight ? 'below' : 'above', 'pencil', text, ''));
    });
    if (mode !== 'majority') {
      for (const label of patchLabels(assembly, count)) {
        const tag = placeTag(label.x, label.y, label.side, label.source === UNKNOWN ? 'unknown' : 'older', label.text, label.short);
        if (label.source !== UNKNOWN) tag.style.background = ageColor(label.source, count);
        tags.push(tag);
      }
    }
    const view = cropWindow(spot.x, spot.y, spot.size, size.width, size.height);
    for (const name of ['glass-under', 'glass']) {
      shapes.push(svg('rect', {
        class: name, x: view.x, y: view.y, width: view.size, height: view.size,
        'stroke-width': ((name === 'glass' ? 1.5 : 4) * unit).toFixed(2)
      }));
    }
    nodes.boardMarks.replaceChildren(...shapes);
    nodes.boardTags.replaceChildren(...tags);
    // Keep labels inside the board without hiding writing in small views.
    if (nodes.board.clientWidth > 520) {
      for (const tag of tags) {
        const w = tag.offsetWidth / 2;
        const x = tag.offsetLeft;
        const bound = Math.min(nodes.board.clientWidth - w, Math.max(w, x));
        if (bound !== x) tag.style.left = bound + 'px';
      }
    }
  }

  function renderLegend() {
    const { assembly } = project.view;
    const shares = mode === 'majority' ? assembly.votedShares : assembly.shares;
    const count = project.frames.length;
    const percent = (share) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);
    const items = shares.frames.map((share, index) => {
      const swatch = el('i', { class: 'swatch' });
      swatch.style.background = ageColor(index, count);
      const age = index === count - 1 ? ' newest' : ' older';
      return el('li', {}, swatch, `Photo ${index + 1}${age} `, el('b', { text: percent(share) }));
    }).reverse();
    items.push(el('li', {}, el('i', { class: 'swatch hatch' }), 'Unknown ', el('b', { text: percent(shares.unknown) })));
    nodes.legend.replaceChildren(...items);
  }

  // ---------- Loupe ----------

  function buildRows() {
    const count = project.frames.length;
    rows = project.frames.map((_, index) => {
      const crop = makeCanvas(264, 264);
      const status = el('span');
      const swatch = el('i', { class: 'swatch' });
      swatch.style.background = ageColor(index, count);
      const item = el('li', {}, crop,
        el('p', {}, el('b', {}, swatch, `Photo ${index + 1}`), status));
      return { crop, status, item };
    });
    nodes.loupeRows.replaceChildren(...rows.map((row) => row.item).reverse());
    nodes.loupeRows.dataset.count = count;
  }

  function verdict(report) {
    const newest = project.frames.length - 1;
    const { frame } = report;
    const { comparison } = project.view.assembly;
    if (frame !== UNKNOWN && (comparison.crowded || comparison.drift)) {
      return ['Check alignment.', 'Compare the crops. A shifted mark can look like a correction.'];
    }
    if (frame === UNKNOWN) {
      return ['No photo shows this.', 'The hatch stays. Nothing is guessed.'];
    }
    const differs = report.rows.filter((row) => row.status === 'differs').length;
    const agrees = 1 + report.rows.filter((row) => row.status === 'same').length;
    const vote = differs > agrees && !project.mine && project.story && storyFor(spot) && differs === 2 && agrees === 1
      ? 'A vote keeps the old mark, 2 to 1.' : 'Compare the older marks below.';
    if (frame !== newest) {
      return [`Last seen in photo ${frame + 1}.`, differs ? `It may have changed since. ${vote}` : 'It may have changed since. No newer photo shows it.'];
    }
    if (differs) return [`Photo ${frame + 1} changed this.`, vote];
    if (agrees > 1) return [`Photo ${frame + 1} shows this.`, 'No difference detected here.'];
    return [`Only photo ${frame + 1} shows this.`, 'Older photos are blocked here.'];
  }

  function statusText(status, index, frame) {
    const newest = project.frames.length - 1;
    if (status === 'used') return index === newest ? 'Newest. Latest view.' : 'Latest view. Newer photos are blocked.';
    if (status === 'differs') return 'Older. Different mark.';
    if (status === 'same') return 'No change detected.';
    return frame !== UNKNOWN && index < frame ? 'Older. Blocked here.' : 'Blocked here.';
  }

  function renderSpot() {
    frameRequest = 0;
    if (!project?.view) return;
    const report = inspectSpot(project.view.assembly, spot.x, spot.y, spot.size);
    const [title, note] = verdict(report);
    nodes.loupeTitle.textContent = title;
    const qualifier = mode === 'majority' ? 'Crops below compare against Latest view. ' : '';
    nodes.loupeNote.textContent = qualifier + note;
    rows.forEach((row, index) => {
      const { status } = report.rows[index];
      const view = project.view.frames[index];
      drawCrop(row.crop, view.straight, report.view, view.cover);
      row.item.className = status;
      row.status.textContent = statusText(status, index, report.frame);
    });
    placeButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === chosen)));
    renderMarks(false);
    renderStripRings(report);
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => announce(`${title} ${note}`), 450);
  }

  function moveTo(next, placeIndex = -1) {
    const { size } = project.view;
    spot = {
      x: Math.min(size.width, Math.max(0, next.x)),
      y: Math.min(size.height, Math.max(0, next.y)),
      size: next.size ?? spot.size
    };
    chosen = placeIndex;
    if (!frameRequest) frameRequest = requestAnimationFrame(renderSpot);
  }

  function resize(factor) {
    if (!project?.view) return;
    const { size } = project.view;
    moveTo({ ...spot, size: Math.min(size.height * 0.8, Math.max(60, spot.size * factor)) }, chosen);
  }

  // ---------- Places ----------

  function renderPlaces() {
    const { size, latest } = project.view;
    placeButtons = places.map((place, index) => {
      const crop = makeCanvas(144, 144);
      drawCrop(crop, latest, cropWindow(place.x, place.y, place.size, size.width, size.height));
      return el('button', {
        type: 'button', class: 'place', 'aria-pressed': 'false', onclick: () => moveTo(place, index)
      }, crop, el('span', {}, el('b', { text: place.title }), el('span', { text: place.note })));
    });
    nodes.places.replaceChildren(...placeButtons.map((button) => el('li', {}, button)));
  }

  // ---------- Events ----------

  function pointerSpot(event) {
    const box = nodes.boardCanvas.getBoundingClientRect();
    const { size } = project.view;
    return {
      x: ((event.clientX - box.left) / box.width) * size.width,
      y: ((event.clientY - box.top) / box.height) * size.height
    };
  }

  let dragging = false;
  nodes.board.addEventListener('pointerdown', (event) => {
    if (!project?.view || event.button !== 0) return;
    dragging = true;
    nodes.board.setPointerCapture(event.pointerId);
    moveTo(pointerSpot(event));
  });
  nodes.board.addEventListener('pointermove', (event) => {
    if (dragging && project?.view) moveTo(pointerSpot(event));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    nodes.board.addEventListener(type, () => { dragging = false; });
  }
  nodes.board.addEventListener('keydown', (event) => {
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!project?.view || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') resize(0.8);
    else if (event.key === '-') resize(1.25);
    else if (steps[event.key]) {
      const [dx, dy] = steps[event.key];
      const stride = event.shiftKey ? 80 : 20;
      moveTo({ x: spot.x + dx * stride, y: spot.y + dy * stride });
    } else return;
    event.preventDefault();
  });
  nodes.closer.addEventListener('click', () => resize(0.75));
  nodes.wider.addEventListener('click', () => resize(1.33));
  for (const radio of radios) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      mode = radio.value;
      if (project?.view) { renderBoard(); renderSpot(); }
    });
  }
  new ResizeObserver(() => {
    if (project?.view && !root.hidden && !frameRequest) frameRequest = requestAnimationFrame(renderSpot);
  }).observe(nodes.board);

  return {
    root,
    get project() {
      return project;
    },
    setBusy(text) {
      nodes.busy.hidden = !text;
      if (text) nodes.busy.textContent = text;
    },
    show(next) {
      project = next;
      mode = 'latest';
      for (const radio of radios) radio.checked = radio.value === 'latest';
      const { size } = project.view;
      places = placesFor(project);
      renderHeadline();
      renderStrip();
      buildRows();
      renderPlaces();
      const first = places[0] ?? { x: size.width / 2, y: size.height / 2, size: 220 };
      spot = { x: first.x, y: first.y, size: first.size };
      chosen = places.length ? 0 : -1;
      this.setBusy('');
      renderBoard();
      renderSpot();
      renderMarks(true);
    }
  };
}
