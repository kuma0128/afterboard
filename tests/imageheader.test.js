import assert from 'node:assert/strict';
import test from 'node:test';
import { judgeImage, LIMITS, readImageHeader, workingSize } from '../src/core/imageheader.js';

const text = (value) => [...value].map((char) => char.charCodeAt(0));
const be32 = (value) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];

function png(width, height) {
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0, 0, 0, 13, ...text('IHDR'), ...be32(width), ...be32(height), 8, 6, 0, 0, 0
  ]);
}

function jpeg(width, height) {
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe1, 0, 8, 1, 2, 3, 4, 5, 6, // an application block to step over
    0xff, 0xc4, 0, 4, 0, 0, //             a Huffman table, which is not a frame
    0xff, 0xc2, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, 0, 0, 0, 0, 0, 0
  ]);
}

function webpExtended(width, height) {
  const le24 = (value) => [value & 255, (value >> 8) & 255, (value >> 16) & 255];
  return Uint8Array.from([
    ...text('RIFF'), 0, 0, 0, 0, ...text('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0,
    ...le24(width - 1), ...le24(height - 1)
  ]);
}

test('reads the size of each supported type', () => {
  assert.deepEqual(readImageHeader(png(4032, 3024)), { type: 'png', width: 4032, height: 3024 });
  assert.deepEqual(readImageHeader(jpeg(4032, 3024)), { type: 'jpeg', width: 4032, height: 3024 });
  assert.deepEqual(readImageHeader(webpExtended(1920, 1080)), { type: 'webp', width: 1920, height: 1080 });
});

test('other formats are refused, whatever their name says', () => {
  const samples = ['GIF89a', '<svg xmlns="http://www.w3.org/2000/svg">', '%PDF-1.7', 'BM'];
  for (const sample of samples) {
    const bytes = Uint8Array.from([...text(sample), ...new Array(40).fill(0)]);
    assert.equal(judgeImage(bytes).ok, false, sample);
  }
});

test('empty, cut-off, tiny and oversized photos are refused', () => {
  assert.equal(judgeImage(new Uint8Array(0)).ok, false);
  assert.equal(judgeImage(png(4000, 3000).slice(0, 18)).ok, false);
  assert.equal(judgeImage(jpeg(4000, 3000).slice(0, 14)).ok, false);
  assert.equal(judgeImage(png(200, 200)).ok, false);
  assert.equal(judgeImage(png(30000, 30000)).ok, false);
  assert.equal(judgeImage(png(0, 900)).ok, false);
  assert.equal(judgeImage(png(4000, 3000)).ok, true);
});

test('workingSize shrinks large photos and never enlarges small ones', () => {
  assert.deepEqual(workingSize(4800, 3600), { width: LIMITS.workingSide, height: 1800 });
  assert.deepEqual(workingSize(3000, 4000), { width: 1800, height: LIMITS.workingSide });
  assert.deepEqual(workingSize(800, 600), { width: 800, height: 600 });
});
