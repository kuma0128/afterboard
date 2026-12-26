import {test} from 'node:test';
import assert from 'node:assert/strict';
import {History} from '../src/core/history.js';
import {canExport, onBack, viewStamp} from '../src/core/state.js';
import {pinPositions} from '../src/core/line.js';
import {composeExport} from '../src/ui/exporter.js';

const corners = [[0,0],[400,0],[400,245],[0,245]];
function built() {
  const frames = [1,2,3].map(id => ({
    id, corners:new History([...corners]), cover:new History([])
  }));
  const project = {frames, mine:true, aspect:'auto'};
  project.view = {stamp:viewStamp(project)};
  return project;
}

test('editing a mask forces a rebuild before saving or showing the board', () => {
  const p = built();
  assert.ok(canExport(p));
  const mask = p.frames[1].cover;
  const stroke = {kind:'stroke',radius:.12,points:[[.5,.4]]};
  mask.push([stroke]);
  assert.equal(canExport(p),false);
  assert.equal(onBack(p,true),'build');
  assert.throws(()=>composeExport(p),/Rebuild/);
  mask.undo();
  assert.ok(canExport(p));
  mask.redo();
  assert.equal(canExport(p),false);
  mask.push([]);
  assert.ok(canExport(p));
  assert.equal(onBack(p,true),'leave');
});

test('return from unfinished corners never reopens a stale board', () => {
  const p = built();
  p.frames[0].corners.push(corners.slice(0,3));
  assert.equal(onBack(p,false),'draft');
  p.mine=false;
  assert.equal(onBack(p,false),'finish');
  assert.equal(canExport(p),false);
  p.frames[0].corners.undo();
  assert.equal(onBack(p,true),'leave');
});

test('changing aspect, order or frame count invalidates the export', () => {
  const p = built();
  p.aspect=1.5;
  assert.equal(canExport(p),false);
  p.aspect='auto';
  p.frames.reverse();
  assert.equal(canExport(p),false);
  p.frames.reverse();
  assert.ok(canExport(p));
  p.frames.pop();
  assert.equal(canExport(p),false);
  p.view=null;
  assert.equal(onBack(p,false),'leave');
  assert.equal(canExport(p),false);
  assert.equal(canExport(null),false);
});

test('four coincident pin columns still have four separate labels', () => {
  for (const width of [180,350,1440]) for (const x of [0,width/2,width-1]) {
    const r = 11*width/200;
    const ticks = pinPositions(Array(4).fill({x}),width,r);
    for (let i=0;i<ticks.length;i++) {
      assert.ok(ticks[i]>=r && ticks[i]<=width-r);
      assert.ok(!i || ticks[i]-ticks[i-1] > 2*r);
    }
  }
});
