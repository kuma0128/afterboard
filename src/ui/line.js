import { canExport } from '../core/state.js';
import { inspectLine, cutEvidence, pinPositions } from '../core/line.js';
import { LINE } from '../example/meeting.js';
import { loadMeeting } from '../example/index.js';
import { $, el, canvasFrom, makeCanvas, releaseCanvas } from './dom.js';
import { buildProject, releaseFrame, releaseView } from './project.js';
import { saveCanvas } from './exporter.js';
import { DISPLAY_FONT, INK } from './palette.js';

const small = (v,lo,hi) => Math.max(lo, Math.min(v,hi));
const nameOf = i => 'Photo ' + (i+1);

function select(size, relative) {
  const {width:w, height:h} = size;
  const x = small(Math.round(w*relative.x),0,w-1);
  const y = small(Math.round(h*relative.y),0,h-1);
  return {x, y, w:small(Math.round(w*relative.w),1,w-x), h:small(Math.round(h*relative.h),1,h-y)};
}

function message(report) {
  const {state, complete, seen, cover, used} = report;
  const latest = nameOf(seen.length-1);
  if (state === 'missing') return [
    'Part of this box is missing.',
    'No photo shows the spot marked A. Ask for a new photo of the whole line.'
  ];
  if (state === 'split') return [
    'No photo shows it together.',
    'The whole box is filled in, but it takes at least ' + cover.length +
      ' photos. Check the marked spots together before copying this line.'
  ];
  if (state === 'current') return [latest + ' shows the whole box.', 'All of this patch comes from the newest photo.'];
  const last = nameOf(complete.at(-1));
  if (used.filter(Boolean).length === 1) {
    return [last + ' is the last full view.', 'All pixels here are older. The writing may have changed since.'];
  }
  return [last + ' is the last full view.',
    'The result mixes different moments. Compare it with that older view. Some marks may have changed.'];
}

function percent(seen,total) {
  if (seen === total) return 'All visible';
  if (!seen) return 'Blocked';
  if (seen*100 < total) return 'Under 1% visible';
  return Math.floor(seen*100/total) + '% visible';
}

function frameLine(report, index) {
  const letters = report.pins.flatMap((pin,k) => pin.frames.includes(index) ? ['ABCD'[k]] : []);
  return percent(report.seen[index],report.area) + (letters.length ? '  ·  sees ' + letters.join(' + ') : '');
}

function evidenceRows(project, report) {
  const {frames, size, assembly} = project.view;
  const {box} = report;
  const rows = [];
  for (let i = frames.length-1; i >= 0; i--) {
    const ctx = frames[i].straight.getContext('2d');
    const source = ctx.getImageData(0,0,size.width,size.height).data;
    const pixels = cutEvidence(source,assembly.visible[i],size,box);
    rows.push({
      label:nameOf(i) + (i === frames.length-1 ? ' · newest' : ''),
      note:frameLine(report,i),
      crop:canvasFrom(pixels,box.w,box.h)
    });
  }
  return rows;
}

function showBox(canvas, base, box, pins = []) {
  const {x,y,w,h} = box;
  const ctx = canvas.getContext('2d');
  const px = canvas.width / Math.max(200,canvas.clientWidth || 540);
  ctx.drawImage(base,0,0);
  ctx.save();
  ctx.fillStyle = 'rgba(10,11,14,.5)';
  ctx.beginPath();
  ctx.rect(0,0,canvas.width,canvas.height);
  ctx.rect(x,y,w,h);
  ctx.fill('evenodd');
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 4*px;
  ctx.strokeRect(x,y,w,h);
  ctx.strokeStyle = '#b52211';
  ctx.lineWidth = 2*px;
  ctx.strokeRect(x,y,w,h);
  const r = 11*px;
  const pinX = pinPositions(pins,canvas.width,r);
  pins.forEach((pin,k) => {
    const point = pin.x+.5, top = pin.y+.5;
    const cx = pinX[k];
    const cy = y > 2.9*r ? y-1.5*r : small(y+h+1.5*r,r+2,canvas.height-r-2);
    ctx.strokeStyle = '#bf1e13';
    ctx.lineWidth = px*1.5;
    ctx.beginPath();
    ctx.moveTo(point,top); ctx.lineTo(cx,cy); ctx.stroke();
    ctx.fillStyle = '#bf1e13';
    ctx.beginPath(); ctx.arc(point,top,3.4*px,0,2*Math.PI); ctx.fill();
    ctx.lineWidth = px;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx,cy,r,0,2*Math.PI); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + (14*px) + 'px ' + DISPLAY_FONT;
    ctx.fillText('ABCD'[k],cx,cy+px);
  });
  ctx.restore();
}

// A single, portable note. All bars have already had covered pixels removed.
function makeCard(report, rows, project) {
  const drawn = !project.mine;
  const [title, explanation] = message(report);
  const width = 1380;
  const {w,h} = report.box;
  const scale = Math.min(1280/w, 480/h);
  const stripH = Math.round(h*scale), stripW = Math.round(w*scale);
  const artWidth = Math.max(1,Math.min(622,Math.round(w*380/h)));
  const artHeight = Math.max(1,Math.round(h*artWidth/w));
  const footer = Math.max(320,artHeight+98);
  const sheet = makeCanvas(width, 158 + rows.length*(stripH+92)+footer);
  const g = sheet.getContext('2d');
  g.fillStyle = '#fffdf5'; g.fillRect(0,0,width,sheet.height);
  const write = (s,x,y,pt,available=1280) => {
    g.fillStyle = INK;
    g.font = '600 ' + pt + 'px ' + DISPLAY_FONT;
    g.fillText(s,x,y,available);
  };
  g.fillStyle = '#ffc91f'; g.fillRect(0,0,width,149);
  write('Afterboard   /   Line check' + (drawn ? '   /   Drawn example' : ''),50,39,26);
  write(title,50,89,42);
  write(explanation,50,127,22);
  rows.forEach(({label,note,crop},index) => {
    const top = 173 + index*(stripH+92);
    write(label + '      ' + note,50,top+32,28);
    const left = (width-stripW)/2;
    g.drawImage(crop,left,top+51,stripW,stripH);
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.strokeRect(left,top+51,stripW,stripH);
  });
  const bottom = sheet.height-footer+24;
  const {x,y} = report.box;
  // There must be no pixels from elsewhere on the board in the file.
  // Copy at 1:1 before scaling. Resampling the whole canvas can bleed.
  const selected = makeCanvas(w,h);
  const context = project.view.latest.getContext('2d');
  selected.getContext('2d').putImageData(context.getImageData(x,y,w,h),0,0);
  g.drawImage(selected,50,bottom+52,artWidth,artHeight);
  releaseCanvas(selected);
  g.strokeStyle = INK;
  g.strokeRect(50,bottom+52,artWidth,artHeight);
  const scaled = report.pins.map(p => ({x:(p.x-x+.5) * artWidth / w - .5}));
  const pinX = pinPositions(scaled,622,16);
  write('Latest view',50,bottom+7,22);
  report.pins.forEach((pin,k) => {
    const cx = pinX[k]+50, cy = bottom+30;
    const sx = 50+(pin.x-x+.5)*artWidth/w, sy = bottom+52+(pin.y-y+.5)*artHeight/h;
    g.fillStyle = g.strokeStyle = '#bc2217';
    g.beginPath(); g.moveTo(cx,cy); g.lineTo(sx,sy); g.stroke();
    g.beginPath(); g.arc(sx,sy,4,0,Math.PI*2); g.fill();
    g.beginPath(); g.arc(cx,cy,15,0,Math.PI*2); g.fill();
    g.fillStyle = '#fff'; g.textAlign='center';
    g.fillText('ABCD'[k],cx,cy+7); g.textAlign='left';
  });
  const notes = [
    'Each pixel comes from the latest clear view.',
    'Stripes mark blocked areas.',
    'Coverage depends on the corners, photo order',
    'and masks. This does not verify the writing.',
    '',
    'Complete views   ' + (report.complete.map(nameOf).join(', ') || 'None'),
    'Minimum photos   ' + (report.cover?.length ?? 'A gap remains')
  ];
  notes.forEach((s,i) => write(s,721,bottom+30+i*33,23,599));
  return sheet;
}

export function setupLine(getProject) {
  const dialog = $('#lineDialog'), canvas = $('#linePicker');
  const story = $('#lineStory'), main = $('#lineMain'), save = $('#lineSave');
  let example, current, first, box, drag, selected, rows = [];
  let request = 0;
  function freeRows() {
    for (const row of rows) releaseCanvas(row.crop);
    rows = [];
    $('#lineRows').replaceChildren();
  }
  function show() {
    selected = inspectLine(current.view.assembly,box);
    const [title,details] = message(selected);
    $('#lineResult').textContent = title;
    $('#lineResult').dataset.state = selected.state;
    $('#lineExplain').textContent = details;
    $('#lineMessage').textContent = '';
    showBox(canvas,current.view.latest,box,selected.pins);
    freeRows();
    rows = evidenceRows(current,selected);
    $('#lineRows').replaceChildren(...rows.map(row => el('li',{},
      el('div',{class:'strip-label'}, el('b',{text:row.label}), el('span',{text:row.note})), row.crop)));
    const unmarked = current.view.frames.flatMap((f,i) => f.masked ? [] : [nameOf(i)]);
    $('#lineUnmarked').hidden = !unmarked.length;
    $('#lineUnmarked').textContent = unmarked.length ?
      'No cover marked on ' + unmarked.join(', ') + '. Any obstruction there counts as visible.' : '';
    const ratio = (n,total) => (100*n/total).toFixed(1) + '%';
    $('#lineCoordinates').textContent = 'Left ' + ratio(box.x,canvas.width) +
      ', top ' + ratio(box.y,canvas.height) + ', width ' + ratio(box.w,canvas.width) +
      ', height ' + ratio(box.h,canvas.height) + '. ' +
      rows.map(r => r.label + ', ' + r.note).join('. ');
    save.disabled = !canExport(current);
  }
  function clearExample() {
    if (example) {
      releaseView(example);
      example.frames.forEach(releaseFrame);
      example = null;
    }
  }
  function init(useStory) {
    drag = null;
    current = useStory ? example : getProject();
    const {size} = current.view;
    main.setAttribute('aria-pressed',String(!useStory));
    story.setAttribute('aria-pressed',String(useStory));
    $('#lineWait').hidden = true;
    $('#lineBody').hidden = false;
    $('#lineThumbs').replaceChildren();
    if (useStory) {
      for (const [i,frame] of current.frames.entries()) {
        const thumb = makeCanvas(400,300);
        thumb.getContext('2d').drawImage(frame.canvas,0,0,400,300);
        $('#lineThumbs').append(el('figure',{},thumb,el('figcaption',{text:nameOf(i)})));
      }
    }
    const ice = !useStory && !current.mine;
    $('#linePrompt').textContent = useStory ?
      'The art show seems to be in A3 at 3 PM. Did either photo show that combination? This is a drawn example.' :
      ice ? 'Check the whole equation in the drawn example. Then try the art show puzzle.' :
      'Choose the part you need to read together. Include both the label and the value.';
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.style.setProperty('--picker-max', Math.round(385*size.width/size.height)+'px');
    first = select(size, useStory ? LINE : ice ? {x:.04,y:.169,w:.78,h:.19} :
      {x:.09,y:.35,w:.82,h:.3});
    box = {...first};
    show();
    dialog.scrollTop = 0;
  }
  new ResizeObserver(() => {
    if (dialog.open && current?.view && !drag && selected && canvas.clientWidth) {
      showBox(canvas,current.view.latest,box,selected.pins);
    }
  }).observe(canvas);
  const close = () => dialog.close();
  $('#checkLine').addEventListener('click', () => {
    if (!getProject()?.view) return;
    dialog.showModal();
    init(false);
  });
  $('#lineClose').addEventListener('click', close);
  dialog.addEventListener('close', () => {
    request++;
    drag = null;
    current = null;
    story.disabled = false;
    freeRows();
    releaseCanvas(canvas);
    clearExample();
    $('#lineThumbs').replaceChildren();
  });
  main.addEventListener('click', () => {
    request++;
    story.disabled = false;
    init(false);
  });
  story.addEventListener('click', async () => {
    if (example) return init(true);
    const ticket = ++request;
    const wait = $('#lineWait');
    story.disabled = true;
    $('#lineBody').hidden = true;
    wait.hidden = false;
    let pending;
    const report = text => { if (ticket === request) wait.textContent = text; };
    try {
      pending = await loadMeeting(report);
      if (ticket !== request) return;
      await buildProject(pending,report);
      if (ticket !== request) return;
      example = pending;
      init(true);
    } catch {
      report('This browser could not draw the example. Select the first board to continue.');
    } finally {
      if (pending && pending !== example) {
        releaseView(pending);
        pending.frames.forEach(releaseFrame);
      }
      if (ticket === request) story.disabled = false;
    }
  });
  $('#lineAll').addEventListener('click', () => {
    box = {x:0,y:0,w:canvas.width,h:canvas.height};
    show();
  });
  $('#lineReset').addEventListener('click', () => {
    box = {...first};
    show();
  });
  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x:small(Math.round((event.clientX-rect.left)*canvas.width/rect.width),0,canvas.width),
      y:small(Math.round((event.clientY-rect.top)*canvas.height/rect.height),0,canvas.height)
    };
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.button || drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId, ...point(e), prior:{...box}};
    save.disabled = true;
  });
  canvas.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const {x,y} = point(e);
    const w = Math.abs(drag.x-x), h = Math.abs(drag.y-y);
    if (w < 4 || h < 4) return;
    box = {x:Math.min(drag.x,x),y:Math.min(drag.y,y),w,h};
    showBox(canvas,current.view.latest,box);
  });
  for (const kind of ['pointerup','pointercancel','lostpointercapture']) {
    canvas.addEventListener(kind, e => {
      if (drag?.id !== e.pointerId || !current) return;
      if (kind !== 'pointerup') box = drag.prior;
      else if (box.x === drag.prior.x && box.y === drag.prior.y &&
        box.w === drag.prior.w && box.h === drag.prior.h) {
        box.x = small(Math.round(drag.x-box.w/2),0,canvas.width-box.w);
        box.y = small(Math.round(drag.y-box.h/2),0,canvas.height-box.h);
      }
      drag = null;
      show();
    });
  }
  canvas.addEventListener('keydown', e => {
    const d = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if (!d || drag || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const dx = 12*d[0], dy = 12*d[1];
    if (e.shiftKey) {
      box.w = small(box.w+dx,4,canvas.width-box.x);
      box.h = small(box.h+dy,4,canvas.height-box.y);
    } else {
      box.x = small(box.x+dx,0,canvas.width-box.w);
      box.y = small(box.y+dy,0,canvas.height-box.h);
    }
    show();
  });
  save.addEventListener('click', async () => {
    if (!canExport(current) || drag) return;
    const ticket = request;
    try {
      const card = makeCard(selected,rows,current);
      await saveCanvas(card,'afterboard-line.png');
      if (ticket===request) $('#lineMessage').textContent = 'Saved the selected area and source strips.';
    } catch {
      if (ticket===request) $('#lineMessage').textContent = 'Could not save the image in this browser.';
    }
  });
}
