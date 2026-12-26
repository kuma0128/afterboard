// Saves the finished board as one PNG with its key. A canvas PNG carries pixels only:
// no camera details, location, file names or dates.

import { canExport } from '../core/state.js';
import { el, makeCanvas, releaseCanvas } from './dom.js';
import { ageColor, DISPLAY_FONT, INK, TEXT_FONT } from './palette.js';

function hatch(ctx, x, y, w, h) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#eee';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  for (let k = -h; k < w + h; k += 11) {
    ctx.beginPath();
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + h, y);
    ctx.stroke();
  }
  ctx.restore();
}

export function composeExport(project) {
  if (!canExport(project)) throw new Error('Rebuild before saving your edits.');
  const { size, assembly, latest, seams, map } = project.view;
  const count = project.frames.length;
  const margin = 44;
  const head = 76;
  const mapWidth = Math.round(Math.min(300, size.width * 0.3));
  const mapHeight = Math.round((mapWidth * size.height) / size.width);
  const narrow = size.width < 1150;
  const foot = Math.max(narrow ? 345 : 235, mapHeight + 60);
  const canvas = makeCanvas(size.width + margin * 2, head + size.height + foot);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `700 34px ${DISPLAY_FONT}`;
  ctx.fillText('Afterboard', margin, 50);

  ctx.save();
  ctx.translate(margin, head);
  ctx.drawImage(latest, 0, 0);
  ctx.drawImage(seams, 0, 0);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size.width, size.height);
  ctx.restore();

  const top = head + size.height + 44;
  const rows = assembly.shares.frames.map((share, index) => ({
    color: ageColor(index, count),
    text: `Photo ${index + 1}, ${index === count - 1 ? 'newest' : 'older'}: ${(share * 100).toFixed(1)}%`
  })).reverse();
  rows.push({ color: null, text: `Unknown, hidden in every photo: ${(assembly.shares.unknown * 100).toFixed(1)}%` });
  ctx.font = `600 22px ${DISPLAY_FONT}`;
  rows.forEach((row, index) => {
    const y = top + index * 32;
    if (row.color) {
      ctx.fillStyle = row.color;
      ctx.fillRect(margin, y - 18, 22, 22);
    } else {
      hatch(ctx, margin, y - 18, 22, 22);
    }
    ctx.fillStyle = INK;
    ctx.fillText(row.text, margin + 34, y, (narrow ? 0.64 : 0.33) * size.width - 34);
  });

  const notes = [
    'Each patch is copied from the newest photo that shows it.',
    'Outlined patches are older and may be out of date.',
    'Hatched areas are left blank.'
  ];
  if (assembly.comparison.crowded || assembly.comparison.drift) notes.push('Check the corners. Marks may be misaligned.');
  ctx.font = `19px ${TEXT_FONT}`;
  notes.forEach((note, index) => ctx.fillText(note,
    narrow ? margin : margin + size.width * 0.34, top + (narrow ? 171 : 0) + index * 30,
    size.width * (narrow ? 0.65 : 0.33)));

  const mapX = margin + size.width - mapWidth;
  ctx.drawImage(map, mapX, top - 20, mapWidth, mapHeight);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mapX, top - 20, mapWidth, mapHeight);
  return canvas;
}

export async function saveBoard(project) {
  return saveCanvas(composeExport(project), 'afterboard.png');
}

export async function saveCanvas(canvas, filename) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  releaseCanvas(canvas);
  if (!blob) throw new Error('The image could not be saved.');
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
