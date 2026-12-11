// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A stand-in for the Marketplace on loopback, for the window test of Codex's updates managed by Codex Plus
 * (src/update-hold.js), which the extension host is pointed at with CODEX_PLUS_GALLERY_URL. Its extension query
 * answers with one version of openai.chatgpt, built for the platform of the Codex installed in the test's extensions
 * folder, and its package is a zip of Codex's three patched files that none of the patches fit. The package is served
 * by byte range, as the Marketplace's CDN serves it. Every request is recorded in `seen`.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');

const VERSION = '99.0.0';

/* A zip of [name, text] entries, deflated. */
function zipOf(entries) {
  const locals = [], centrals = [];
  let at = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), n = Buffer.from(name);
    const crc = typeof zlib.crc32 === 'function' ? zlib.crc32(raw) >>> 0 : 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    locals.push(lh, n, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(at, 42);
    centrals.push(ch, n);
    at += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/* The platform VS Code recorded for the Codex installed in `exts`, or '' when it recorded none. */
function codexPlatform(exts) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8'));
    const e = list.find((x) => x && x.identifier && x.identifier.id === 'openai.chatgpt');
    return (e && e.metadata && e.metadata.targetPlatform) || '';
  } catch (_) { return ''; }
}

/* Starts the stand-in. Returns { url, VERSION, size, seen, close }; `url` is the extension query's. */
async function start({ exts }) {
  const pkg = zipOf([['extension/package.json', '{"name":"chatgpt","version":"99.0.0"}'],
    ['extension/out/extension.js', 'exports.activate = () => {};\n'], ['extension/webview/index.html', '<html><body></body></html>\n']]);
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const range = req.headers.range || '';
      seen.push({ method: req.method, url: req.url, range });
      const base = `http://127.0.0.1:${server.address().port}`;
      if (req.method === 'POST' && req.url.startsWith('/_apis/public/gallery/extensionquery')) {
        const platform = codexPlatform(exts);
        const version = { version: VERSION, ...(platform ? { targetPlatform: platform } : {}),
          properties: [{ key: 'Microsoft.VisualStudio.Code.Engine', value: '^1.90.0' }],
          files: [{ assetType: 'Microsoft.VisualStudio.Services.VSIXPackage', source: `${base}/codex.vsix` }] };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: [{ extensions: [{ extensionName: 'chatgpt', publisher: { publisherName: 'openai' }, versions: [version] }] }] }));
        return;
      }
      if (req.method === 'GET' && req.url === '/codex.vsix') {
        let m = /^bytes=-(\d+)$/.exec(range), s = 0, e = pkg.length - 1;
        if (m) s = Math.max(0, pkg.length - Number(m[1]));
        else if ((m = /^bytes=(\d+)-(\d+)$/.exec(range))) { s = Number(m[1]); e = Math.min(Number(m[2]), pkg.length - 1); }
        else { res.writeHead(200, { 'Content-Length': pkg.length }); res.end(pkg); return; }
        res.writeHead(206, { 'Content-Range': `bytes ${s}-${e}/${pkg.length}`, 'Content-Length': e - s + 1 });
        res.end(pkg.subarray(s, e + 1));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}/_apis/public/gallery/extensionquery`;
  return { url, VERSION, size: pkg.length, seen, close: () => new Promise((done) => server.close(() => done())) };
}

module.exports = { start, VERSION };
