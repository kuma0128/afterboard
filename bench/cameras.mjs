// Synthetic camera experiment for source selection and change detection.
// No browser, OCR, real photos or example artwork. Run: node bench/cameras.mjs
import {assemble, straighten} from '../src/core/pipeline.js';
import {inspectLine} from '../src/core/line.js';

const size = {width:432,height:256};
const W = size.width, H = size.height;
const line = {x:86,y:69,w:260,h:118};
const holdout = process.argv.includes('--holdout');
const count = holdout ? 32 : 16;
const baseSeed = holdout ? 299771993 : 78113;
const output = [];

function rng(seed) {
  let value = seed;
  return () => (value = (Math.imul(value,1664525)+1013904223)>>>0)/4294967296;
}

// Different camera math from the app. The scene is just three test marks.
// Analytically invert a shifted, sheared and tilted pinhole projection.
function camera(seed, plus, options, blocked) {
  const next = rng(seed);
  const swing = range => (2*next()-1)*range;
  const width = 600, height = 390;
  const gain = 1+swing(holdout ? .125 : .08), tilt = swing(holdout ? .365 : .32), s = .98+swing(.035);
  const a = swing(.115), b = swing(.07);
  const corners = [[0,0],[W,0],[W,H],[0,H]].map(([x,y]) => {
    const u = x-W/2, v = y-H/2, mag = s/(1+tilt*u/W);
    return [width/2+(u+a*v)*mag+swing(options.error),
      height/2+(v+b*u)*mag+swing(options.error)];
  });
  const data = new Uint8ClampedArray(width*height*4);
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const xm = (x+.5-width/2)/s, ym = (y+.5-height/2)/s;
    const u = (xm-a*ym)/(1-a*b-tilt*(xm-a*ym)/W);
    const v = (ym-b*xm)*(1+tilt*u/W)/(1-a*b);
    const d = Math.abs(u), e = Math.abs(v);
    const span = holdout ? 34 : 40;
    const marker = (d < span && e < options.weight) || (plus && d < options.weight && e < span);
    const control = Math.abs(d-92)<6 && e<33;
    const board = 222 + .044*u + .08*v;
    const t = (marker ? board * (1-options.contrast) : control ? 30 : board)*gain + swing(holdout ? 14 : 9);
    const p = (y*width+x)*4;
    data[p]=t; data[p+1]=t+3; data[p+2]=t+6; data[p+3]=255;
  }
  const aligned = straighten({width,height,data},corners,size);
  const mask = new Uint8Array(W*H);
  if (blocked) {
    for (let y=60;y<196;y++) mask.fill(1,y*W+156,y*W+276);
  }
  return {...aligned, mask};
}

// Measure the vertical arm independently. Sample away from the horizontal bar.
// Latest and majority images pass the same readability threshold.
function plusArm(data, contrast) {
  let seen=0;
  for (let y=H/2-31; y<H/2-15; y++) {
    let darkest=255;
    for (let x=W/2-18; x<=W/2+18; x++) {
      darkest = Math.min(darkest,data[(y*W+x)*4]);
    }
    if (darkest < 222*(1-contrast*.5)) seen++;
  }
  return seen >= 8;
}

function run(name, options) {
  const row = {name, n:count, flagNearSign:0, anyFlag:0, recheck:0, latestMinus:0, voteMinus:0,
    current:0, earlier:0, missing:0, split:0};
  for (let i=0;i<count;i++) {
    const layers = [0,1,2].map(k => camera(baseSeed+i*199+k*4129,
      k!==2 || options.fixed,options,options.hidden==='all' || (options.hidden==='last' && k===2)));
    const result = assemble(layers,size);
    const report = inspectLine(result,line);
    row[report.state]++;
    if (result.comparison.drift || result.comparison.crowded) row.recheck++;
    if (result.comparison.findings.length) row.anyFlag++;
    if (result.comparison.findings.some(({box}) =>
      box.x<=W/2+12 && box.x+box.w>=W/2-12 && box.y<H/2+45 && box.y+box.h>H/2-45)) {
      row.flagNearSign++;
    }
    if (report.state==='missing') {
      row.latestMinus=row.voteMinus=null;
    } else {
      if (!plusArm(result.latestPixels,options.contrast)) row.latestMinus++;
      if (!plusArm(result.majorityPixels,options.contrast)) row.voteMinus++;
    }
  }
  output.push(row);
}
const base = holdout ? {error:3,contrast:.74,weight:5} : {error:2,contrast:.85,weight:6};
run('Edited',base);
run('Unchanged',{...base,fixed:true});
run('Edited, fine and pale',{...base,contrast:holdout ? .28 : .30,weight:1.5});
run('Unchanged, large corner errors',{...base,fixed:true,error:holdout ? 17 : 20});
run('Edited, last view blocked',{...base,hidden:'last'});
run('Edited, all blocked',{...base,hidden:'all'});
console.log(JSON.stringify(output,null,2));
