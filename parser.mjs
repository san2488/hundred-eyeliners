/**
 * Read-only parser for Waitwhile location pages (Next.js App Router RSC payload).
 * Never joins waitlists, submits forms, or sends personal data.
 */

export const DEFAULT_SHORT_NAMES = [
  'costcoopt-00006', // Tukwila #6
  'costcoopt-00008', // Kirkland #8
  'costcoopt-01225', // Redmond #1225
  'costcoopt-01190', // Lynnwood #1190
];

/**
 * Fallback service names for costcoopt-00006 in case servicesById is omitted/renamed.
 * Dynamic lookup from servicesById always takes precedence.
 */
const KNOWN_SERVICE_FALLBACKS = {
  VzfZIrio5CaZjEInwC1k: {
    displayName: 'Buy Eyeglasses',
    internalName: 'Order Eyeglasses',
  },
  zp14RihNTMxD7jUP5o7C: {
    displayName: 'Buy Contact Lenses',
    internalName: 'Order Contact Lenses',
  },
  nWEeXLPzgRLJcL94gq1P: {
    displayName: 'Pick Up Prepaid Products',
    internalName: 'Pick Up Products',
  },
  tW24shuXz1XAJOzoLFZv: {
    displayName: 'General Question',
    internalName: 'General Question',
  },
  N2m0CtomGH3N8pU89IOw: {
    displayName: 'Eyeglass Adjustments',
    internalName: 'Eyeglass Adjustments',
  },
};

/**
 * Normalize a user-supplied location shortName or Waitwhile URL.
 * Returns null if the input cannot be safely turned into a shortName.
 */
export function normalizeShortName(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim();
  if (!value) return null;

  // Allow pasting full URLs like https://waitwhile.com/locations/costcoopt-00006
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      const match = url.pathname.match(/\/locations\/([^/?#]+)/i);
      if (!match) return null;
      value = decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  } else {
    value = value.replace(/^\/+/, '').replace(/^locations\//i, '').split(/[/?#]/)[0];
  }

  // Only allow safe Waitwhile slug characters and reject path-traversal segments
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value) || value.includes('..')) return null;
  return value.toLowerCase();
}

/**
 * Extract and decode all Next.js App Router RSC string chunks pushed via
 * self.__next_f.push([1, "..."]).
 */
export function extractRscPayload(html) {
  if (typeof html !== 'string' || !html.length) {
    throw new Error('Empty HTML response');
  }

  const pushRegex = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  const chunks = [];
  let match;
  while ((match = pushRegex.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(`"${match[1]}"`));
    } catch {
      // Skip malformed chunk; other chunks may still contain locationData.
    }
  }

  if (chunks.length === 0) {
    throw new Error('No Next.js RSC payload chunks (self.__next_f.push) found in HTML');
  }

  return chunks.join('\n');
}

/**
 * Legacy fallback: check for __NEXT_DATA__ script tag in case Waitwhile ever
 * renders a location using Pages Router.
 */
function extractLegacyNextData(html) {
  const match = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/**
 * Recursively search an arbitrary JSON structure for an object that looks like
 * Waitwhile locationData / locationStatusData.
 */
function findLocationObject(node, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 14) return null;

  if (!Array.isArray(node)) {
    const hasQueueCounts =
      'numWaitingByService' in node || 'numWaiting' in node || 'numAllWaiting' in node;
    const hasIdentity = 'shortName' in node || 'servicesById' in node || 'isOpen' in node;
    if (hasQueueCounts && hasIdentity) {
      return node;
    }

    // Prefer locationData / locationStatusData directly if present
    for (const preferred of ['locationData', 'locationStatusData']) {
      if (node[preferred] && typeof node[preferred] === 'object') {
        const found = findLocationObject(node[preferred], depth + 1);
        if (found) return found;
      }
    }

    for (const key of Object.keys(node)) {
      if (key === 'locationData' || key === 'locationStatusData') continue;
      const found = findLocationObject(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  }

  for (const item of node) {
    const found = findLocationObject(item, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * Parse a location object out of the decoded RSC payload string.
 */
function findLocationInRsc(rscText) {
  const lines = rscText.split(/\r?\n/);
  // First pass: prioritize lines that contain numWaitingByService
  const candidateLines = lines.filter((line) => line.includes('numWaitingByService'));
  const fallbackLines = lines.filter(
    (line) => !line.includes('numWaitingByService') && line.includes('locationData'),
  );

  for (const line of [...candidateLines, ...fallbackLines]) {
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const jsonPart = line.slice(colonIdx + 1).trim();
    if (!jsonPart.startsWith('{') && !jsonPart.startsWith('[')) continue;

    try {
      const parsed = JSON.parse(jsonPart);
      const found = findLocationObject(parsed);
      if (found) return found;
    } catch {
      // Ignore non-JSON RSC lines
    }
  }
  return null;
}

function toNumberOrNull(val) {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function toBoolOrNull(val) {
  return typeof val === 'boolean' ? val : null;
}

function formatAddress(addr) {
  if (!addr) return null;
  if (typeof addr === 'string') return addr.trim() || null;
  if (typeof addr !== 'object') return null;

  const street = typeof addr.street === 'string' ? addr.street.trim() : '';
  const city = typeof addr.city === 'string' ? addr.city.trim() : '';
  const state =
    typeof addr.state === 'string'
      ? addr.state.trim()
      : addr.state && typeof addr.state.code === 'string'
        ? addr.state.code.trim()
        : '';
  const zip = typeof addr.zip === 'string' ? addr.zip.trim() : '';

  const cityState = [city, state].filter(Boolean).join(', ');
  const cityStateZip = [cityState, zip].filter(Boolean).join(' ');
  const full = [street, cityStateZip].filter(Boolean).join(', ');
  return full || null;
}

function resolveServiceInfo(serviceId, servicesById) {
  const meta =
    servicesById && typeof servicesById === 'object' && servicesById[serviceId]
      ? servicesById[serviceId]
      : null;
  const fallback = KNOWN_SERVICE_FALLBACKS[serviceId] || null;

  const displayName =
    (meta && typeof meta.displayName === 'string' && meta.displayName.trim()) ||
    (meta && typeof meta.name === 'string' && meta.name.trim()) ||
    fallback?.displayName ||
    serviceId;

  const internalName =
    (meta && typeof meta.name === 'string' && meta.name.trim()) ||
    fallback?.internalName ||
    displayName;

  const isActive = meta && typeof meta.isActive === 'boolean' ? meta.isActive : null;
  const isActiveWaitlist =
    meta && typeof meta.isActiveWaitlist === 'boolean' ? meta.isActiveWaitlist : null;

  return { id: serviceId, displayName, internalName, isActive, isActiveWaitlist };
}

function classifyHighlight(service) {
  const text = `${service.displayName} ${service.internalName}`.toLowerCase();
  if (
    text.includes('buy eyeglasses') ||
    text.includes('order eyeglasses') ||
    (text.includes('eyeglasses') && !text.includes('adjustment'))
  ) {
    return 'eyeglasses';
  }
  if (text.includes('buy contact lenses') || text.includes('order contact lenses') || text.includes('contact')) {
    return 'contacts';
  }
  return null;
}

/**
 * Determine whether estWaitDuration is exposed.
 * Per Waitwhile's current SSR payload, visitDisplayProperties marks
 * estWaitDuration with show=false and provides no numeric wait minutes.
 * We intentionally do NOT fabricate minutes from internal fields like `wait`.
 */
function parseWaitTimeInfo(loc) {
  const props = Array.isArray(loc.visitDisplayProperties) ? loc.visitDisplayProperties : [];
  const estProp = props.find((p) => p && typeof p === 'object' && p.name === 'estWaitDuration');
  const show = estProp ? Boolean(estProp.show) : false;

  const numericEstMinutes =
    show && typeof loc.estWaitDuration === 'number' && Number.isFinite(loc.estWaitDuration)
      ? loc.estWaitDuration
      : null;

  return {
    show,
    minutes: numericEstMinutes,
    displayText: numericEstMinutes !== null ? `${numericEstMinutes} min` : 'Not published',
    naReason: typeof loc.naEstWaitReason === 'string' ? loc.naEstWaitReason : null,
  };
}

/**
 * Parse Waitwhile location HTML into a normalized, read-only queue snapshot.
 */
export function parseWaitwhileHtml(html, requestedShortName) {
  let loc = null;

  // Primary path: Next.js App Router RSC payload
  try {
    const rsc = extractRscPayload(html);
    loc = findLocationInRsc(rsc);
  } catch (rscErr) {
    // Try legacy __NEXT_DATA__ fallback before giving up
    const nextData = extractLegacyNextData(html);
    if (nextData) {
      loc = findLocationObject(nextData);
    }
    if (!loc) {
      throw rscErr;
    }
  }

  if (!loc) {
    throw new Error(
      `Could not find Waitwhile location data in SSR payload for "${requestedShortName}". The location may not exist or the page format may have changed.`,
    );
  }

  const servicesById =
    loc.servicesById && typeof loc.servicesById === 'object' ? loc.servicesById : {};
  const waitingByService =
    loc.numWaitingByService && typeof loc.numWaitingByService === 'object'
      ? loc.numWaitingByService
      : {};
  const servingByService =
    loc.numServingByService && typeof loc.numServingByService === 'object'
      ? loc.numServingByService
      : {};

  // Build unified service list from numWaitingByService keys (plus any serving-only keys)
  const seenIds = new Set([
    ...Object.keys(waitingByService),
    ...Object.keys(servingByService),
  ]);

  const warnings = [];
  if (Object.keys(waitingByService).length === 0) {
    warnings.push('numWaitingByService is empty or missing from the payload.');
  }

  const services = Array.from(seenIds).map((id) => {
    const info = resolveServiceInfo(id, servicesById);
    const waiting = toNumberOrNull(waitingByService[id]);
    const serving = toNumberOrNull(servingByService[id]);
    const highlight = classifyHighlight(info);
    return {
      ...info,
      waiting,
      serving,
      highlight,
    };
  });

  // Sort: eyeglasses, contacts, then waiting desc, then alphabetical
  const rank = (s) => (s.highlight === 'eyeglasses' ? 0 : s.highlight === 'contacts' ? 1 : 2);
  services.sort((a, b) => {
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;
    const wDiff = (b.waiting ?? -1) - (a.waiting ?? -1);
    if (wDiff !== 0) return wDiff;
    return a.displayName.localeCompare(b.displayName);
  });

  const eyeglassesService = services.find((s) => s.highlight === 'eyeglasses') || null;
  const contactsService = services.find((s) => s.highlight === 'contacts') || null;
  const otherServices = services.filter((s) => s !== eyeglassesService && s !== contactsService);

  const name =
    (typeof loc.name === 'string' && loc.name.trim()) ||
    requestedShortName;
  const businessName =
    (typeof loc.businessName === 'string' && loc.businessName.trim()) || null;
  const shortName =
    (typeof loc.shortName === 'string' && loc.shortName.trim()) ||
    requestedShortName;

  const isOpen = toBoolOrNull(loc.isOpen);
  const isWaitlistOpen = toBoolOrNull(loc.isWaitlistOpen);
  const isForceClosed = toBoolOrNull(loc.isForceClosed);

  const timezone =
    typeof loc.timezone === 'string' && loc.timezone.trim()
      ? loc.timezone.trim()
      : 'America/Los_Angeles';

  return {
    shortName,
    sourceUrl: `https://waitwhile.com/locations/${encodeURIComponent(shortName)}`,
    fetchedAt: new Date().toISOString(),
    location: {
      name,
      businessName,
      address: formatAddress(loc.address),
      timezone,
    },
    status: {
      isOpen,
      isWaitlistOpen,
      isForceClosed,
      lastActive: typeof loc.lastActive === 'string' ? loc.lastActive : null,
      countersUpdated: typeof loc.countersUpdated === 'string' ? loc.countersUpdated : null,
    },
    counts: {
      numWaiting: toNumberOrNull(loc.numWaiting),
      numAllWaiting: toNumberOrNull(loc.numAllWaiting),
      numWaitingGuests: toNumberOrNull(loc.numWaitingGuests),
      numAllServing: toNumberOrNull(loc.numAllServing),
      numServing: toNumberOrNull(loc.numServing),
    },
    estWaitDuration: parseWaitTimeInfo(loc),
    highlights: {
      eyeglasses: eyeglassesService,
      contacts: contactsService,
    },
    otherServices,
    services,
    warnings,
  };
}

/**
 * Fetch a Waitwhile location page with a plain read-only HTTP GET and parse it.
 */
export async function fetchLocationQueue(rawShortName, { timeoutMs = 15000 } = {}) {
  const shortName = normalizeShortName(rawShortName);
  if (!shortName) {
    throw new Error(`Invalid Waitwhile location shortName: "${rawShortName}"`);
  }

  const url = `https://waitwhile.com/locations/${encodeURIComponent(shortName)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'CostcoOpticalWaitViewer/1.0 (read-only)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText} fetching ${url}`);
    }

    const html = await response.text();
    return parseWaitwhileHtml(html, shortName);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s for ${shortName}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
