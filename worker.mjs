import { DEFAULT_SHORT_NAMES, fetchLocationQueue, normalizeShortName } from './parser.mjs';

const LOCATION_CACHE_TTL_SECONDS = 60;
const MAX_LOCATIONS_PER_REQUEST = 12;

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function fetchLocationCached(shortName, requestUrl, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = cache
    ? new Request(`${new URL(requestUrl).origin}/__cache/location/${encodeURIComponent(shortName)}`, {
        method: 'GET',
      })
    : null;

  if (cache && cacheKey) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached.json();
    }
  }

  const data = await fetchLocationQueue(shortName);

  if (cache && cacheKey) {
    const cacheResp = new Response(JSON.stringify(data), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${LOCATION_CACHE_TTL_SECONDS}`,
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cache.put(cacheKey, cacheResp));
    } else {
      await cache.put(cacheKey, cacheResp);
    }
  }

  return data;
}

async function handleApiQueues(request, url, ctx) {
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

  const limited = unique.slice(0, MAX_LOCATIONS_PER_REQUEST);
  const settled = await Promise.all(
    limited.map(async (shortName) => {
      try {
        const data = await fetchLocationCached(shortName, request.url, ctx);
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

  return jsonResponse({
    fetchedAt: new Date().toISOString(),
    results: settled,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET') {
        return jsonResponse({ error: 'Read-only server: only GET requests are allowed.' }, 405);
      }

      if (url.pathname === '/api/health') {
        return jsonResponse({ ok: true, time: new Date().toISOString() });
      }

      if (url.pathname === '/api/queues') {
        return handleApiQueues(request, url, ctx);
      }

      return jsonResponse({ error: 'Not Found' }, 404);
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Static assets binding (ASSETS) not configured.', { status: 404 });
  },
};
