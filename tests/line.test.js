import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectLine, cutEvidence} from '../src/core/line.js';
import {rasterizeMask} from '../src/core/mask.js';
import {MEETING, NOTICE} from '../src/example/meeting.js';
import {maskOps} from '../src/example/geometry.js';
import {hatchTone} from '../src/core/reconstruct.js';

function instance(masks, n = 4) {
  const visible = Array.from({length:n},(_,i) => Uint8Array.from(masks,m => (m >> i)&1));
  const size = {width:masks.length,height:1};
  return {visible,size};
}
const check = (masks,n) => inspectLine(instance(masks,n),{x:0,y:0,w:masks.length,h:1});
const pop = i => i.toString(2).split('1').length-1;

test('classifies exact current, earlier, split and missing boxes', () => {
  assert.equal(check([7,6,4,5],3).state,'current');
  const older = check([3,7,2,6],3);
  assert.equal(older.state,'earlier');
  assert.deepEqual(older.cover,[1]);
  assert.deepEqual(older.used,[0,2,2]);
  assert.deepEqual(older.complete,[1]);
  assert.equal(check([3,4,1],3).state,'split');
  assert.equal(check([0,4,0,1],3).missing,2);
  assert.deepEqual(check([0,4,0,1],3).cover,null);
});

test('three pairwise overlaps need a three-point counterexample', () => {
  const report = check([3,5,6],3);
  assert.equal(report.cover.length,2);
  assert.equal(report.pins.length,3);
  assert.deepEqual(report.pins.map(p=>p.frames),[[0,1],[0,2],[1,2]]);
});

test('65,536 distinct four-point patterns agree with independent subset enumeration', () => {
  // Each point can be seen by 0 to 4 of the 4 photos. Test every pattern.
  for (let k = 0; k < 65536; k++) {
    const masks = [k&15,(k>>4)&15,(k>>8)&15,k>>12];
    const report = check(masks);
    let minFrames = Infinity, minPoints = Infinity;
    for (let set = 1; set <= 15; set++) {
      if (masks.every(m => m & set)) minFrames = Math.min(minFrames,pop(set));
      let together = 15;
      for (let p = 0; p < 4; p++) if (set & (1<<p)) together &= masks[p];
      if (!together) minPoints = Math.min(minPoints,pop(set));
    }
    assert.equal(report.cover?.length ?? Infinity,minFrames);
    assert.equal(report.pins.length || Infinity,minPoints);
    if (report.cover) {
      assert.ok(masks.every(m => report.cover.some(i=>m & (1<<i))));
    }
    if (report.pins.length) {
      let inAll = 15;
      for (const pin of report.pins) {
        assert.equal(pin.y,0);
        const source = masks[pin.x];
        assert.equal(pin.frames.reduce((a,f) => a | (1<<f),0),source);
        inAll &= source;
      }
      assert.equal(inAll,0);
    }
    const fullSet = masks[0]&masks[1]&masks[2]&masks[3];
    assert.equal(report.complete.length,pop(fullSet));
    assert.equal(report.state,masks.includes(0) ? 'missing' : !fullSet ? 'split' :
      (fullSet & 8) ? 'current' : 'earlier');
    assert.equal(report.used.reduce((a,v)=>a+v,0)+report.missing,4);
  }
});

test('a point nearest the center must actually have the reported visibility', () => {
  const r = check([1,1,2,2,2,1,1],2);
  assert.ok(r.pins[0].x < 2);
  assert.equal(r.pins[1].x,3);
});

test('the art show composite contains a combination that was never posted', () => {
  const size = {width:1440,height:900};
  const visible = MEETING.map(s=>rasterizeMask(maskOps(s),1440,900).map(m=>1-m));
  const r = inspectLine({size,visible},{x:130,y:347,w:1181,h:221});
  assert.equal(r.area,261001);
  assert.equal(r.state,'split');
  assert.equal(r.missing,0);
  assert.deepEqual(r.cover,[0,1]);
  assert.deepEqual(r.pins.map(p=>p.frames),[[1],[0]]);
  for (const [f,x0,x1] of [[1,260,565],[0,955,1425]]) {
    for (let y=403; y<624; y++) for (let x=x0;x<=x1;x++) {
      const index = Math.floor(y*.9)*size.width+Math.floor(x*.9);
      assert.equal(visible[f][index],1);
      assert.equal(visible[1-f][index],0);
    }
  }
  assert.ok(!NOTICE.some(n=>n.room===NOTICE[1].room && n.time===NOTICE[0].time));
});

test('unseen RGB, alpha and out-of-box pixels cannot affect a strip', () => {
  const size={width:7,height:4}, box={x:2,y:1,w:4,h:2};
  const visibility = Uint8Array.from({length:28},(_,i)=>i%2);
  const a = Uint8ClampedArray.from({length:112},(_,i) => i+14);
  const b = a.map((v,i) => visibility[i>>2] && i%4!==3 ? v : 255-v);
  const crop = cutEvidence(a,visibility,size,box);
  assert.equal(crop.length,32);
  assert.deepEqual(crop,cutEvidence(b,visibility,size,box));
  assert.deepEqual([...crop.slice(0,8)],[50,51,52,255,...Array(3).fill(hatchTone(3,1)),255]);
  for (let i=3;i<crop.length;i+=4) assert.equal(crop[i],255);
  assert.throws(()=>cutEvidence(a,visibility,size,{...box,x:7}));
  assert.throws(()=>inspectLine(instance([1,2]),{x:0,y:0,w:1.3,h:1}));
  assert.throws(()=>inspectLine(instance([1,2]),{x:0,y:0,w:0,h:1}));
});
