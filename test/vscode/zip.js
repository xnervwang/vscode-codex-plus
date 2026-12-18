// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* Reads the entries of a zip file (a .vsix) without unpacking it to disk: entries(file) gives name -> () => Buffer. */
const fs = require('fs');
const zlib = require('zlib');

function entries(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const read = (at, n) => { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); return b; };
  const tailLen = Math.min(size, 22 + 0xffff + 20);
  const tail = read(size - tailLen, tailLen);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new Error(`${file} has no zip directory`);
  let count = tail.readUInt16LE(at + 10), cdSize = tail.readUInt32LE(at + 12), cdOffset = tail.readUInt32LE(at + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) {
    const z = read(Number(tail.readBigUInt64LE(at - 20 + 8)), 56);
    count = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOffset = Number(z.readBigUInt64LE(48));
  }
  const cd = read(cdOffset, cdSize);
  const out = new Map();
  for (let p = 0, i = 0; i < count; i++) {
    const method = cd.readUInt16LE(p + 10);
    let comp = cd.readUInt32LE(p + 20), full = cd.readUInt32LE(p + 24), offset = cd.readUInt32LE(p + 42);
    const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
    for (let e = 0; e + 4 <= extra.length;) {
      const tag = extra.readUInt16LE(e), len = extra.readUInt16LE(e + 2);
      if (tag === 1) {
        let q = e + 4;
        if (full === 0xffffffff) { full = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (comp === 0xffffffff) { comp = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(extra.readBigUInt64LE(q)); q += 8; }
      }
      e += 4 + len;
    }
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    out.set(name, () => {
      const head = read(offset, 30);
      const data = read(offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), comp);
      return method === 0 ? data : zlib.inflateRawSync(data);
    });
  }
  return { entries: out, close: () => fs.closeSync(fd) };
}

module.exports = { entries };
