import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';

test('worker /api/health returns 200 JSON', async () => {
  const res = await worker.fetch(new Request('https://example.workers.dev/api/health'), {}, {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(typeof body.time, 'string');
});

test('worker rejects non-GET requests on /api/* with 405', async () => {
  const res = await worker.fetch(
    new Request('https://example.workers.dev/api/queues', { method: 'POST' }),
    {},
    {},
  );
  assert.equal(res.status, 405);
});

test('worker delegates non-API requests to ASSETS binding', async () => {
  let seenPath = null;
  const env = {
    ASSETS: {
      async fetch(req) {
        seenPath = new URL(req.url).pathname;
        return new Response('<html>ok</html>', {
          headers: { 'Content-Type': 'text/html' },
        });
      },
    },
  };

  const res = await worker.fetch(new Request('https://example.workers.dev/'), env, {});
  assert.equal(res.status, 200);
  assert.equal(seenPath, '/');
  assert.equal(await res.text(), '<html>ok</html>');
});
