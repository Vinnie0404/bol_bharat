'use strict';
/* Tiny dependency-free server: serves the static app and the two LLM endpoints.
   Run: node server/server.js   (PORT defaults to 3000)  */
const http = require('http');
const fs = require('fs');
const path = require('path');
const llm = require('./llm');

const ROOT = path.resolve(__dirname, '..', 'app');
const PORT = Number(process.env.PORT) || 3000;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

// Very small in-memory rate limit so a public demo cannot burn the API key: 40 LLM calls / minute / IP.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now); hits.set(ip, arr);
  return arr.length > 40;
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'microphone=(self)',
    ...headers,
  });
  res.end(body);
}
const sendJSON = (res, code, obj) => send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/api/status' && req.method === 'GET') return sendJSON(res, 200, llm.status(process.env));

    if (url.pathname === '/api/interpret') {
      if (req.method !== 'POST') return sendJSON(res, 405, { error: 'POST only' });
      if (limited(req.socket.remoteAddress || 'x')) return sendJSON(res, 429, { error: 'slow down' });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (_) { return sendJSON(res, 400, { error: 'bad json' }); }
      const out = await llm.interpret(body, process.env);
      return sendJSON(res, out.status, out.json);
    }

    if (url.pathname === '/config.js') {
      const demo = ['true', '1', 'yes'].includes(String(process.env.APP_DEMO_MODE || '').toLowerCase());
      return send(res, 200, `window.APP_CONFIG = { demoMode: ${demo} };\n`, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(ROOT, '.' + rel);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found');
      const ext = path.extname(file).toLowerCase();
      send(res, 200, req.method === 'HEAD' ? '' : data, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': path.basename(file) === 'sw.js' ? 'no-cache' : 'public, max-age=300',
      });
    });
  } catch (e) {
    sendJSON(res, 500, { error: 'server error' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    const s = llm.status(process.env);
    console.log(`Bol Bharo running on http://localhost:${PORT}  (LLM: ${s.llm ? 'ready, provider=' + s.provider : 'key not set'})`);
  });
}
module.exports = server;
