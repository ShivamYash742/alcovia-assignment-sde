import { createServer } from 'node:http';
import { tools } from './catalog.js';
import { invalid, ToolError } from './errors.js';
import { ToolService } from './service.js';

const status = { invalid_request: 400, forbidden: 403, not_found: 404, needs_clarification: 422 };

async function readBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) invalid('The request body is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    invalid('Send a valid JSON request body.');
  }
}

function send(res, code, body) {
  const json = JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
  });
  res.end(json);
}

export function createApp(service = new ToolService()) {
  return createServer(async (req, res) => {
    try {
      const path = req.url.split('?')[0];
      if (req.method === 'GET' && path === '/tools') return send(res, 200, tools);
      if (req.method === 'POST' && path === '/reset') {
        service.reset();
        return send(res, 200, { ok: true, data: {} });
      }
      if (req.method !== 'POST' || !path.startsWith('/tools/')) {
        throw new ToolError('not_found', 'Unknown endpoint. See GET /tools.');
      }
      const name = path.slice('/tools/'.length);
      const data = service.call(name, await readBody(req));
      send(res, 200, { ok: true, data });
    } catch (error) {
      if (error instanceof ToolError) {
        const { code, message } = error;
        return send(res, status[code], { ok: false, error: { code, message } });
      }
      console.error('Tool request failed', error.code ?? error.name);
      send(res, 500, {
        ok: false, error: { code: 'invalid_request', message: 'Could not process the request.' },
      });
    }
  });
}
