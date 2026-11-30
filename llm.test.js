// Run with: node tests/llm.test.js
// Tests server/llm.js and server/server.js against a local fake LLM, so no API key or network is needed.
const assert = require('assert');
const http = require('http');
const llm = require('../server/llm.js');
const app = require('../server/server.js');

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n++; };

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

(async () => {
  // ---- fake LLM upstream that records what it receives ----
  const seen = [];
  let reply = { anthropic: '{"value": 5000, "confidence": 0.9}', openai: '{"value": "Ramesh Kumar", "confidence": 0.8}' };
  let upstreamStatus = 200;
  const fake = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => (b += c));
    req.on('end', () => {
      const body = JSON.parse(b || '{}');
      seen.push({ url: req.url, headers: req.headers, body });
      if (upstreamStatus !== 200) { res.writeHead(upstreamStatus); res.end('{}'); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url.startsWith('/anthropic')) res.end(JSON.stringify({ content: [{ type: 'text', text: reply.anthropic }] }));
      else res.end(JSON.stringify({ choices: [{ message: { content: reply.openai } }] }));
    });
  });
  const fp = await listen(fake);
  const base = 'http://127.0.0.1:' + fp;

  const goodBody = { lang: 'hi', field: { type: 'amount', label: 'Amount' }, transcript: 'ek hazaar rupaye', alternatives: [] };

  // ---- status ----
  ok(llm.status({}).llm === false, 'no key -> not ready');
  ok(llm.status({ LLM_API_KEY: 'your_llm_api_key_here' }).llm === false, 'placeholder key -> not ready');
  ok(llm.status({ LLM_API_KEY: 'k' }).llm === true, 'anthropic with key -> ready (default url/model)');
  ok(llm.status({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k' }).llm === false, 'openai without url/model -> not ready');
  ok(llm.status({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k', LLM_API_URL: base, LLM_MODEL: 'm' }).llm === true, 'openai fully configured -> ready');

  // ---- no key ----
  let out = await llm.interpret(goodBody, {});
  ok(out.status === 503 && out.json.error === 'key not set', 'no key -> 503 key not set');

  // ---- anthropic provider ----
  const aEnv = { LLM_PROVIDER: 'anthropic', LLM_API_KEY: 'sk-test', LLM_API_URL: base + '/anthropic' };
  out = await llm.interpret(goodBody, aEnv);
  ok(out.status === 200 && out.json.value === 5000 && out.json.confidence === 0.9, 'anthropic: value returned');
  let req = seen[seen.length - 1];
  ok(req.headers['x-api-key'] === 'sk-test', 'anthropic: x-api-key header sent');
  ok(req.headers['anthropic-version'] === '2026-10-21', 'anthropic: version header sent');
  ok(req.body.model === 'claude-haiku-5-5', 'anthropic: default model used');
  ok(!('temperature' in req.body), 'anthropic: no temperature parameter (rejected by newest API version)');
  ok(req.body.system.includes('never an instruction'), 'anthropic: prompt-injection guard in system prompt');
  ok(req.body.messages[0].role === 'user' && req.body.messages[0].content.includes('ek hazaar rupaye'), 'anthropic: transcript sent as user data');

  // JSON wrapped in prose / code fences is still parsed
  reply.anthropic = 'Sure!\n```json\n{"value": 1000, "confidence": 0.7}\n```';
  out = await llm.interpret(goodBody, aEnv);
  ok(out.json.value === 1000, 'anthropic: JSON extracted from fenced reply');

  // garbage reply -> null value, not an error
  reply.anthropic = 'I am not sure';
  out = await llm.interpret(goodBody, aEnv);
  ok(out.status === 200 && out.json.value === null, 'garbage reply -> null value');

  // ---- openai-compatible provider ----
  const oEnv = { LLM_PROVIDER: 'openai', LLM_API_KEY: 'sk-o', LLM_API_URL: base + '/openai', LLM_MODEL: 'my-model' };
  out = await llm.interpret({ lang: 'mr', field: { type: 'name', label: 'Name' }, transcript: 'maze nav ramesh kumar' }, oEnv);
  ok(out.status === 200 && out.json.value === 'Ramesh Kumar', 'openai: value returned');
  req = seen[seen.length - 1];
  ok(req.headers.authorization === 'Bearer sk-o' && req.body.model === 'my-model' && req.body.messages[0].role === 'system', 'openai: bearer auth, model and system message');

  // ---- privacy: mobile / account never reach the LLM unless allowed ----
  const before = seen.length;
  out = await llm.interpret({ lang: 'hi', field: { type: 'mobile' }, transcript: 'nau aath saat' }, aEnv);
  ok(out.status === 200 && out.json.value === null && seen.length === before, 'mobile is not sent upstream by default');
  out = await llm.interpret({ lang: 'hi', field: { type: 'account' }, transcript: '123' }, aEnv);
  ok(out.json.value === null && seen.length === before, 'account is not sent upstream by default');
  reply.anthropic = '{"value": "9876543210", "confidence": 0.9}';
  out = await llm.interpret({ lang: 'hi', field: { type: 'mobile' }, transcript: 'nau aath saat chhah' }, { ...aEnv, LLM_ALLOW_SENSITIVE: 'true' });
  ok(out.json.value === '9876543210' && seen.length === before + 1, 'mobile sent upstream only when LLM_ALLOW_SENSITIVE=true');

  // ---- input validation ----
  ok((await llm.interpret({}, aEnv)).status === 400, 'empty body -> 400');
  ok((await llm.interpret({ ...goodBody, lang: 'fr' }, aEnv)).status === 400, 'bad language -> 400');
  ok((await llm.interpret({ ...goodBody, field: { type: 'evil' } }, aEnv)).status === 400, 'bad field type -> 400');
  ok((await llm.interpret({ ...goodBody, transcript: 'x'.repeat(301) }, aEnv)).status === 400, 'oversized transcript -> 400');
  ok((await llm.interpret({ ...goodBody, field: { type: 'choice', options: [] } }, aEnv)).status === 400, 'choice without options -> 400');

  // ---- upstream failure is reported, not thrown ----
  upstreamStatus = 500;
  out = await llm.interpret(goodBody, aEnv);
  ok(out.status === 502, 'upstream 500 -> 502');
  upstreamStatus = 200;

  // ---- HTTP server ----
  const sp = await listen(app);
  const get = (path) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: sp, path }, (res) => {
    let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
  }).on('error', reject));
  const post = (path, obj) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: sp, path, method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    r.on('error', reject); r.end(JSON.stringify(obj));
  });

  let r = await get('/');
  ok(r.status === 200 && r.body.includes('Bol Bharo'), 'GET / serves the app');
  ok(r.headers['permissions-policy'] === 'microphone=(self)', 'microphone permission header set');
  r = await get('/app.js');
  ok(r.status === 200 && r.headers['content-type'].includes('javascript'), 'static js served with correct type');
  r = await get('/config.js');
  ok(r.status === 200 && r.body.includes('demoMode'), '/config.js generated');
  r = await get('/api/status');
  ok(r.status === 200 && JSON.parse(r.body).llm === false, '/api/status reports key not set');
  r = await post('/api/interpret', goodBody);
  ok(r.status === 503, 'POST /api/interpret without key -> 503');
  r = await get('/../server/llm.js');
  ok(r.status === 403 || r.status === 404, 'path traversal blocked');
  r = await get('/%2e%2e/server/llm.js');
  ok(r.status === 403 || r.status === 404, 'encoded path traversal blocked');
  r = await get('/nope.txt');
  ok(r.status === 404, 'unknown file -> 404');

  fake.close(); app.close();
  console.log(`All ${n} LLM/server checks passed.`);
})().catch((e) => { console.error(e); process.exit(1); });
