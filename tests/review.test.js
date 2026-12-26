import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approveCover, buildProject, createFrame, createProject,
  needsReview, pendingCover, projectSize} from '../src/ui/project.js';

function example() {
  const frames = [0, 1, 2].map(() => createFrame({width:800,height:500},{
    corners:[[20,20],[780,20],[780,400],[20,400]],
    ops:[{kind:'stroke',points:[[.5,.45]],radius:.04}]
  }));
  return createProject({mine:false, frames, aspect:2});
}

test('resizing requires a separate decision for every existing cover', async () => {
  const p = example();
  assert.equal(pendingCover(p), -1);
  p.aspect = 4/3;
  await assert.rejects(buildProject(p), /Check the cover/);
  for (const [i,f] of p.frames.entries()) {
    assert.equal(pendingCover(p), i);
    approveCover(f,projectSize(p));
  }
  assert.equal(pendingCover(p), -1);
});

test('fixed shape only invalidates the one adjusted frame, even if reordered', () => {
  const p = example();
  const f = p.frames[2];
  f.corners.push([[21,15],...f.corners.value.slice(1)]);
  assert.equal(pendingCover(p), 2);
  p.frames.reverse();
  assert.equal(pendingCover(p), 0);
  f.corners.undo();
  assert.equal(pendingCover(p), -1);
  f.corners.redo();
  assert.equal(pendingCover(p), 0);
});

test('a new stroke never vouches for a displaced one, even after reset and undo', () => {
  const p = example();
  const f = p.frames[0];
  p.aspect = 1.6;
  const size = projectSize(p);
  const op = {kind:'stroke',points:[[.6,.5]],radius:.035};
  approveCover(f,size,[op]);
  f.cover.push([...f.cover.value,op]);
  assert.ok(needsReview(f,size));
  f.cover.push([]);
  assert.ok(!needsReview(f,size));
  f.cover.undo();
  assert.ok(needsReview(f,size));
  approveCover(f,size);
  assert.ok(!needsReview(f,size));
  f.cover.undo();
  p.aspect = 2;
  assert.ok(needsReview(f,projectSize(p)));
});

test('unmarked frames need no review, even after an automatic size change', () => {
  const p = example();
  p.frames.forEach(f => f.cover.push([]));
  p.aspect = 'auto';
  assert.equal(pendingCover(p), -1);
  p.frames[0].cover.undo();
  assert.ok(needsReview(p.frames[0],{width:1440,height:900}));
});
