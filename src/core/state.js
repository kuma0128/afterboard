// Compare values, including the order. Undo, redo and reset may legitimately
// return new arrays with the same geometry as the last finished board.
export function viewStamp(project) {
  return JSON.stringify([project.aspect, project.frames.map(frame => [
    frame.id, frame.corners.value, frame.cover.value
  ])]);
}

export function canExport(project) {
  return Boolean(project?.view && project.view.stamp === viewStamp(project));
}

export function onBack(project, ready) {
  if (!project.view || canExport(project)) return 'leave';
  if (ready) return 'build';
  return project.mine ? 'draft' : 'finish';
}
