// Netlify Function: GET /api/status
const llm = require('../../server/llm');

exports.handler = async () => ({
  statusCode: 200,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(llm.status(process.env)),
});
