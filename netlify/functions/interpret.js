// Netlify Function: POST /api/interpret (see netlify.toml redirects)
const llm = require('../../server/llm');

const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers, body: JSON.stringify({ error: 'POST only' }) };
  if ((event.body || '').length > 4096) return { statusCode: 413, headers, body: JSON.stringify({ error: 'too large' }) };
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch (_) { return { statusCode: 400, headers, body: JSON.stringify({ error: 'bad json' }) }; }
  const out = await llm.interpret(body, process.env);
  return { statusCode: out.status, headers, body: JSON.stringify(out.json) };
};
