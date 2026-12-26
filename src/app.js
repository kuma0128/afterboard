// Wires the pages together and holds the two projects: the example and the user's own.

import { canExport } from './core/state.js';
import { loadExample } from './example/index.js';
import { createBench } from './ui/bench.js';
import { $ } from './ui/dom.js';
import { saveBoard } from './ui/exporter.js';
import { buildProject, createProject, releaseFrame, releaseView } from './ui/project.js';
import { setupLine } from './ui/line.js';
import { createSheet } from './ui/sheet.js';

const live = $('#live');
const ownBtn = $('#ownBtn');
const saveBtn = $('#saveBtn');
const swapBtn = $('#swapBtn');
$('#bootNote').remove();

const announce = (text) => { live.textContent = text; };

let example = null;
let replacing = false;
let saving = false;
const mine = createProject({ mine: true });

const sheet = createSheet({
  announce,
  onEditFrame: (index) => openBench(sheet.project, { step: 'corners', index })
});
setupLine(() => canExport(sheet.project) && !replacing ? sheet.project : null);
const bench = createBench({
  announce,
  onClose: showSheet,
  onBuild: async (project) => {
    await buildProject(project, announce);
    showSheet(project);
  },
  onReset: () => startExample(true)
});

function openBench(project, options) {
  sheet.root.hidden = true;
  bench.open(project, options);
  window.scrollTo(0, 0);
}

// Shows a finished project. Without one, falls back to whatever is still built.
function showSheet(project) {
  $('#lineDialog').close();
  const next = canExport(project) ? project : canExport(sheet.project) ? sheet.project : example;
  bench.close();
  sheet.root.hidden = false;
  window.scrollTo(0, 0);
  if (next?.view) sheet.show(next);
  syncBar();
  $('#board').focus({ preventScroll: true });
}

function syncBar() {
  const shown = sheet.project;
  const available = !replacing && canExport(shown);
  saveBtn.disabled = saving || !available;
  $('#checkLine').disabled = !available;
  ownBtn.textContent = mine.frames.length ? 'Edit my photos' : 'Use my photos';
  swapBtn.hidden = !(canExport(mine) && canExport(example));
  swapBtn.textContent = shown === mine ? 'See the example' : 'See my board';
}

ownBtn.addEventListener('click', () => openBench(mine, { step: mine.view ? 'corners' : 'photos' }));
swapBtn.addEventListener('click', () => showSheet(sheet.project === mine ? example : mine));
saveBtn.addEventListener('click', async () => {
  if (!canExport(sheet.project) || saving || replacing) return;
  saving = true;
  saveBtn.disabled = true;
  try {
    await saveBoard(sheet.project);
    announce('Image saved');
  } catch (error) {
    sheet.setBusy(error.message);
    setTimeout(() => sheet.setBusy(''), 4000);
  } finally {
    saving = false;
    syncBar();
  }
});

// A photo dropped outside the drop area must not replace the page.
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => event.preventDefault());
}
window.addEventListener('beforeunload', (event) => {
  if (mine.frames.length) event.preventDefault();
});

async function startExample(reset = false) {
  replacing = true;
  $('#lineDialog').close();
  syncBar();
  try {
    const old = example;
    const fresh = await loadExample((text) => sheet.setBusy(text));
    await buildProject(fresh, (text) => sheet.setBusy(text));
    example = fresh;
    // Leave the page alone if the user has moved on to their own board.
    if (reset) showSheet(example);
    else if (!sheet.root.hidden && sheet.project !== mine) sheet.show(example);
    if (old && sheet.project !== old) {
      releaseView(old);
      old.frames.forEach(releaseFrame);
    }
  } catch (error) {
    if (reset) throw new Error('Could not redraw the example. Your edits are still here.');
    console.error(error);
    sheet.setBusy('The example could not be drawn in this browser. Your own photos may still work.');
  } finally {
    replacing = false;
    syncBar();
  }
}

startExample();
