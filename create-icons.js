/**
 * create-icons.js — Generates icon PNGs using zero npm dependencies.
 * Uses a pure-JS PNG encoder (deflate store-only).
 *
 * Run: node create-icons.js
 */

'use strict';

const fs   = require('fs');
const path = require('path');

// ─── CRC-32 table (must be defined first) ────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ─── DEFLATE store-only encoder ───────────────────────────────────────────────
function deflateStore(data) {
  const BSIZE = 65535;
  const blocks = [];
  let offset = 0;
  while (offset < data.length) {
    const end   = Math.min(offset + BSIZE, data.length);
    const block = data.subarray(offset, end);
    const last  = (end >= data.length) ? 1 : 0;
    const blen  = block.length;
    blocks.push(
      last,
      blen & 0xFF,        (blen >>> 8) & 0xFF,
      (~blen & 0xFF),     ((~blen >>> 8) & 0xFF),
      ...block
    );
    offset = end;
  }
  // Adler-32 checksum
  let s1 = 1, s2 = 0;
  for (let i = 0; i < data.length; i++) {
    s1 = (s1 + data[i]) % 65521;
    s2 = (s2 + s1)      % 65521;
  }
  const adler = (s2 << 16) | s1;
  return new Uint8Array([
    0x78, 0x01,  // zlib header (deflate, no dict)
    ...blocks,
    (adler >>> 24) & 0xFF, (adler >>> 16) & 0xFF, (adler >>> 8) & 0xFF, adler & 0xFF,
  ]);
}

// ─── PNG chunk builder ────────────────────────────────────────────────────────
function pngChunk(type, data) {
  const typeBytes = [...type].map(c => c.charCodeAt(0));
  const len = data.length;
  const crcInput = new Uint8Array(4 + data.length);
  typeBytes.forEach((b, i) => { crcInput[i] = b; });
  data.forEach((b, i)    => { crcInput[4 + i] = b; });
  const crcVal = crc32(crcInput);
  return [
    (len >>> 24) & 0xFF, (len >>> 16) & 0xFF, (len >>> 8) & 0xFF, len & 0xFF,
    ...typeBytes,
    ...data,
    (crcVal >>> 24) & 0xFF, (crcVal >>> 16) & 0xFF, (crcVal >>> 8) & 0xFF, crcVal & 0xFF,
  ];
}

// ─── Full PNG encoder ─────────────────────────────────────────────────────────
function encodePNG(rgba, w, h) {
  const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

  const ihdrData = [
    (w >>> 24) & 0xFF, (w >>> 16) & 0xFF, (w >>> 8) & 0xFF, w & 0xFF,
    (h >>> 24) & 0xFF, (h >>> 16) & 0xFF, (h >>> 8) & 0xFF, h & 0xFF,
    8, 6, 0, 0, 0,  // 8-bit RGBA
  ];

  // Scanlines with filter byte 0 (None)
  const scanlines = [];
  for (let y = 0; y < h; y++) {
    scanlines.push(0);  // filter=None
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      scanlines.push(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
    }
  }

  const deflated = deflateStore(new Uint8Array(scanlines));

  const out = new Uint8Array([
    ...SIG,
    ...pngChunk('IHDR', ihdrData),
    ...pngChunk('IDAT', [...deflated]),
    ...pngChunk('IEND', []),
  ]);
  return Buffer.from(out);
}

// ─── Draw the icon ────────────────────────────────────────────────────────────
function generatePNG(size) {
  const pixels = new Uint8Array(size * size * 4);

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const i = (y * size + x) * 4;
    pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; pixels[i + 3] = a;
  }

  // Background: #0d0d0f → 13,13,15
  for (let i = 0; i < size * size * 4; i += 4) {
    pixels[i] = 13; pixels[i+1] = 13; pixels[i+2] = 15; pixels[i+3] = 255;
  }

  // Rounded-rect background using alpha (simulate with solid fill + transparent corners)
  const corner = Math.round(size * 0.18);
  for (let y = 0; y < corner; y++) {
    for (let x = 0; x < corner; x++) {
      const dx = corner - x - 0.5, dy = corner - y - 0.5;
      if (dx * dx + dy * dy > corner * corner) {
        setPixel(x, y,               13,13,15,0);
        setPixel(size-1-x, y,        13,13,15,0);
        setPixel(x, size-1-y,        13,13,15,0);
        setPixel(size-1-x, size-1-y, 13,13,15,0);
      }
    }
  }

  // Stroke the overlapping desktop and phone outlines in logo coordinates.
  function distance(x,y,cx,cy,w,h,r) {
    const a = Math.abs(x-cx)-w/2+r, b = Math.abs(y-cy)-h/2+r;
    return Math.hypot(Math.max(0,a),Math.max(0,b))+Math.min(0,Math.max(a,b))-r;
  }
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    let count=0;
    for (let i=0;i<4;i++) for(let j=0;j<4;j++) {
      const u=(x+(i+.5)/4)*36/size-2, v=(y+(j+.5)/4)*36/size-2;
      const phone=distance(u,v,23.5,20.5,13,17,3);
      const desktop=distance(u,v,14.5,14,25,18,4);
      if (Math.abs(phone)<1.5 || (phone>0 && Math.abs(desktop)<1.5)) count++;
    }
    const t=count/16;
    if (t) setPixel(x,y,13+t*242,13+t*106,15+t*80);
  }

  return encodePNG(pixels, size, size);
}

// ─── Write files ──────────────────────────────────────────────────────────────
const OUT = path.join(__dirname, 'icons');
fs.mkdirSync(OUT, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const buf     = generatePNG(size);
  const outPath = path.join(OUT, `${size}.png`);
  fs.writeFileSync(outPath, buf);
  console.log(`✓ icons/${size}.png  (${buf.length} bytes)`);
}
console.log('\nDone! All 4 icons written to icons/');
