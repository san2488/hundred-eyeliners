const STORAGE_KEY = 'costco_optical_wait_settings_v1';
const DEFAULT_LOCATIONS = [
  'costcoopt-00006', // Tukwila #6
  'costcoopt-00008', // Kirkland #8
  'costcoopt-01225', // Redmond #1225
  'costcoopt-01190', // Lynnwood #1190
];
const DISPLAY_TIMEZONE = 'America/Los_Angeles';

const PUGET_SOUND_PRESETS = [
  { shortName: 'costcoopt-00001', label: 'Seattle (SODO)', warehouse: 1 },
  { shortName: 'costcoopt-00006', label: 'Tukwila', warehouse: 6 },
  { shortName: 'costcoopt-00008', label: 'Kirkland', warehouse: 8 },
  { shortName: 'costcoopt-00106', label: 'Shoreline', warehouse: 106 },
  { shortName: 'costcoopt-00110', label: 'Issaquah', warehouse: 110 },
  { shortName: 'costcoopt-00114', label: 'Everett', warehouse: 114 },
  { shortName: 'costcoopt-00747', label: 'Woodinville', warehouse: 747 },
  { shortName: 'costcoopt-01029', label: 'Covington', warehouse: 1029 },
  { shortName: 'costcoopt-01190', label: 'Lynnwood', warehouse: 1190 },
  { shortName: 'costcoopt-01225', label: 'Redmond', warehouse: 1225 },
];

const state = {
  locations: [...DEFAULT_LOCATIONS],
  autoRefresh: true,
  openMinutes: 3,
  closedMinutes: 20,
  results: [],
  loading: false,
  nextRefreshAt: null,
  anyOpen: true,
};

let refreshTimerId = null;
let countdownTimerId = null;

const el = {
  form: document.getElementById('addLocationForm'),
  input: document.getElementById('locationInput'),
  toggleAddBtn: document.getElementById('toggleAddBtn'),
  presetsList: document.getElementById('presetsList'),
  refreshBtn: document.getElementById('refreshBtn'),
  pollDot: document.getElementById('pollDot'),
  pollText: document.getElementById('pollText'),
  autoRefreshToggle: document.getElementById('autoRefreshToggle'),
  globalError: document.getElementById('globalError'),
  container: document.getElementById('locationsContainer'),
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved.locations) && saved.locations.length > 0) {
      state.locations = saved.locations.filter((s) => typeof s === 'string' && s.trim());
    }
    if (typeof saved.autoRefresh === 'boolean') {
      state.autoRefresh = saved.autoRefresh;
    }
  } catch {
    // Ignore corrupt localStorage
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        locations: state.locations,
        autoRefresh: state.autoRefresh,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeInputToken(token) {
  let value = token.trim();
  if (!value) return null;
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
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value) || value.includes('..')) return null;
  return value.toLowerCase();
}

function formatShortTime(iso, { includeDate = false } = {}) {
  if (!iso) return 'Unavailable';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  const opts = {
    timeZone: DISPLAY_TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
  };
  if (includeDate) {
    opts.month = 'short';
    opts.day = 'numeric';
  }
  return new Intl.DateTimeFormat('en-US', opts).format(date);
}

function formatCount(val) {
  return typeof val === 'number' && Number.isFinite(val) ? String(val) : '—';
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderPresets() {
  if (!el.presetsList) return;
  el.presetsList.innerHTML = PUGET_SOUND_PRESETS.map((p) => {
    const active = state.locations.includes(p.shortName);
    return `<button
      class="preset-btn${active ? ' active' : ''}"
      type="button"
      data-preset="${escapeHtml(p.shortName)}"
      aria-pressed="${active ? 'true' : 'false'}"
      title="${escapeHtml(`${p.label} (#${p.warehouse})`)}"
    >${escapeHtml(p.label)} #${p.warehouse}</button>`;
  }).join('');
}

function renderStatusBadges(status) {
  const badges = [];
  if (status.isOpen === true) {
    badges.push('<span class="badge badge-open">Open</span>');
  } else if (status.isOpen === false) {
    badges.push('<span class="badge badge-closed">Closed</span>');
  } else {
    badges.push('<span class="badge badge-warn">Status unknown</span>');
  }

  if (status.isForceClosed === true) {
    badges.push('<span class="badge badge-closed">Force Closed</span>');
  }

  if (status.isWaitlistOpen === false && status.isOpen !== false) {
    badges.push('<span class="badge badge-warn">Waitlist Closed</span>');
  }

  return badges.join('');
}

function renderLocationCard(result) {
  const removeBtn = `<button
    class="card-remove"
    type="button"
    data-remove="${escapeHtml(result.shortName)}"
    aria-label="Remove store"
    title="Remove store"
  >×</button>`;

  if (!result.ok) {
    return `
      <article class="location-card">
        <div class="card-header">
          <div class="card-title-group">
            <h2>${escapeHtml(result.shortName)}</h2>
            <div class="card-meta">
              <a href="https://waitwhile.com/locations/${encodeURIComponent(result.shortName)}" target="_blank" rel="noopener noreferrer">Waitwhile page ↗</a>
            </div>
          </div>
          <div class="badges">
            <span class="badge badge-closed">Error</span>
            ${removeBtn}
          </div>
        </div>
        <div class="alert alert-error" style="margin-bottom:0">
          ${escapeHtml(result.error || 'Could not load this store right now.')}
        </div>
      </article>
    `;
  }

  const d = result.data;
  const glasses = d.highlights?.eyeglasses;
  const contacts = d.highlights?.contacts;
  const waitingTotal = d.counts.numAllWaiting ?? d.counts.numWaiting;
  const servingTotal = d.counts.numAllServing ?? d.counts.numServing;
  const guestsWaiting = d.counts.numWaitingGuests;
  const hasPublishedWait = d.estWaitDuration && d.estWaitDuration.minutes !== null;

  const wNum = typeof waitingTotal === 'number' ? waitingTotal : 0;
  const sNum = typeof servingTotal === 'number' ? servingTotal : 0;
  const denom = wNum + sNum;
  const waitingPct = denom > 0 ? Math.round((wNum / denom) * 100) : 0;
  const servingPct = denom > 0 ? 100 - waitingPct : 0;

  const guestsNote =
    typeof guestsWaiting === 'number' && guestsWaiting !== waitingTotal
      ? ` · ${guestsWaiting} guests`
      : '';

  const otherPills = (d.otherServices || [])
    .map((s) => {
      const servingNote =
        typeof s.serving === 'number' && s.serving > 0
          ? ` <span class="muted">(${s.serving} serving)</span>`
          : '';
      return `<span class="other-pill">${escapeHtml(s.displayName)}: <strong>${formatCount(s.waiting)}</strong>${servingNote}</span>`;
    })
    .join('');

  const warningsHtml =
    Array.isArray(d.warnings) && d.warnings.length > 0
      ? `<div class="alert alert-warn">${d.warnings.map(escapeHtml).join(' ')}</div>`
      : '';

  const titlePrefix = d.location.businessName ? `${d.location.businessName} — ` : '';

  return `
    <article class="location-card">
      <div class="card-header">
        <div class="card-title-group">
          <h2>${escapeHtml(titlePrefix + d.location.name)}</h2>
          <div class="card-meta">
            <span>${escapeHtml(d.location.address || 'Address unavailable')}</span>
            <a href="${escapeHtml(d.sourceUrl)}" target="_blank" rel="noopener noreferrer">Waitwhile page ↗</a>
          </div>
        </div>
        <div class="badges">
          ${renderStatusBadges(d.status)}
          ${removeBtn}
        </div>
      </div>

      <div class="metrics-grid${hasPublishedWait ? ' cols-4' : ''}">
        <div class="metric-box highlight-glasses">
          <div class="metric-label">Buy Eyeglasses</div>
          <div class="metric-value">${formatCount(glasses?.waiting)}</div>
          <div class="metric-sub">${
            glasses ? `${formatCount(glasses.serving)} being helped` : 'Not listed'
          }</div>
        </div>

        <div class="metric-box highlight-contacts">
          <div class="metric-label">Buy Contact Lenses</div>
          <div class="metric-value">${formatCount(contacts?.waiting)}</div>
          <div class="metric-sub">${
            contacts ? `${formatCount(contacts.serving)} being helped` : 'Not listed'
          }</div>
        </div>

        <div class="metric-box">
          <div class="metric-label">Total Waiting / Helped</div>
          <div class="metric-value">${formatCount(waitingTotal)} <span style="font-size:1.1rem;font-weight:600;color:var(--text-muted)">/ ${formatCount(servingTotal)}</span></div>
          <div class="ratio-bar" aria-hidden="true">
            <div class="ratio-waiting" style="width:${waitingPct}%"></div>
            <div class="ratio-serving" style="width:${servingPct}%"></div>
          </div>
          <div class="metric-sub">${formatCount(waitingTotal)} waiting · ${formatCount(servingTotal)} being helped${escapeHtml(guestsNote)}</div>
        </div>

        ${
          hasPublishedWait
            ? `
        <div class="metric-box">
          <div class="metric-label">Est. Wait Time</div>
          <div class="metric-value">${escapeHtml(d.estWaitDuration.displayText)}</div>
          <div class="metric-sub">Estimated wait</div>
        </div>`
            : ''
        }
      </div>

      ${
        otherPills
          ? `
      <div class="other-strip">
        <span class="other-label">Other lines:</span>
        ${otherPills}
      </div>`
          : ''
      }

      ${warningsHtml}

      <div class="timestamps">
        <span><strong>Last store activity:</strong> ${escapeHtml(formatShortTime(d.status.lastActive, { includeDate: true }))}</span>
        <span><strong>Checked:</strong> ${escapeHtml(formatShortTime(d.fetchedAt))}</span>
      </div>
    </article>
  `;
}

function renderResults() {
  if (state.locations.length === 0) {
    el.container.innerHTML =
      '<div class="empty-state">Pick a Costco store above to see its current line.</div>';
    return;
  }

  if (state.results.length === 0 && state.loading) {
    el.container.innerHTML = '<div class="empty-state">Checking Costco Optical lines…</div>';
    return;
  }

  if (state.results.length === 0) {
    el.container.innerHTML = '<div class="empty-state">No waitlists loaded yet.</div>';
    return;
  }

  el.container.innerHTML = state.results.map(renderLocationCard).join('');
}

function updatePollIndicator() {
  if (state.loading) {
    el.pollDot.className = 'dot loading';
    el.pollText.textContent = 'Updating…';
    return;
  }

  if (!state.autoRefresh || state.locations.length === 0) {
    el.pollDot.className = 'dot';
    el.pollText.textContent = 'Auto-update off';
    return;
  }

  el.pollDot.className = state.anyOpen ? 'dot open' : 'dot closed';

  if (!state.nextRefreshAt) {
    el.pollText.textContent = state.anyOpen ? 'Live' : 'Closed';
    return;
  }

  const secsLeft = Math.max(0, Math.ceil((state.nextRefreshAt - Date.now()) / 1000));
  const mins = Math.floor(secsLeft / 60);
  const secs = String(secsLeft % 60).padStart(2, '0');
  el.pollText.textContent = state.anyOpen
    ? `Updating in ${mins}:${secs}`
    : `Closed · updating in ${mins}:${secs}`;
}

function scheduleNextRefresh() {
  if (refreshTimerId) {
    clearTimeout(refreshTimerId);
    refreshTimerId = null;
  }
  state.nextRefreshAt = null;

  if (!state.autoRefresh || state.locations.length === 0) {
    updatePollIndicator();
    return;
  }

  const minutes = state.anyOpen ? state.openMinutes : state.closedMinutes;
  const delayMs = minutes * 60 * 1000;
  state.nextRefreshAt = Date.now() + delayMs;
  refreshTimerId = setTimeout(() => {
    fetchQueues();
  }, delayMs);
  updatePollIndicator();
}

function removeLocation(shortName) {
  state.locations = state.locations.filter((s) => s !== shortName);
  state.results = state.results.filter((r) => r.shortName !== shortName);
  saveSettings();
  renderPresets();
  renderResults();
  scheduleNextRefresh();
}

async function fetchQueues() {
  if (state.locations.length === 0) {
    state.results = [];
    state.loading = false;
    renderResults();
    scheduleNextRefresh();
    return;
  }

  state.loading = true;
  el.refreshBtn.disabled = true;
  el.globalError.classList.add('hidden');
  updatePollIndicator();
  if (state.results.length === 0) {
    renderResults();
  }

  try {
    const query = encodeURIComponent(state.locations.join(','));
    const res = await fetch(`/api/queues?locations=${query}`, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}`);
    }
    const payload = await res.json();
    state.results = Array.isArray(payload.results) ? payload.results : [];

    const okResults = state.results.filter((r) => r.ok && r.data);
    if (okResults.length > 0 && okResults.every((r) => r.data.status.isOpen === false)) {
      state.anyOpen = false;
    } else {
      state.anyOpen = true;
    }
  } catch (err) {
    el.globalError.textContent = `Could not update waitlists: ${err instanceof Error ? err.message : String(err)}`;
    el.globalError.classList.remove('hidden');
    state.anyOpen = true;
  } finally {
    state.loading = false;
    el.refreshBtn.disabled = false;
    renderResults();
    scheduleNextRefresh();
  }
}

function init() {
  loadSettings();
  el.autoRefreshToggle.checked = state.autoRefresh;
  renderPresets();

  if (el.toggleAddBtn) {
    el.toggleAddBtn.addEventListener('click', () => {
      const opening = el.form.classList.contains('hidden');
      el.form.classList.toggle('hidden');
      el.toggleAddBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) {
        el.input.focus();
      }
    });
  }

  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = el.input.value.trim();
    if (!raw) return;

    const tokens = raw.split(/[\s,]+/).filter(Boolean);
    const added = [];
    const invalid = [];

    for (const token of tokens) {
      const normalized = normalizeInputToken(token);
      if (!normalized) {
        invalid.push(token);
      } else if (!state.locations.includes(normalized)) {
        state.locations.push(normalized);
        added.push(normalized);
      }
    }

    if (invalid.length > 0) {
      el.globalError.textContent = `Couldn't recognize store code or link: ${invalid.join(', ')}`;
      el.globalError.classList.remove('hidden');
    } else {
      el.globalError.classList.add('hidden');
    }

    el.input.value = '';
    if (added.length > 0) {
      el.form.classList.add('hidden');
      el.toggleAddBtn?.setAttribute('aria-expanded', 'false');
      saveSettings();
      renderPresets();
      fetchQueues();
    }
  });

  if (el.presetsList) {
    el.presetsList.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-preset]');
      if (!btn) return;
      const slug = btn.getAttribute('data-preset');
      if (!slug) return;

      if (state.locations.includes(slug)) {
        removeLocation(slug);
      } else {
        state.locations.push(slug);
        saveSettings();
        renderPresets();
        fetchQueues();
      }
    });
  }

  el.container.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-remove]');
    if (!btn) return;
    const slug = btn.getAttribute('data-remove');
    if (slug) removeLocation(slug);
  });

  el.refreshBtn.addEventListener('click', () => {
    fetchQueues();
  });

  el.autoRefreshToggle.addEventListener('change', () => {
    state.autoRefresh = el.autoRefreshToggle.checked;
    saveSettings();
    scheduleNextRefresh();
  });

  countdownTimerId = setInterval(() => {
    if (state.autoRefresh && !state.loading && state.nextRefreshAt) {
      updatePollIndicator();
    }
  }, 1000);

  window.addEventListener('beforeunload', () => {
    if (refreshTimerId) clearTimeout(refreshTimerId);
    if (countdownTimerId) clearInterval(countdownTimerId);
  });

  fetchQueues();
}

init();
