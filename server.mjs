import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SHORT_NAMES, fetchLocationQueue, normalizeShortName } from './parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3456;
const HOST = process.env.HOST || '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function handleApiQueues(url, res) {
  const rawParam = url.searchParams.get('locations');
  const rawList = rawParam
    ? rawParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : DEFAULT_SHORT_NAMES;

  const unique = [];
  const invalid = [];
  for (const item of rawList) {
    const normalized = normalizeShortName(item);
    if (!normalized) {
      invalid.push(item);
    } else if (!unique.includes(normalized)) {
      unique.push(normalized);
    }
  }

  // Cap batch size defensively to avoid accidental overload
  const limited = unique.slice(0, 12);
  const settled = await Promise.all(
    limited.map(async (shortName) => {
      try {
        const data = await fetchLocationQueue(shortName);
        return { shortName, ok: true, data };
      } catch (err) {
        return {
          shortName,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
          fetchedAt: new Date().toISOString(),
        };
      }
    }),
  );

  for (const bad of invalid) {
    settled.push({
      shortName: bad,
      ok: false,
      error: `Invalid location shortName or URL: "${bad}"`,
      fetchedAt: new Date().toISOString(),
    });
  }

  sendJson(res, 200, {
    fetchedAt: new Date().toISOString(),
    results: settled,
  });
}

async function serveStatic(reqPath, res) {
  const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);

    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'Read-only server: only GET requests are allowed.' });
      return;
    }

    if (url.pathname === '/api/queues') {
      await handleApiQueues(url, res);
      return;
    }

    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (err) {
    sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Unexpected server error',
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Costco Optical live queue viewer running at http://${HOST}:${PORT}`);
});
