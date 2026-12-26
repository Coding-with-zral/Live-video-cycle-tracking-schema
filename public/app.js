import {
  DEFAULT_RULES_SETTINGS,
  initFirebase,
  subscribeAuth,
  signInWithGoogle,
  logOut,
  listUserVideos,
  createUserVideo,
  deleteUserVideo,
  listUserCycles,
  createUserCycle,
  deleteUserCycle,
  listUserSchedules,
  createUserSchedule,
  toggleUserSchedule,
  recordScheduleRun,
  deleteUserSchedule,
  listUserWebhooks,
  createUserWebhook,
  toggleUserWebhook,
  deleteUserWebhook,
  listUserWebhookLogs,
  createUserWebhookLog,
  getUserRulesSettings,
  saveUserRulesSettings,
} from '/firebaseClient.js';

const VIEW_LABELS = {
  overview: 'Overview',
  videos: 'Videos',
  cycles: 'Cycles',
  schedules: 'Schedules',
  webhooks: 'Webhooks',
  rules: 'Rules & Testing',
  validator: 'Validator',
  platforms: 'Platforms',
};

const PLATFORM_COLORS = {
  youtube: 'var(--text-primary)',
  tiktok: '#0d9488',
  instagram: '#d97706',
  x: 'var(--text-muted)',
  facebook: '#6366f1',
};

const FAULT_LABELS = {
  none: 'Healthy',
  http_503: 'HTTP 503 failure',
  rate_limit: 'Rate limit (429)',
  timeout: 'Network timeout',
  metrics_unavailable: 'Metrics unavailable',
};

const CADENCE_MINUTES = {
  once: 60,
  hourly: 60,
  daily: 1440,
  weekly: 10080,
};

const state = {
  user: null,
  authReady: false,
  view: 'overview',
  videos: [],
  cycles: [],
  schedules: [],
  webhooks: [],
  webhookLogs: [],
  rules: { ...DEFAULT_RULES_SETTINGS, faultModes: { ...DEFAULT_RULES_SETTINGS.faultModes } },
  rulesPreview: null,
  platforms: [],
  cycleSearch: '',
  cycleFilter: 'all',
  videoSearch: '',
  selectedVideoIds: [],
  batchProgress: '',
  compareIds: [],
  activeCycle: null,
  sourceMode: 'library',
  trendMetric: 'views',
  trendWindow: '30',
  visiblePlatforms: ['youtube', 'tiktok', 'instagram', 'x', 'facebook'],
  bulkPreview: null,
  validatorInput: '',
  validatorResult: null,
  loading: false,
  error: null,
  schedulerBusy: false,
};

const els = {
  authGate: document.getElementById('auth-gate'),
  authError: document.getElementById('auth-error'),
  btnGoogleSignIn: document.getElementById('btn-google-signin'),
  appShell: document.getElementById('app-shell'),
  userSummary: document.getElementById('user-summary'),
  btnSignOut: document.getElementById('btn-signout'),
  btnExportCsvSidebar: document.getElementById('btn-export-csv-sidebar'),
  content: document.getElementById('content'),
  breadcrumbCurrent: document.getElementById('breadcrumb-current'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  mobileMenuBtn: document.getElementById('mobile-menu-btn'),
  themeToggle: document.getElementById('theme-toggle'),
  btnRunCycleTop: document.getElementById('btn-run-cycle-top'),
  modalRunCycle: document.getElementById('modal-run-cycle'),
  formRunCycle: document.getElementById('form-run-cycle'),
  cycleVideoSelect: document.getElementById('cycle-video-select'),
  cyclePlatformsGrid: document.getElementById('cycle-platforms-grid'),
  cycleFaultNotice: document.getElementById('cycle-fault-notice'),
  cycleFormError: document.getElementById('cycle-form-error'),
  modalAddVideo: document.getElementById('modal-add-video'),
  formAddVideo: document.getElementById('form-add-video'),
  videoFormError: document.getElementById('video-form-error'),
  modalBulkImport: document.getElementById('modal-bulk-import'),
  bulkFileInput: document.getElementById('bulk-file-input'),
  bulkInput: document.getElementById('bulk-input'),
  bulkPreviewContainer: document.getElementById('bulk-preview-container'),
  bulkError: document.getElementById('bulk-error'),
  btnCommitBulk: document.getElementById('btn-commit-bulk'),
  modalAddSchedule: document.getElementById('modal-add-schedule'),
  formAddSchedule: document.getElementById('form-add-schedule'),
  scheduleVideoSelect: document.getElementById('schedule-video-select'),
  schedulePlatformsGrid: document.getElementById('schedule-platforms-grid'),
  scheduleFormError: document.getElementById('schedule-form-error'),
  modalAddWebhook: document.getElementById('modal-add-webhook'),
  formAddWebhook: document.getElementById('form-add-webhook'),
  webhookFormError: document.getElementById('webhook-form-error'),
  drawerCycle: document.getElementById('drawer-cycle'),
  drawerTitle: document.getElementById('drawer-cycle-title'),
  drawerSubtitle: document.getElementById('drawer-cycle-subtitle'),
  drawerBody: document.getElementById('drawer-cycle-body'),
  btnCloseDrawer: document.getElementById('btn-close-drawer'),
  btnCopyCycleJson: document.getElementById('btn-copy-cycle-json'),
  btnDownloadCycleJson: document.getElementById('btn-download-cycle-json'),
  btnDeleteCycle: document.getElementById('btn-delete-cycle'),
  modalCompare: document.getElementById('modal-compare'),
  modalCompareBody: document.getElementById('modal-compare-body'),
  toast: document.getElementById('toast'),
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  return Number(n).toLocaleString('en-US');
}

function fmtPct(ratio) {
  if (ratio === null || ratio === undefined || Number.isNaN(Number(ratio))) return '0.0%';
  return `${(Number(ratio) * 100).toFixed(1)}%`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = iso?.toDate ? iso.toDate() : new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtCountdown(ms) {
  const diff = Number(ms || 0) - Date.now();
  if (diff <= 0) return 'Due now';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `In ${hrs}h`;
  return `In ${Math.round(hrs / 24)}d`;
}

function shortId(id) {
  if (!id) return '—';
  return id.length > 13 ? `${id.slice(0, 8)}...` : id;
}

function totalViews(cycle) {
  if (typeof cycle.total_views === 'number') return cycle.total_views;
  return Object.values(cycle.platforms || {}).reduce(
    (sum, p) => sum + Number((p.metrics_1h && p.metrics_1h.views) || 0),
    0
  );
}

function livePlatformCount(cycle) {
  const entries = Object.values(cycle.platforms || {});
  const live = entries.filter((p) => p.status === 'live' || p.status === 'published').length;
  return { live, total: entries.length };
}

function engagementRateOf(metrics) {
  const views = Number(metrics?.views || 0);
  if (!views) return 0;
  const likes = Number(metrics?.likes || 0);
  const comments = Number(metrics?.comments || 0);
  const shares = Number(metrics?.shares || 0);
  return +(((likes + comments * 3 + shares * 5) / views) * 100).toFixed(2);
}

function activeFaultSummary() {
  const fm = state.rules?.faultModes || {};
  return Object.entries(fm)
    .filter(([, mode]) => mode && mode !== 'none')
    .map(([plat, mode]) => `${plat}: ${FAULT_LABELS[mode] || mode}`);
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2800);
}

function friendlyError(err) {
  const raw = err?.message || 'Unexpected error';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.error) return parsed.error;
  } catch {}
  return raw;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: options.body ? { 'Content-Type': 'application/json', ...(options.headers || {}) } : options.headers,
    ...options,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error || `Request failed (${res.status})`);
    err.details = json.details;
    err.status = res.status;
    throw err;
  }
  return json;
}

function computeOverview(cycles, videos) {
  let views = 0;
  let likes = 0;
  let shares = 0;
  let comments = 0;
  let retSum = 0;
  let retCount = 0;
  let errorCount = 0;
  const byPlatform = {};

  for (const c of cycles) {
    errorCount += (c.errors || []).length;
    for (const [platform, entry] of Object.entries(c.platforms || {})) {
      const m = entry.metrics_1h || {};
      const v = Number(m.views || 0);
      const l = Number(m.likes || 0);
      const s = Number(m.shares || 0);
      const cm = Number(m.comments || 0);
      const r = typeof m.retentionRate === 'number' ? m.retentionRate : null;

      views += v;
      likes += l;
      shares += s;
      comments += cm;
      if (r !== null) {
        retSum += r;
        retCount += 1;
      }
      if (!byPlatform[platform]) {
        byPlatform[platform] = { platform, pubs: 0, views: 0, retSum: 0, retCount: 0, likes: 0, shares: 0, comments: 0 };
      }
      const b = byPlatform[platform];
      b.pubs += 1;
      b.views += v;
      b.likes += l;
      b.shares += s;
      b.comments += cm;
      if (r !== null) {
        b.retSum += r;
        b.retCount += 1;
      }
    }
  }

  return {
    totalCycles: cycles.length,
    totalVideos: videos.length,
    totalViews: views,
    totalLikes: likes,
    totalShares: shares,
    totalComments: comments,
    avgRetention: retCount ? retSum / retCount : 0,
    errorCount,
    platformBreakdown: Object.values(byPlatform).map((b) => ({
      platform: b.platform,
      pubs: b.pubs,
      views: b.views,
      avgRetention: b.retCount ? b.retSum / b.retCount : 0,
      engagementRate: b.views > 0 ? +(((b.likes + b.comments * 3 + b.shares * 5) / b.views) * 100).toFixed(2) : 0,
    })),
  };
}

async function loadCloudData() {
  if (!state.user) return;
  const uid = state.user.uid;
  state.loading = true;
  state.error = null;
  render();
  try {
    const [platformsRes, videos, cycles, schedules, webhooks, webhookLogs, rules] = await Promise.all([
      api('/api/cycles/platforms/details'),
      listUserVideos(uid),
      listUserCycles(uid),
      listUserSchedules(uid),
      listUserWebhooks(uid),
      listUserWebhookLogs(uid),
      getUserRulesSettings(uid),
    ]);
    state.platforms = platformsRes.data || [];
    state.videos = videos || [];
    state.cycles = cycles || [];
    state.schedules = schedules || [];
    state.webhooks = webhooks || [];
    state.webhookLogs = webhookLogs || [];
    state.rules = rules;
  } catch (err) {
    state.error = friendlyError(err);
  } finally {
    state.loading = false;
    render();
  }
}

async function dispatchMatchingWebhooks(eventName, payload) {
  if (!state.user) return;
  const uid = state.user.uid;
  const targets = state.webhooks.filter((w) => w.enabled && (w.events || []).includes(eventName));
  for (const hook of targets) {
    try {
      const res = await api('/api/webhooks/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          url: hook.url,
          event: eventName,
          payload,
          secret: hook.secretValue || '',
        }),
      });
      await createUserWebhookLog(uid, {
        webhookId: hook.id,
        webhookLabel: hook.label,
        event: eventName,
        statusCode: res.data.statusCode,
        success: res.data.success,
        latencyMs: res.data.latencyMs,
        error: res.data.error,
      });
    } catch (err) {
      await createUserWebhookLog(uid, {
        webhookId: hook.id,
        webhookLabel: hook.label,
        event: eventName,
        statusCode: 0,
        success: false,
        latencyMs: 0,
        error: friendlyError(err),
      });
    }
  }
}

async function executeCycleWorkflow(video, platforms, triggerSource = 'manual') {
  const uid = state.user.uid;
  const rulesPayload = {
    breakoutViews: state.rules.breakoutViews,
    breakoutScore: state.rules.breakoutScore,
    underperformerRatio: state.rules.underperformerRatio,
    lowRetentionFloor: state.rules.lowRetentionFloor,
    republishViewsThreshold: state.rules.republishViewsThreshold,
    republishSharesThreshold: state.rules.republishSharesThreshold,
    alertMinViews: state.rules.alertMinViews,
    alertMinRetention: state.rules.alertMinRetention,
  };
  const res = await api('/api/cycles/run-stateless', {
    method: 'POST',
    body: JSON.stringify({
      video,
      platforms,
      rules: rulesPayload,
      faultModes: state.rules.faultModes,
    }),
  });
  const { cycle, stats, alerts } = res.data;
  await createUserCycle(uid, cycle, {
    videoId: video.id || '',
    videoTitle: video.title || '',
    triggerSource,
    stats,
  });

  const eventName = stats.has_errors ? 'cycle.failed' : 'cycle.completed';
  await dispatchMatchingWebhooks(eventName, {
    cycle_id: cycle.cycle_id,
    video_title: video.title,
    trigger_source: triggerSource,
    total_views: stats.total_views,
    avg_retention: stats.avg_retention,
    errors: cycle.errors,
  });
  if (alerts && alerts.length > 0) {
    await dispatchMatchingWebhooks('alert.threshold', {
      cycle_id: cycle.cycle_id,
      video_title: video.title,
      alerts,
    });
  }
  return cycle;
}

async function exportCyclesCsv() {
  try {
    const res = await fetch('/api/cycles/export/csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cycles: state.cycles }),
    });
    if (!res.ok) throw new Error('Could not export CSV');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'video-cycles-export.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('CSV exported');
  } catch (err) {
    toast(friendlyError(err));
  }
}

async function seedSampleData() {
  if (!state.user) return;
  const uid = state.user.uid;
  try {
    const samples = [
      {
        title: 'Hauzral launch teaser',
        description: 'First 30-second cinematic reveal for the platform.',
        tags: ['teaser', 'launch'],
        file_path: 'https://cdn.example.com/assets/launch-teaser.mp4',
        duration: 30,
        width: 1080,
        height: 1920,
        fps: 30,
        audio_spec: 'aac 48k',
      },
      {
        title: 'Product walkthrough Part 1',
        description: 'Deep-dive screen recording with captions.',
        tags: ['walkthrough', 'product'],
        file_path: 'https://cdn.example.com/assets/walkthrough-1.mp4',
        duration: 180,
        width: 1920,
        height: 1080,
        fps: 30,
        audio_spec: 'aac 44k',
      },
    ];
    const validated = await api('/api/videos/bulk-validate', {
      method: 'POST',
      body: JSON.stringify({ videos: samples }),
    });
    const createdVideos = [];
    for (const item of validated.data.valid) {
      const saved = await createUserVideo(uid, item.video);
      createdVideos.push(saved);
    }
    for (const v of createdVideos) {
      await executeCycleWorkflow(v, ['youtube', 'tiktok', 'instagram', 'x', 'facebook'], 'manual');
    }
    toast('Sample videos and cycles added');
    await loadCloudData();
  } catch (err) {
    toast(friendlyError(err));
  }
}

function setView(view) {
  if (!VIEW_LABELS[view]) return;
  state.view = view;
  if (window.location.hash !== `#${view}`) {
    history.replaceState(null, '', `#${view}`);
  }
  els.breadcrumbCurrent.textContent = VIEW_LABELS[view];
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  closeMobileSidebar();
  render();
}

function closeMobileSidebar() {
  els.sidebar.classList.remove('open');
  els.sidebarBackdrop.classList.remove('open');
}

function renderLoading() {
  return `
    <div class="surface">
      <div class="surface-body">
        <div class="skeleton-line" style="width: 35%"></div>
        <div class="skeleton-line" style="width: 100%"></div>
        <div class="skeleton-line" style="width: 90%"></div>
        <div class="skeleton-line" style="width: 72%"></div>
      </div>
    </div>
  `;
}

function renderTrendChart() {
  const ordered = [...state.cycles].reverse();
  const limitCount = state.trendWindow === '7' ? 7 : state.trendWindow === '30' ? 30 : ordered.length;
  const seriesCycles = ordered.slice(-limitCount);

  const controls = `
    <div class="trend-controls">
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <div class="segmented-control" role="group" aria-label="Trend metric">
          <button type="button" class="seg-btn ${state.trendMetric === 'views' ? 'active' : ''}" data-trend-metric="views">Views</button>
          <button type="button" class="seg-btn ${state.trendMetric === 'retention' ? 'active' : ''}" data-trend-metric="retention">Retention</button>
          <button type="button" class="seg-btn ${state.trendMetric === 'engagement' ? 'active' : ''}" data-trend-metric="engagement">Engagement</button>
        </div>
        <div class="segmented-control" role="group" aria-label="Trend window">
          <button type="button" class="seg-btn ${state.trendWindow === '7' ? 'active' : ''}" data-trend-window="7">Last 7</button>
          <button type="button" class="seg-btn ${state.trendWindow === '30' ? 'active' : ''}" data-trend-window="30">Last 30</button>
          <button type="button" class="seg-btn ${state.trendWindow === 'all' ? 'active' : ''}" data-trend-window="all">All</button>
        </div>
      </div>
      <div class="platform-toggles">
        ${Object.keys(PLATFORM_COLORS).map((p) => {
          const active = state.visiblePlatforms.includes(p);
          return `
            <button type="button" class="plat-toggle ${active ? 'active' : ''}" data-toggle-plat="${p}">
              <span class="plat-swatch" style="background:${active ? PLATFORM_COLORS[p] : 'var(--border-strong)'}"></span>
              ${p}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  if (seriesCycles.length < 2) {
    return `${controls}<div class="empty-state"><p>Run at least 2 cycles to plot trends over time.</p></div>`;
  }

  const width = 660;
  const height = 220;
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  function metricVal(entry) {
    const m = entry?.metrics_1h;
    if (!m) return null;
    if (state.trendMetric === 'views') return Number(m.views || 0);
    if (state.trendMetric === 'retention') return typeof m.retentionRate === 'number' ? +(m.retentionRate * 100).toFixed(1) : null;
    return engagementRateOf(m);
  }

  let maxVal = 1;
  for (const c of seriesCycles) {
    for (const p of state.visiblePlatforms) {
      const v = metricVal(c.platforms?.[p]);
      if (v !== null && v > maxVal) maxVal = v;
    }
  }

  const formatTick = (val) => {
    if (state.trendMetric === 'views') {
      return val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : String(Math.round(val));
    }
    return `${Math.round(val)}%`;
  };

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = padT + plotH - ratio * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1" />
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="11">${formatTick(maxVal * ratio)}</text>
      `;
    })
    .join('');

  const xFor = (idx) => (seriesCycles.length === 1 ? padL + plotW / 2 : padL + (idx / (seriesCycles.length - 1)) * plotW);
  const yFor = (val) => padT + plotH - (val / maxVal) * plotH;

  const lines = state.visiblePlatforms
    .map((p) => {
      const pts = seriesCycles
        .map((c, i) => ({ x: xFor(i), yVal: metricVal(c.platforms?.[p]), cycle: c }))
        .filter((pt) => pt.yVal !== null);
      if (pts.length === 0) return '';
      const d = pts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${yFor(pt.yVal).toFixed(1)}`).join(' ');
      const color = PLATFORM_COLORS[p];
      const dots = pts
        .map((pt) => {
          const valLabel = state.trendMetric === 'views' ? fmtNum(pt.yVal) : `${pt.yVal}%`;
          return `<circle class="trend-pt" cx="${pt.x.toFixed(1)}" cy="${yFor(pt.yVal).toFixed(1)}" r="3.5" fill="${color}" tabindex="0" data-tip="${esc(`${p} · ${fmtDate(pt.cycle.timestamp_utc)} · ${state.trendMetric}: ${valLabel}`)}"></circle>`;
        })
        .join('');
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>${dots}`;
    })
    .join('');

  const xLabels = [0, seriesCycles.length - 1]
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .map((i) => `<text x="${xFor(i)}" y="${height - 8}" text-anchor="${i === 0 ? 'start' : 'end'}" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="11">${esc(fmtDate(seriesCycles[i].timestamp_utc))}</text>`)
    .join('');

  return `
    ${controls}
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${height}" class="chart-svg" role="img" aria-label="Multi-cycle platform trend chart">
        ${grid}
        ${lines}
        ${xLabels}
      </svg>
      <div class="chart-tooltip mono" id="trend-tooltip">Hover or focus any point to inspect exact cycle metrics.</div>
    </div>
  `;
}

function renderPlatformChart(breakdown) {
  if (!breakdown || breakdown.length === 0) {
    return `<div class="empty-state"><p>No publish metrics yet.</p></div>`;
  }
  const maxViews = Math.max(1, ...breakdown.map((b) => b.views));
  const width = 500;
  const height = 210;
  const padLeft = 48;
  const padBottom = 32;
  const padTop = 16;
  const padRight = 12;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / breakdown.length;
  const barW = Math.min(48, slotW * 0.56);

  const grid = [0, 0.5, 1]
    .map((ratio) => {
      const y = padTop + plotH - ratio * plotH;
      const val = Math.round(maxViews * ratio);
      const label = val >= 1000 ? `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k` : String(val);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1" />
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-family="var(--font-mono)" font-size="11">${label}</text>
      `;
    })
    .join('');

  const bars = breakdown
    .map((b, i) => {
      const h = Math.max(2, (b.views / maxViews) * plotH);
      const x = padLeft + i * slotW + (slotW - barW) / 2;
      const y = padTop + plotH - h;
      const name = b.platform.charAt(0).toUpperCase() + b.platform.slice(1);
      return `
        <g class="chart-bar-group" data-platform="${esc(name)}" data-views="${b.views}" data-ret="${fmtPct(b.avgRetention)}" data-eng="${b.engagementRate}%" tabindex="0">
          <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${PLATFORM_COLORS[b.platform] || 'var(--accent)'}" opacity="0.9"></rect>
          <text x="${x + barW / 2}" y="${height - 12}" text-anchor="middle" fill="var(--text-secondary)" font-family="var(--font-display)" font-size="11">${esc(name)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${height}" class="chart-svg" role="img" aria-label="First-hour views by platform">
        ${grid}
        ${bars}
      </svg>
      <div class="chart-tooltip mono" id="chart-tooltip">Hover or focus a bar for retention and engagement rate.</div>
    </div>
  `;
}

function renderOverview() {
  const o = computeOverview(state.cycles, state.videos);
  const latest = state.cycles[0];
  const activeFaults = activeFaultSummary();
  const insights = latest ? latest.optimization_insights || [] : [];
  const recs = latest ? latest.next_cycle_recommendations || [] : [];
  const recent = state.cycles.slice(0, 5);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Overview</h1>
        <p class="page-subtitle">Publish one video across five platforms, measure first-hour trends, and spot what to adjust next${activeFaults.length ? ` · <span class="state-warn">Fault simulator active (${activeFaults.length})</span>` : ''}.</p>
      </div>
      <div class="header-actions">
        ${state.videos.length === 0 ? `<button type="button" class="btn btn-secondary" id="btn-seed-samples">Load Sample Library</button>` : ''}
        <button type="button" class="btn btn-secondary" data-action="export-csv">Export CSV</button>
        <button type="button" class="btn btn-secondary" data-action="open-add-video">Add Video</button>
      </div>
    </div>

    ${
      state.cycles.length < 3
        ? `
          <section class="guide-strip" aria-label="How CycleTrack works">
            <div class="guide-step">
              <span class="guide-step-num mono">01</span>
              <h2 class="guide-step-title">Add or import videos</h2>
              <p class="guide-step-text">Save clips one at a time or import a CSV/JSON batch to check duration and aspect ratio fit.</p>
            </div>
            <div class="guide-step">
              <span class="guide-step-num mono">02</span>
              <h2 class="guide-step-title">Run a publish cycle</h2>
              <p class="guide-step-text">Dispatch a video across YouTube, TikTok, Instagram, X, and Facebook in one tracked run.</p>
            </div>
            <div class="guide-step">
              <span class="guide-step-num mono">03</span>
              <h2 class="guide-step-title">Track, schedule, and alert</h2>
              <p class="guide-step-text">Compare cycle trends, automate repost queues, and send webhook alerts when results dip.</p>
            </div>
          </section>
        `
        : ''
    }

    <section class="kpi-grid" aria-label="Summary metrics">
      <div class="kpi-card">
        <p class="kpi-label">Total Cycles</p>
        <p class="kpi-value">${fmtNum(o.totalCycles)}</p>
        <p class="kpi-meta">${fmtNum(o.errorCount)} recorded errors</p>
      </div>
      <div class="kpi-card">
        <p class="kpi-label">Total Views (1h)</p>
        <p class="kpi-value">${fmtNum(o.totalViews)}</p>
        <p class="kpi-meta">${fmtNum(o.totalLikes)} likes · ${fmtNum(o.totalShares)} shares</p>
      </div>
      <div class="kpi-card">
        <p class="kpi-label">Average Retention</p>
        <p class="kpi-value">${fmtPct(o.avgRetention)}</p>
        <p class="kpi-meta">${state.schedules.filter((s) => s.enabled).length} active schedules</p>
      </div>
      <div class="kpi-card">
        <p class="kpi-label">Library Videos</p>
        <p class="kpi-value">${fmtNum(o.totalVideos)}</p>
        <p class="kpi-meta">${state.webhooks.filter((w) => w.enabled).length} enabled webhooks</p>
      </div>
    </section>

    <section class="surface">
      <div class="surface-header">
        <h2 class="surface-title">Multi-Cycle Performance Trends</h2>
        <span class="meta-line">Across ${state.cycles.length} stored cycles</span>
      </div>
      <div class="surface-body">
        ${renderTrendChart()}
      </div>
    </section>

    <section class="overview-split">
      <div class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Views by Platform</h2>
          <span class="meta-line">Aggregated totals</span>
        </div>
        <div class="surface-body">
          ${renderPlatformChart(o.platformBreakdown)}
        </div>
      </div>

      <div class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Latest Cycle Signals</h2>
          ${latest ? `<button type="button" class="btn-link" data-open-cycle="${esc(latest.cycle_id)}">Inspect</button>` : ''}
        </div>
        <div class="surface-body">
          ${
            !latest
              ? `<div class="empty-state"><p>Run your first publish cycle to generate insights and recommendations.</p><button type="button" class="btn btn-primary" data-action="open-run-cycle">Run Cycle</button></div>`
              : `
                <p class="section-label">Optimization Insights</p>
                <div class="signal-list" style="margin-bottom: 16px;">
                  ${
                    insights.length
                      ? insights.slice(0, 3).map((ins) => `
                        <div class="signal-row">
                          <p class="signal-meta">${esc(ins.type)}${ins.platform ? ` · ${esc(ins.platform)}` : ''}</p>
                          <p class="signal-text">${esc(ins.message)}</p>
                        </div>
                      `).join('')
                      : `<p class="meta-line">No insights triggered for the latest cycle.</p>`
                  }
                </div>
                <p class="section-label">Next-Cycle Recommendations</p>
                <div class="signal-list">
                  ${recs.slice(0, 3).map((r) => `
                    <div class="signal-row">
                      <p class="signal-meta">${esc(r.action)}${r.platform ? ` · ${esc(r.platform)}` : ''} · <span class="${r.priority === 'high' ? 'state-err' : r.priority === 'medium' ? 'state-warn' : ''}">${esc(r.priority)} priority</span></p>
                      <p class="signal-text">${esc(r.reason)}</p>
                    </div>
                  `).join('')}
                </div>
              `
          }
        </div>
      </div>
    </section>

    <section class="surface">
      <div class="surface-header">
        <h2 class="surface-title">Recent Cycles</h2>
        <button type="button" class="btn-link" data-nav="cycles">View all cycles</button>
      </div>
      ${
        recent.length === 0
          ? `<div class="empty-state"><h3>No cycles yet</h3><p>Publish a video or load sample data to get started.</p><button type="button" class="btn btn-primary" data-action="open-run-cycle">Run Cycle</button></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Cycle ID</th>
                    <th>Trigger</th>
                    <th>Timestamp</th>
                    <th>Platforms</th>
                    <th>Status</th>
                    <th class="num">Views (1h)</th>
                  </tr>
                </thead>
                <tbody>
                  ${recent.map((c) => {
                    const { live, total } = livePlatformCount(c);
                    const hasErrors = (c.errors || []).length > 0;
                    return `
                      <tr class="clickable" data-open-cycle="${esc(c.cycle_id)}">
                        <td class="mono">${esc(shortId(c.cycle_id))}</td>
                        <td>${esc(c.trigger_source || 'manual')}</td>
                        <td class="tabular">${esc(fmtDate(c.timestamp_utc))}</td>
                        <td>${Object.keys(c.platforms || {}).join(' · ') || '—'}</td>
                        <td><span class="${hasErrors ? 'state-warn' : 'state-ok'}">${hasErrors ? `${c.errors.length} error(s)` : `${live}/${total} live`}</span></td>
                        <td class="num mono">${fmtNum(totalViews(c))}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </section>
  `;
}

function renderVideos() {
  const q = state.videoSearch.trim().toLowerCase();
  const filtered = state.videos.filter((v) => {
    if (!q) return true;
    const tags = Array.isArray(v.tags) ? v.tags.join(' ') : String(v.tags || '');
    return `${v.title} ${v.description} ${tags}`.toLowerCase().includes(q);
  });

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Video Library</h1>
        <p class="page-subtitle">Store videos, import spreadsheets in bulk, verify platform fit, and publish multiple clips together.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-open-bulk-import">Bulk Import</button>
        <button type="button" class="btn btn-primary" data-action="open-add-video">Add Video</button>
      </div>
    </div>

    <div class="surface">
      <div class="surface-header">
        <div class="toolbar-left">
          <input type="search" id="video-search" class="search-input" placeholder="Search title or tags..." value="${esc(state.videoSearch)}" />
          <span class="meta-line">${filtered.length} of ${state.videos.length} videos</span>
        </div>
      </div>

      ${
        state.selectedVideoIds.length > 0
          ? `<div class="batch-bar">
              <span><strong>${state.selectedVideoIds.length}</strong> video(s) selected${state.batchProgress ? ` · ${esc(state.batchProgress)}` : ''}</span>
              <div style="display:flex; gap:8px;">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-clear-batch">Clear</button>
                <button type="button" class="btn btn-primary btn-sm" id="btn-run-batch">Batch Publish</button>
              </div>
            </div>`
          : ''
      }

      ${
        filtered.length === 0
          ? `<div class="empty-state"><h3>${state.videos.length ? 'No matching videos' : 'No videos registered'}</h3><p>${state.videos.length ? 'Adjust your search query.' : 'Add a single video or bulk import a CSV/JSON list.'}</p><div style="display:flex; gap:10px; justify-content:center;"><button type="button" class="btn btn-secondary" id="btn-open-bulk-empty">Bulk Import</button><button type="button" class="btn btn-primary" data-action="open-add-video">Add Video</button></div></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width:36px;">Sel</th>
                    <th>Title</th>
                    <th>Specs</th>
                    <th>Duration Fit</th>
                    <th>Fingerprint</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((v) => {
                    const tags = Array.isArray(v.tags) ? v.tags : [];
                    const fits = state.platforms
                      .filter((p) => Number(v.duration || 0) <= p.maxDuration)
                      .map((p) => p.name);
                    const tooLong = state.platforms
                      .filter((p) => Number(v.duration || 0) > p.maxDuration)
                      .map((p) => p.name);
                    const checked = state.selectedVideoIds.includes(v.id);
                    return `
                      <tr>
                        <td><input type="checkbox" aria-label="Select ${esc(v.title)}" data-batch-video="${esc(v.id)}" ${checked ? 'checked' : ''} /></td>
                        <td>
                          <div class="cell-primary">${esc(v.title)}</div>
                          <div class="cell-sub">${tags.length ? esc(tags.join(' · ')) : esc(v.description || 'No description')}</div>
                        </td>
                        <td class="mono">${v.width}×${v.height} · ${v.duration}s · ${v.fps}fps</td>
                        <td>
                          <div>${fits.length ? esc(fits.join(', ')) : 'None'}</div>
                          ${tooLong.length ? `<div class="cell-sub state-warn">Exceeds ${esc(tooLong.join(', '))} limit</div>` : ''}
                        </td>
                        <td class="mono">${esc(shortId(v.video_fingerprint))}</td>
                        <td class="num">
                          <div class="row-actions">
                            <button type="button" class="btn btn-secondary btn-sm" data-repost-video="${esc(v.id)}">Repost</button>
                            <button type="button" class="btn-link btn-link-danger" data-delete-video="${esc(v.id)}">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function getFilteredCycles() {
  const q = state.cycleSearch.trim().toLowerCase();
  return state.cycles.filter((c) => {
    const hasErr = (c.errors || []).length > 0;
    if (state.cycleFilter === 'live' && hasErr) return false;
    if (state.cycleFilter === 'errors' && !hasErr) return false;
    if (!q) return true;
    const plats = Object.keys(c.platforms || {}).join(' ');
    return `${c.cycle_id} ${c.video_title || ''} ${c.video_fingerprint} ${plats} ${c.trigger_source || ''}`.toLowerCase().includes(q);
  });
}

function renderCycles() {
  const filtered = getFilteredCycles();

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Cycles History</h1>
        <p class="page-subtitle">Browse every publish run, compare two cycles side-by-side, inspect raw output, or export to CSV.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-compare-cycles" ${state.compareIds.length !== 2 ? 'disabled' : ''}>Compare (${state.compareIds.length}/2)</button>
        <button type="button" class="btn btn-secondary" data-action="export-csv">Export CSV</button>
      </div>
    </div>

    <div class="surface">
      <div class="surface-header">
        <div class="toolbar">
          <div class="toolbar-left">
            <input type="search" id="cycle-search" class="search-input" placeholder="Search ID, title, platform..." value="${esc(state.cycleSearch)}" />
            <div class="segmented-control" role="group" aria-label="Filter cycle status">
              <button type="button" class="seg-btn ${state.cycleFilter === 'all' ? 'active' : ''}" data-cycle-filter="all">All</button>
              <button type="button" class="seg-btn ${state.cycleFilter === 'live' ? 'active' : ''}" data-cycle-filter="live">Clean</button>
              <button type="button" class="seg-btn ${state.cycleFilter === 'errors' ? 'active' : ''}" data-cycle-filter="errors">With Errors</button>
            </div>
          </div>
        </div>
        <span class="meta-line">${fmtNum(state.cycles.length)} stored cycles</span>
      </div>

      ${
        filtered.length === 0
          ? `<div class="empty-state"><h3>No matching cycles</h3><p>Run a new publish cycle or relax your filter.</p><button type="button" class="btn btn-primary" data-action="open-run-cycle">Run Cycle</button></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 36px;">Cmp</th>
                    <th>Cycle / Video</th>
                    <th>Trigger</th>
                    <th>Timestamp</th>
                    <th>Status</th>
                    <th class="num">Views (1h)</th>
                    <th class="num">Retention</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered.map((c) => {
                    const { live, total: pTotal } = livePlatformCount(c);
                    const hasErrors = (c.errors || []).length > 0;
                    const checked = state.compareIds.includes(c.cycle_id);
                    return `
                      <tr class="clickable" data-open-cycle="${esc(c.cycle_id)}">
                        <td data-stop-prop>
                          <input type="checkbox" aria-label="Select cycle ${esc(shortId(c.cycle_id))}" data-compare-id="${esc(c.cycle_id)}" ${checked ? 'checked' : ''} />
                        </td>
                        <td>
                          <div class="cell-primary mono">${esc(shortId(c.cycle_id))}</div>
                          <div class="cell-sub">${esc(c.video_title || shortId(c.video_fingerprint))}</div>
                        </td>
                        <td>${esc(c.trigger_source || 'manual')}</td>
                        <td class="tabular">${esc(fmtDate(c.timestamp_utc))}</td>
                        <td><span class="${hasErrors ? 'state-warn' : 'state-ok'}">${hasErrors ? `${c.errors.length} error(s)` : `${live}/${pTotal} live`}</span></td>
                        <td class="num mono">${fmtNum(totalViews(c))}</td>
                        <td class="num mono">${fmtPct(c.avg_retention || 0)}</td>
                        <td class="num" data-stop-prop>
                          <div class="row-actions">
                            <button type="button" class="btn-link" data-open-cycle="${esc(c.cycle_id)}">View</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function renderSchedules() {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Repost Schedules</h1>
        <p class="page-subtitle">Queue one-time or recurring reposts. Active schedules run automatically while this tab stays open, or anytime on demand.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" id="btn-open-add-schedule">New Schedule</button>
      </div>
    </div>

    <div class="surface">
      ${
        state.schedules.length === 0
          ? `<div class="empty-state"><h3>No schedules configured</h3><p>Create a recurring queue to automatically repost your top-performing videos.</p><button type="button" class="btn btn-primary" id="btn-open-schedule-empty">New Schedule</button></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Schedule</th>
                    <th>Platforms</th>
                    <th>Cadence</th>
                    <th>Next Run</th>
                    <th>Status</th>
                    <th class="num">Runs</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.schedules.map((s) => `
                    <tr>
                      <td>
                        <div class="cell-primary">${esc(s.label)}</div>
                        <div class="cell-sub">${esc(s.videoTitle)}</div>
                      </td>
                      <td>${esc((s.platforms || []).join(' · '))}</td>
                      <td style="text-transform:capitalize;">${esc(s.cadence)}</td>
                      <td class="tabular">${s.enabled ? esc(fmtCountdown(s.nextRunAtMs)) : 'Paused'}</td>
                      <td><span class="${s.enabled ? 'state-ok' : 'state-warn'}">${s.enabled ? 'Active' : 'Paused'}</span></td>
                      <td class="num mono">${fmtNum(s.runCount || 0)}</td>
                      <td class="num">
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-run-schedule="${esc(s.id)}">Run Now</button>
                          <button type="button" class="btn-link" data-toggle-schedule="${esc(s.id)}" data-enabled="${s.enabled ? '0' : '1'}">${s.enabled ? 'Pause' : 'Resume'}</button>
                          <button type="button" class="btn-link btn-link-danger" data-delete-schedule="${esc(s.id)}">Delete</button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function renderWebhooks() {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Webhook Notifications</h1>
        <p class="page-subtitle">Notify external tools whenever a cycle finishes, encounters an error, or drops below your alert thresholds.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-primary" id="btn-open-add-webhook">Add Webhook</button>
      </div>
    </div>

    <div class="surface">
      <div class="surface-header">
        <h2 class="surface-title">Configured Endpoints</h2>
        <span class="meta-line">Internal and loopback targets are blocked</span>
      </div>
      ${
        state.webhooks.length === 0
          ? `<div class="empty-state"><h3>No webhooks registered</h3><p>Add an HTTPS endpoint to receive real-time cycle completion and error notifications.</p><button type="button" class="btn btn-primary" id="btn-open-webhook-empty">Add Webhook</button></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Label / URL</th>
                    <th>Events</th>
                    <th>Secret</th>
                    <th>Status</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.webhooks.map((w) => `
                    <tr>
                      <td>
                        <div class="cell-primary">${esc(w.label)}</div>
                        <div class="cell-sub mono">${esc(w.url)}</div>
                      </td>
                      <td>${esc((w.events || []).join(' · '))}</td>
                      <td>${w.hasSecret ? 'Configured' : 'None'}</td>
                      <td><span class="${w.enabled ? 'state-ok' : 'state-warn'}">${w.enabled ? 'Enabled' : 'Disabled'}</span></td>
                      <td class="num">
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-test-webhook="${esc(w.id)}">Test</button>
                          <button type="button" class="btn-link" data-toggle-webhook="${esc(w.id)}" data-enabled="${w.enabled ? '0' : '1'}">${w.enabled ? 'Disable' : 'Enable'}</button>
                          <button type="button" class="btn-link btn-link-danger" data-delete-webhook="${esc(w.id)}">Delete</button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>

    <div class="surface">
      <div class="surface-header">
        <h2 class="surface-title">Recent Delivery Logs</h2>
        <span class="meta-line">${state.webhookLogs.length} entries</span>
      </div>
      ${
        state.webhookLogs.length === 0
          ? `<div class="empty-state"><p>No webhook deliveries recorded yet.</p></div>`
          : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Webhook</th>
                    <th>Event</th>
                    <th>Result</th>
                    <th class="num">Status</th>
                    <th class="num">Latency</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.webhookLogs.slice(0, 20).map((log) => `
                    <tr>
                      <td>
                        <div class="cell-primary">${esc(log.webhookLabel)}</div>
                        ${log.error ? `<div class="cell-sub state-err">${esc(log.error)}</div>` : ''}
                      </td>
                      <td class="mono">${esc(log.event)}</td>
                      <td><span class="${log.success ? 'state-ok' : 'state-err'}">${log.success ? 'Delivered' : 'Failed'}</span></td>
                      <td class="num mono">${log.statusCode || '—'}</td>
                      <td class="num mono">${log.latencyMs}ms</td>
                      <td class="tabular">${esc(fmtDate(log.createdAt))}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function renderRules() {
  const r = state.rules;
  const fm = r.faultModes || {};
  const preview = state.rulesPreview;
  const latest = state.cycles[0];

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Rules &amp; Fault Testing</h1>
        <p class="page-subtitle">Set the thresholds that trigger insights and alerts, and simulate platform failures to test how your workflow responds.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-preview-rules" ${!latest ? 'disabled' : ''}>Preview on Latest Cycle</button>
        <button type="button" class="btn btn-primary" id="btn-save-rules">Save Settings</button>
      </div>
    </div>

    <div class="rules-grid">
      <form id="form-rules" class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Optimization &amp; Alert Thresholds</h2>
        </div>
        <div class="surface-body" style="display:flex; flex-direction:column; gap:14px;">
          <div class="field-grid-2">
            <label class="field">
              <span>Breakout Views</span>
              <input type="number" id="rule-breakoutViews" min="1" value="${r.breakoutViews}" />
            </label>
            <label class="field">
              <span>Breakout Score</span>
              <input type="number" id="rule-breakoutScore" step="0.1" min="0" value="${r.breakoutScore}" />
            </label>
          </div>
          <div class="field-grid-2">
            <label class="field">
              <span>Underperformer Ratio (0.05–0.95)</span>
              <input type="number" id="rule-underperformerRatio" step="0.05" min="0.05" max="0.95" value="${r.underperformerRatio}" />
            </label>
            <label class="field">
              <span>Low Retention Floor (0.05–0.95)</span>
              <input type="number" id="rule-lowRetentionFloor" step="0.05" min="0.05" max="0.95" value="${r.lowRetentionFloor}" />
            </label>
          </div>
          <div class="field-grid-2">
            <label class="field">
              <span>Republish Views Threshold</span>
              <input type="number" id="rule-republishViewsThreshold" min="0" value="${r.republishViewsThreshold}" />
            </label>
            <label class="field">
              <span>Republish Shares Threshold</span>
              <input type="number" id="rule-republishSharesThreshold" min="0" value="${r.republishSharesThreshold}" />
            </label>
          </div>
          <div class="field-grid-2">
            <label class="field">
              <span>Alert Minimum Views</span>
              <input type="number" id="rule-alertMinViews" min="0" value="${r.alertMinViews}" />
            </label>
            <label class="field">
              <span>Alert Minimum Retention (0–1)</span>
              <input type="number" id="rule-alertMinRetention" step="0.05" min="0" max="1" value="${r.alertMinRetention}" />
            </label>
          </div>
        </div>
      </form>

      <div class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Per-Platform Fault Simulator</h2>
          <button type="button" class="btn-link" id="btn-reset-faults">Reset all</button>
        </div>
        <div class="surface-body" style="display:flex; flex-direction:column; gap:12px;">
          <p class="meta-line" style="margin:0;">Inject deterministic failures on selected platforms during manual, batch, and scheduled cycles to verify error reporting, retry recommendations, and failure webhooks.</p>
          ${['youtube', 'tiktok', 'instagram', 'x', 'facebook'].map((p) => `
            <label class="field">
              <span style="text-transform:capitalize;">${p}</span>
              <select data-fault-platform="${p}">
                ${Object.entries(FAULT_LABELS).map(([k, label]) => `<option value="${k}" ${(fm[p] || 'none') === k ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </label>
          `).join('')}
        </div>
      </div>
    </div>

    ${
      preview
        ? `
          <div class="surface">
            <div class="surface-header">
              <h2 class="surface-title">Rule Preview Against Latest Cycle</h2>
              <span class="meta-line mono">${esc(shortId(latest.cycle_id))}</span>
            </div>
            <div class="surface-body overview-split">
              <div>
                <p class="section-label">Insights (${preview.optimization_insights.length})</p>
                <div class="signal-list">
                  ${preview.optimization_insights.length ? preview.optimization_insights.map((i) => `<div class="signal-row"><p class="signal-meta">${esc(i.type)} · ${esc(i.platform || '')}</p><p class="signal-text">${esc(i.message)}</p></div>`).join('') : '<p class="meta-line">No insights triggered.</p>'}
                </div>
              </div>
              <div>
                <p class="section-label">Threshold Alerts (${preview.alerts.length})</p>
                <div class="signal-list">
                  ${preview.alerts.length ? preview.alerts.map((a) => `<div class="signal-row"><p class="signal-meta state-warn">${esc(a.platform)} · ${esc(a.metric)}</p><p class="signal-text">${esc(a.message)}</p></div>`).join('') : '<p class="meta-line">No alerts breached.</p>'}
                </div>
              </div>
            </div>
          </div>
        `
        : ''
    }
  `;
}

function renderValidator() {
  const res = state.validatorResult;
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Cycle JSON Validator</h1>
        <p class="page-subtitle">Paste any cycle JSON record to confirm it matches CycleTrack's required format before saving or importing.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-load-latest">Load Latest Cycle</button>
        <button type="button" class="btn btn-primary" id="btn-validate-json">Validate JSON</button>
      </div>
    </div>

    <div class="validator-grid">
      <div class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Payload Input</h2>
          <button type="button" class="btn-link" id="btn-format-json">Format JSON</button>
        </div>
        <div class="surface-body">
          <textarea id="validator-input" class="code-editor" spellcheck="false" placeholder='Paste cycle JSON here, or click "Load Latest Cycle".'>${esc(state.validatorInput)}</textarea>
        </div>
      </div>

      <div class="surface">
        <div class="surface-header">
          <h2 class="surface-title">Validation Result</h2>
        </div>
        <div class="surface-body">
          ${
            !res
              ? `<p class="meta-line">Submit a JSON payload to verify UUID, SHA-256 fingerprint, ISO timestamp, platform entries, and metrics bounds.</p>`
              : res.valid
                ? `
                  <p class="state-ok" style="margin:0 0 8px;">Valid cycle envelope</p>
                  <dl class="kv-list" style="margin-bottom: 14px;">
                    <dt>Cycle ID</dt><dd>${esc(shortId(res.cycle.cycle_id))}</dd>
                    <dt>Platforms</dt><dd>${Object.keys(res.cycle.platforms || {}).length}</dd>
                    <dt>Insights</dt><dd>${(res.cycle.optimization_insights || []).length}</dd>
                    <dt>Recommendations</dt><dd>${(res.cycle.next_cycle_recommendations || []).length}</dd>
                  </dl>
                  <pre class="json-pre">${esc(JSON.stringify(res.cycle, null, 2))}</pre>
                `
                : `
                  <p class="state-err" style="margin:0 0 8px;">Validation failed: ${esc(res.message)}</p>
                  <div class="signal-list">
                    ${
                      Array.isArray(res.issues)
                        ? res.issues.map((issue) => `
                          <div class="signal-row">
                            <p class="signal-meta mono">${esc((issue.path || []).join('.') || '(root)')}</p>
                            <p class="signal-text">${esc(issue.message)}</p>
                          </div>
                        `).join('')
                        : `<p class="signal-text">${esc(String(res.issues || ''))}</p>`
                    }
                  </div>
                `
          }
        </div>
      </div>
    </div>
  `;
}

function renderPlatforms() {
  const o = computeOverview(state.cycles, state.videos);
  const breakdownMap = Object.fromEntries((o.platformBreakdown || []).map((b) => [b.platform, b]));
  const fm = state.rules.faultModes || {};

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Platforms &amp; Adapters</h1>
        <p class="page-subtitle">See supported aspect ratios, duration limits, connection modes, and any active fault simulations for each platform.</p>
      </div>
    </div>

    <div class="platform-grid">
      ${state.platforms.map((p) => {
        const stats = breakdownMap[p.name] || { pubs: 0, views: 0, avgRetention: 0 };
        const fault = fm[p.name] || 'none';
        return `
          <article class="platform-card">
            <div class="platform-card-head">
              <h2 class="platform-card-name">${esc(p.name)}</h2>
              <span class="${p.configured ? 'state-ok' : 'state-warn'}" style="font-size:12px;">${p.configured ? 'Live API' : 'Simulated'}</span>
            </div>
            <dl class="kv-list">
              <dt>Variant</dt><dd>${esc(p.variantId)}</dd>
              <dt>Aspect Ratio</dt><dd>${esc(p.aspect)}</dd>
              <dt>Max Duration</dt><dd>${p.maxDuration}s</dd>
              <dt>Fault Mode</dt><dd class="${fault !== 'none' ? 'state-warn' : ''}">${esc(FAULT_LABELS[fault] || fault)}</dd>
              <dt>Publications</dt><dd>${fmtNum(stats.pubs)}</dd>
              <dt>Views (1h)</dt><dd>${fmtNum(stats.views)}</dd>
              <dt>Avg Retention</dt><dd>${fmtPct(stats.avgRetention)}</dd>
            </dl>
            <div style="border-top: 1px solid var(--border-hairline); padding-top: 10px;">
              <p class="meta-line" style="margin-bottom:4px;">Environment variables</p>
              <p class="mono" style="margin:0; font-size:11px; color:var(--text-secondary);">${esc((p.envVars || []).join(', ') || 'None')}</p>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function render() {
  if (!state.authReady || !state.user) return;
  if (state.loading && state.videos.length === 0 && state.cycles.length === 0) {
    els.content.innerHTML = renderLoading();
    return;
  }
  if (state.error) {
    els.content.innerHTML = `
      <div class="surface">
        <div class="empty-state">
          <h3>Could not load workspace data</h3>
          <p>${esc(state.error)}</p>
          <button type="button" class="btn btn-primary" id="btn-retry-load">Retry</button>
        </div>
      </div>
    `;
    document.getElementById('btn-retry-load')?.addEventListener('click', loadCloudData);
    return;
  }

  let html = '';
  if (state.view === 'overview') html = renderOverview();
  else if (state.view === 'videos') html = renderVideos();
  else if (state.view === 'cycles') html = renderCycles();
  else if (state.view === 'schedules') html = renderSchedules();
  else if (state.view === 'webhooks') html = renderWebhooks();
  else if (state.view === 'rules') html = renderRules();
  else if (state.view === 'validator') html = renderValidator();
  else if (state.view === 'platforms') html = renderPlatforms();

  els.content.innerHTML = html;
  bindDynamicHandlers();
}

function readRulesFormValues() {
  const faultModes = {};
  els.content.querySelectorAll('[data-fault-platform]').forEach((sel) => {
    faultModes[sel.dataset.faultPlatform] = sel.value;
  });
  return {
    breakoutViews: Number(document.getElementById('rule-breakoutViews')?.value ?? state.rules.breakoutViews),
    breakoutScore: Number(document.getElementById('rule-breakoutScore')?.value ?? state.rules.breakoutScore),
    underperformerRatio: Number(document.getElementById('rule-underperformerRatio')?.value ?? state.rules.underperformerRatio),
    lowRetentionFloor: Number(document.getElementById('rule-lowRetentionFloor')?.value ?? state.rules.lowRetentionFloor),
    republishViewsThreshold: Number(document.getElementById('rule-republishViewsThreshold')?.value ?? state.rules.republishViewsThreshold),
    republishSharesThreshold: Number(document.getElementById('rule-republishSharesThreshold')?.value ?? state.rules.republishSharesThreshold),
    alertMinViews: Number(document.getElementById('rule-alertMinViews')?.value ?? state.rules.alertMinViews),
    alertMinRetention: Number(document.getElementById('rule-alertMinRetention')?.value ?? state.rules.alertMinRetention),
    faultModes: Object.keys(faultModes).length ? faultModes : state.rules.faultModes,
  };
}

function bindDynamicHandlers() {
  els.content.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => setView(el.dataset.nav));
  });
  els.content.querySelectorAll('[data-action="open-run-cycle"]').forEach((el) => {
    el.addEventListener('click', openRunCycleModal);
  });
  els.content.querySelectorAll('[data-action="export-csv"]').forEach((el) => {
    el.addEventListener('click', exportCyclesCsv);
  });
  els.content.querySelectorAll('[data-action="open-add-video"]').forEach((el) => {
    el.addEventListener('click', () => {
      els.videoFormError.hidden = true;
      els.modalAddVideo.hidden = false;
      document.getElementById('video-title').focus();
    });
  });

  document.getElementById('btn-seed-samples')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    await seedSampleData();
  });

  // Trend controls
  els.content.querySelectorAll('[data-trend-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.trendMetric = btn.dataset.trendMetric;
      render();
    });
  });
  els.content.querySelectorAll('[data-trend-window]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.trendWindow = btn.dataset.trendWindow;
      render();
    });
  });
  els.content.querySelectorAll('[data-toggle-plat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.togglePlat;
      if (state.visiblePlatforms.includes(p)) {
        if (state.visiblePlatforms.length > 1) {
          state.visiblePlatforms = state.visiblePlatforms.filter((x) => x !== p);
        }
      } else {
        state.visiblePlatforms = [...state.visiblePlatforms, p];
      }
      render();
    });
  });

  const trendTooltip = document.getElementById('trend-tooltip');
  if (trendTooltip) {
    els.content.querySelectorAll('.trend-pt').forEach((pt) => {
      const show = () => {
        trendTooltip.textContent = pt.dataset.tip;
      };
      pt.addEventListener('mouseenter', show);
      pt.addEventListener('focus', show);
    });
  }

  const chartTooltip = document.getElementById('chart-tooltip');
  if (chartTooltip) {
    els.content.querySelectorAll('.chart-bar-group').forEach((bar) => {
      const show = () => {
        chartTooltip.textContent = `${bar.dataset.platform}: ${fmtNum(bar.dataset.views)} views · ${bar.dataset.ret} retention · ${bar.dataset.eng} engagement`;
      };
      bar.addEventListener('mouseenter', show);
      bar.addEventListener('focus', show);
    });
  }

  // Stop prop & cycle drawer
  els.content.querySelectorAll('[data-stop-prop]').forEach((el) => {
    el.addEventListener('click', (e) => e.stopPropagation());
  });
  els.content.querySelectorAll('[data-open-cycle]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      openCycleDrawer(el.dataset.openCycle);
    });
  });

  // Videos & Batch Publish
  ['btn-open-bulk-import', 'btn-open-bulk-empty'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => {
      els.bulkError.hidden = true;
      els.bulkPreviewContainer.innerHTML = '';
      els.btnCommitBulk.disabled = true;
      state.bulkPreview = null;
      els.modalBulkImport.hidden = false;
    });
  });

  els.content.querySelectorAll('[data-batch-video]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.batchVideo;
      if (cb.checked) {
        if (!state.selectedVideoIds.includes(id)) state.selectedVideoIds.push(id);
      } else {
        state.selectedVideoIds = state.selectedVideoIds.filter((x) => x !== id);
      }
      render();
    });
  });

  document.getElementById('btn-clear-batch')?.addEventListener('click', () => {
    state.selectedVideoIds = [];
    state.batchProgress = '';
    render();
  });

  document.getElementById('btn-run-batch')?.addEventListener('click', async () => {
    const ids = [...state.selectedVideoIds];
    const plats = state.platforms.map((p) => p.name);
    let done = 0;
    for (const id of ids) {
      const video = state.videos.find((v) => v.id === id);
      if (!video) continue;
      state.batchProgress = `Publishing ${done + 1} of ${ids.length}...`;
      render();
      try {
        await executeCycleWorkflow(video, plats, 'batch');
      } catch (err) {
        toast(`Batch error on ${video.title}: ${friendlyError(err)}`);
      }
      done += 1;
    }
    state.selectedVideoIds = [];
    state.batchProgress = '';
    toast(`Batch complete: ${done} cycle(s) published`);
    await loadCloudData();
  });

  els.content.querySelectorAll('[data-repost-video]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const video = state.videos.find((v) => v.id === btn.dataset.repostVideo);
      if (!video) return;
      btn.disabled = true;
      try {
        const cycle = await executeCycleWorkflow(video, state.platforms.map((p) => p.name), 'repost');
        toast('Repost cycle completed');
        await loadCloudData();
        openCycleDrawer(cycle.cycle_id);
      } catch (err) {
        toast(friendlyError(err));
      } finally {
        btn.disabled = false;
      }
    });
  });

  els.content.querySelectorAll('[data-delete-video]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteUserVideo(state.user.uid, btn.dataset.deleteVideo);
        state.selectedVideoIds = state.selectedVideoIds.filter((x) => x !== btn.dataset.deleteVideo);
        toast('Video deleted');
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      }
    });
  });

  const videoSearch = document.getElementById('video-search');
  if (videoSearch) {
    videoSearch.addEventListener('input', (e) => {
      state.videoSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('video-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }

  // Cycles
  const cycleSearch = document.getElementById('cycle-search');
  if (cycleSearch) {
    cycleSearch.addEventListener('input', (e) => {
      state.cycleSearch = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const next = document.getElementById('cycle-search');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
  }
  els.content.querySelectorAll('[data-cycle-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cycleFilter = btn.dataset.cycleFilter;
      render();
    });
  });
  els.content.querySelectorAll('[data-compare-id]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.compareId;
      if (cb.checked) {
        if (state.compareIds.length >= 2) state.compareIds.shift();
        state.compareIds.push(id);
      } else {
        state.compareIds = state.compareIds.filter((x) => x !== id);
      }
      render();
    });
  });
  document.getElementById('btn-compare-cycles')?.addEventListener('click', openCompareModal);

  // Schedules
  ['btn-open-add-schedule', 'btn-open-schedule-empty'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', openAddScheduleModal);
  });
  els.content.querySelectorAll('[data-run-schedule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sch = state.schedules.find((s) => s.id === btn.dataset.runSchedule);
      if (!sch) return;
      btn.disabled = true;
      try {
        await runSingleSchedule(sch);
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      } finally {
        btn.disabled = false;
      }
    });
  });
  els.content.querySelectorAll('[data-toggle-schedule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await toggleUserSchedule(state.user.uid, btn.dataset.toggleSchedule, btn.dataset.enabled === '1');
        toast(btn.dataset.enabled === '1' ? 'Schedule resumed' : 'Schedule paused');
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      }
    });
  });
  els.content.querySelectorAll('[data-delete-schedule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteUserSchedule(state.user.uid, btn.dataset.deleteSchedule);
        toast('Schedule deleted');
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      }
    });
  });

  // Webhooks
  ['btn-open-add-webhook', 'btn-open-webhook-empty'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => {
      els.webhookFormError.hidden = true;
      els.modalAddWebhook.hidden = false;
      document.getElementById('webhook-label').focus();
    });
  });
  els.content.querySelectorAll('[data-test-webhook]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const hook = state.webhooks.find((w) => w.id === btn.dataset.testWebhook);
      if (!hook) return;
      btn.disabled = true;
      try {
        const res = await api('/api/webhooks/dispatch', {
          method: 'POST',
          body: JSON.stringify({
            url: hook.url,
            event: 'test.ping',
            payload: { test: true, source: 'CycleTrack' },
            secret: hook.secretValue || '',
          }),
        });
        await createUserWebhookLog(state.user.uid, {
          webhookId: hook.id,
          webhookLabel: hook.label,
          event: 'test.ping',
          statusCode: res.data.statusCode,
          success: res.data.success,
          latencyMs: res.data.latencyMs,
          error: res.data.error,
        });
        toast(res.data.success ? 'Test webhook delivered' : `Delivery failed: ${res.data.error}`);
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      } finally {
        btn.disabled = false;
      }
    });
  });
  els.content.querySelectorAll('[data-toggle-webhook]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await toggleUserWebhook(state.user.uid, btn.dataset.toggleWebhook, btn.dataset.enabled === '1');
        toast('Webhook updated');
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      }
    });
  });
  els.content.querySelectorAll('[data-delete-webhook]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await deleteUserWebhook(state.user.uid, btn.dataset.deleteWebhook);
        toast('Webhook removed');
        await loadCloudData();
      } catch (err) {
        toast(friendlyError(err));
      }
    });
  });

  // Rules & Simulator
  document.getElementById('btn-save-rules')?.addEventListener('click', async () => {
    const next = readRulesFormValues();
    try {
      await saveUserRulesSettings(state.user.uid, next);
      state.rules = { ...state.rules, ...next };
      toast('Rules and fault simulator saved');
      render();
    } catch (err) {
      toast(friendlyError(err));
    }
  });
  document.getElementById('btn-reset-faults')?.addEventListener('click', () => {
    els.content.querySelectorAll('[data-fault-platform]').forEach((sel) => {
      sel.value = 'none';
    });
  });
  document.getElementById('btn-preview-rules')?.addEventListener('click', async () => {
    const latest = state.cycles[0];
    if (!latest) return;
    const draft = readRulesFormValues();
    try {
      const res = await api('/api/cycles/preview-rules', {
        method: 'POST',
        body: JSON.stringify({ platforms: latest.platforms, rules: draft }),
      });
      state.rules = { ...state.rules, ...draft };
      state.rulesPreview = res.data;
      render();
    } catch (err) {
      toast(friendlyError(err));
    }
  });

  // Validator
  document.getElementById('validator-input')?.addEventListener('input', (e) => {
    state.validatorInput = e.target.value;
  });
  document.getElementById('btn-load-latest')?.addEventListener('click', () => {
    if (!state.cycles.length) {
      toast('No cycles available yet');
      return;
    }
    const { ownerId: _o, createdAt: _c, id: _i, video_id: _vid, video_title: _vt, trigger_source: _ts, total_views: _tv, avg_retention: _ar, engagement_rate: _er, has_errors: _he, ...envelope } = state.cycles[0];
    state.validatorInput = JSON.stringify(envelope, null, 2);
    state.validatorResult = null;
    render();
  });
  document.getElementById('btn-format-json')?.addEventListener('click', () => {
    try {
      state.validatorInput = JSON.stringify(JSON.parse(state.validatorInput || '{}'), null, 2);
      render();
    } catch {
      toast('Invalid JSON syntax');
    }
  });
  document.getElementById('btn-validate-json')?.addEventListener('click', async () => {
    let parsed;
    try {
      parsed = JSON.parse(state.validatorInput);
    } catch (err) {
      state.validatorResult = { valid: false, message: 'JSON syntax error', issues: err.message };
      render();
      return;
    }
    try {
      const res = await api('/api/cycles/validate', { method: 'POST', body: JSON.stringify(parsed) });
      state.validatorResult = { valid: true, cycle: res.data.cycle };
    } catch (err) {
      state.validatorResult = { valid: false, message: err.message, issues: err.details || [] };
    }
    render();
  });
}

async function runSingleSchedule(sch) {
  const video = state.videos.find((v) => v.id === sch.videoId);
  if (!video) {
    toast('Linked video no longer exists');
    return;
  }
  const cycle = await executeCycleWorkflow(video, sch.platforms, 'schedule');
  await recordScheduleRun(state.user.uid, sch, cycle.cycle_id);
  toast(`Schedule "${sch.label}" ran`);
}

function parseBulkInput(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];
  const parseLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });
    return obj;
  });
}

function openRunCycleModal() {
  els.cycleFormError.hidden = true;
  els.cycleVideoSelect.innerHTML = state.videos.length
    ? state.videos.map((v) => `<option value="${esc(v.id)}">${esc(v.title)} (${v.duration}s · ${v.width}×${v.height})</option>`).join('')
    : `<option value="">No library videos — switch to Inline Video</option>`;

  els.cyclePlatformsGrid.innerHTML = state.platforms
    .map((p) => {
      const fault = state.rules.faultModes?.[p.name] || 'none';
      return `
      <label class="check-option">
        <input type="checkbox" name="platform" value="${esc(p.name)}" checked />
        <span>
          <span class="check-option-title">${esc(p.name)}</span>
          <span class="check-option-meta">${esc(p.aspect)} · max ${p.maxDuration}s${fault !== 'none' ? ` · ${esc(FAULT_LABELS[fault])}` : ''}</span>
        </span>
      </label>
    `;
    })
    .join('');

  const faults = activeFaultSummary();
  if (faults.length > 0) {
    els.cycleFaultNotice.textContent = `Fault simulator active: ${faults.join(' · ')}`;
    els.cycleFaultNotice.hidden = false;
  } else {
    els.cycleFaultNotice.hidden = true;
  }

  setSourceMode(state.videos.length ? state.sourceMode : 'inline');
  els.modalRunCycle.hidden = false;
}

function openAddScheduleModal() {
  els.scheduleFormError.hidden = true;
  if (!state.videos.length) {
    toast('Add at least one video before creating a schedule');
    return;
  }
  els.scheduleVideoSelect.innerHTML = state.videos
    .map((v) => `<option value="${esc(v.id)}">${esc(v.title)} (${v.duration}s)</option>`)
    .join('');
  els.schedulePlatformsGrid.innerHTML = state.platforms
    .map((p) => `
      <label class="check-option">
        <input type="checkbox" name="sch-platform" value="${esc(p.name)}" checked />
        <span>
          <span class="check-option-title">${esc(p.name)}</span>
          <span class="check-option-meta">${esc(p.aspect)} · max ${p.maxDuration}s</span>
        </span>
      </label>
    `)
    .join('');
  els.modalAddSchedule.hidden = false;
}

function setSourceMode(mode) {
  state.sourceMode = mode;
  document.querySelectorAll('[data-source-mode]').forEach((btn) => {
    const active = btn.dataset.sourceMode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.getElementById('source-library-fields').hidden = mode !== 'library';
  document.getElementById('source-inline-fields').hidden = mode !== 'inline';
}

function openCycleDrawer(id) {
  const cycle = state.cycles.find((c) => c.cycle_id === id || c.id === id);
  if (!cycle) return;
  state.activeCycle = cycle;
  els.drawerTitle.textContent = `Cycle ${shortId(cycle.cycle_id)}`;
  els.drawerSubtitle.textContent = `${fmtDate(cycle.timestamp_utc)} · ${cycle.trigger_source || 'manual'} · ${shortId(cycle.video_fingerprint)}`;

  const platformRows = Object.entries(cycle.platforms || {})
    .map(([name, entry]) => {
      const m = entry.metrics_1h || {};
      return `
        <tr>
          <td style="text-transform:capitalize; font-weight:500;">${esc(name)}<div class="cell-sub mono">${esc(entry.variant_id)}</div></td>
          <td><span class="${entry.status === 'failed' ? 'state-err' : 'state-ok'}">${esc(entry.status)}</span>${m._simulated ? '<div class="cell-sub">simulated</div>' : ''}</td>
          <td class="num mono">${fmtNum(m.views)}</td>
          <td class="num mono">${fmtNum(m.likes)}</td>
          <td class="num mono">${fmtNum(m.shares)}</td>
          <td class="num mono">${m.retentionRate != null ? fmtPct(m.retentionRate) : '—'}</td>
        </tr>
      `;
    })
    .join('');

  els.drawerBody.innerHTML = `
    <div>
      <p class="section-label">Platform Metrics (First Hour)</p>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Platform</th>
              <th>Status</th>
              <th class="num">Views</th>
              <th class="num">Likes</th>
              <th class="num">Shares</th>
              <th class="num">Retention</th>
            </tr>
          </thead>
          <tbody>${platformRows}</tbody>
        </table>
      </div>
    </div>
    ${
      (cycle.errors || []).length
        ? `<div><p class="section-label state-err">Errors (${cycle.errors.length})</p><div class="signal-list">${cycle.errors.map((e) => `<div class="signal-row"><p class="signal-meta">${esc(e.platform)}${e.code ? ` · ${esc(e.code)}` : ''}</p><p class="signal-text">${esc(e.message)}</p></div>`).join('')}</div></div>`
        : ''
    }
    <div>
      <p class="section-label">Optimization Insights</p>
      <div class="signal-list">
        ${(cycle.optimization_insights || []).length ? cycle.optimization_insights.map((ins) => `<div class="signal-row"><p class="signal-meta">${esc(ins.type)}${ins.platform ? ` · ${esc(ins.platform)}` : ''}</p><p class="signal-text">${esc(ins.message)}</p></div>`).join('') : '<p class="meta-line">No insights generated.</p>'}
      </div>
    </div>
    <div>
      <p class="section-label">Next-Cycle Recommendations</p>
      <div class="signal-list">
        ${(cycle.next_cycle_recommendations || []).map((r) => `<div class="signal-row"><p class="signal-meta">${esc(r.action)}${r.platform ? ` · ${esc(r.platform)}` : ''} · ${esc(r.priority)} priority</p><p class="signal-text">${esc(r.reason)}</p></div>`).join('')}
      </div>
    </div>
    <div>
      <p class="section-label">Raw Cycle Envelope</p>
      <pre class="json-pre">${esc(JSON.stringify(cleanEnvelope(cycle), null, 2))}</pre>
    </div>
  `;
  els.drawerCycle.hidden = false;
}

function cleanEnvelope(cycle) {
  return {
    cycle_id: cycle.cycle_id,
    video_fingerprint: cycle.video_fingerprint,
    timestamp_utc: cycle.timestamp_utc,
    platforms: cycle.platforms || {},
    errors: cycle.errors || [],
    optimization_insights: cycle.optimization_insights || [],
    next_cycle_recommendations: cycle.next_cycle_recommendations || [],
  };
}

function openCompareModal() {
  const [aId, bId] = state.compareIds;
  const a = state.cycles.find((c) => c.cycle_id === aId);
  const b = state.cycles.find((c) => c.cycle_id === bId);
  if (!a || !b) return;
  const platforms = Array.from(new Set([...Object.keys(a.platforms || {}), ...Object.keys(b.platforms || {})]));
  const rows = platforms
    .map((p) => {
      const ma = (a.platforms[p] && a.platforms[p].metrics_1h) || {};
      const mb = (b.platforms[p] && b.platforms[p].metrics_1h) || {};
      const va = Number(ma.views || 0);
      const vb = Number(mb.views || 0);
      const diff = vb - va;
      return `
        <tr>
          <td style="text-transform:capitalize; font-weight:500;">${esc(p)}</td>
          <td class="num mono">${fmtNum(va)}</td>
          <td class="num mono">${fmtNum(vb)}</td>
          <td class="num mono ${diff > 0 ? 'state-ok' : diff < 0 ? 'state-err' : ''}">${diff > 0 ? '+' : ''}${fmtNum(diff)}</td>
          <td class="num mono">${ma.retentionRate != null ? fmtPct(ma.retentionRate) : '—'}</td>
          <td class="num mono">${mb.retentionRate != null ? fmtPct(mb.retentionRate) : '—'}</td>
        </tr>
      `;
    })
    .join('');

  els.modalCompareBody.innerHTML = `
    <p class="meta-line">Cycle A: <span class="mono">${esc(shortId(a.cycle_id))}</span> (${esc(fmtDate(a.timestamp_utc))}) · Cycle B: <span class="mono">${esc(shortId(b.cycle_id))}</span> (${esc(fmtDate(b.timestamp_utc))})</p>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Platform</th><th class="num">Views A</th><th class="num">Views B</th><th class="num">Delta</th><th class="num">Retention A</th><th class="num">Retention B</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
  els.modalCompare.hidden = false;
}

async function triggerGoogleSignIn(triggerBtn) {
  els.authError.hidden = true;
  if (triggerBtn) triggerBtn.disabled = true;
  els.btnGoogleSignIn.disabled = true;
  try {
    await signInWithGoogle();
  } catch (err) {
    els.authError.textContent = friendlyError(err);
    els.authError.hidden = false;
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
    els.btnGoogleSignIn.disabled = false;
  }
}

function toggleColorTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem('cycletrack-theme', isDark ? 'dark' : 'light');
  } catch {}
}

// Static Event Bindings
els.btnGoogleSignIn.addEventListener('click', (e) => triggerGoogleSignIn(e.currentTarget));
document.querySelectorAll('[data-action="google-signin"]').forEach((btn) => {
  btn.addEventListener('click', (e) => triggerGoogleSignIn(e.currentTarget));
});

els.btnSignOut.addEventListener('click', async () => {
  await logOut();
});

els.btnExportCsvSidebar.addEventListener('click', exportCyclesCsv);

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});
els.mobileMenuBtn.addEventListener('click', () => {
  els.sidebar.classList.add('open');
  els.sidebarBackdrop.classList.add('open');
});
els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

els.themeToggle.addEventListener('click', toggleColorTheme);
document.querySelectorAll('[data-action="toggle-theme"]').forEach((btn) => {
  btn.addEventListener('click', toggleColorTheme);
});

els.btnRunCycleTop.addEventListener('click', openRunCycleModal);

document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.closeModal).hidden = true;
  });
});
document.querySelectorAll('.modal-overlay').forEach((overlay) => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.hidden = true;
  });
});
document.querySelectorAll('[data-source-mode]').forEach((btn) => {
  btn.addEventListener('click', () => setSourceMode(btn.dataset.sourceMode));
});

els.btnCloseDrawer.addEventListener('click', () => {
  els.drawerCycle.hidden = true;
});
els.drawerCycle.addEventListener('click', (e) => {
  if (e.target === els.drawerCycle) els.drawerCycle.hidden = true;
});

els.btnCopyCycleJson.addEventListener('click', async () => {
  if (!state.activeCycle) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(cleanEnvelope(state.activeCycle), null, 2));
    toast('Cycle JSON copied');
  } catch {
    toast('Copy blocked by browser');
  }
});

els.btnDownloadCycleJson.addEventListener('click', () => {
  if (!state.activeCycle) return;
  const blob = new Blob([JSON.stringify(cleanEnvelope(state.activeCycle), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cycle-${state.activeCycle.cycle_id}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

els.btnDeleteCycle.addEventListener('click', async () => {
  if (!state.activeCycle) return;
  try {
    await deleteUserCycle(state.user.uid, state.activeCycle.cycle_id);
    els.drawerCycle.hidden = true;
    state.compareIds = state.compareIds.filter((id) => id !== state.activeCycle.cycle_id);
    state.activeCycle = null;
    toast('Cycle deleted');
    await loadCloudData();
  } catch (err) {
    toast(friendlyError(err));
  }
});

els.formRunCycle.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.cycleFormError.hidden = true;
  const platforms = Array.from(els.cyclePlatformsGrid.querySelectorAll('input[name="platform"]:checked')).map((i) => i.value);
  if (!platforms.length) {
    els.cycleFormError.textContent = 'Select at least one platform.';
    els.cycleFormError.hidden = false;
    return;
  }

  let video;
  if (state.sourceMode === 'library') {
    video = state.videos.find((v) => v.id === els.cycleVideoSelect.value);
    if (!video) {
      els.cycleFormError.textContent = 'Select a video or switch to Inline Video.';
      els.cycleFormError.hidden = false;
      return;
    }
  } else {
    const title = document.getElementById('inline-title').value.trim();
    if (!title) {
      els.cycleFormError.textContent = 'Enter a video title.';
      els.cycleFormError.hidden = false;
      return;
    }
    video = {
      title,
      file_path: document.getElementById('inline-path').value.trim() || 'https://cdn.example.com/inline.mp4',
      duration: Number(document.getElementById('inline-duration').value) || 30,
      width: Number(document.getElementById('inline-width').value) || 1080,
      height: Number(document.getElementById('inline-height').value) || 1920,
      fps: 30,
    };
  }

  const submitBtn = document.getElementById('btn-submit-cycle');
  submitBtn.disabled = true;
  try {
    const cycle = await executeCycleWorkflow(video, platforms, 'manual');
    els.modalRunCycle.hidden = true;
    toast('Publish cycle completed');
    await loadCloudData();
    openCycleDrawer(cycle.cycle_id);
  } catch (err) {
    els.cycleFormError.textContent = friendlyError(err);
    els.cycleFormError.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});

els.formAddVideo.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.videoFormError.hidden = true;
  const title = document.getElementById('video-title').value.trim();
  if (!title) {
    els.videoFormError.textContent = 'Title is required.';
    els.videoFormError.hidden = false;
    return;
  }
  const submitBtn = document.getElementById('btn-submit-video');
  submitBtn.disabled = true;
  try {
    const draft = {
      title,
      description: document.getElementById('video-description').value.trim(),
      file_path: document.getElementById('video-file-path').value.trim(),
      tags: document.getElementById('video-tags').value,
      duration: Number(document.getElementById('video-duration').value) || 30,
      width: Number(document.getElementById('video-width').value) || 1080,
      height: Number(document.getElementById('video-height').value) || 1920,
      fps: Number(document.getElementById('video-fps').value) || 30,
    };
    const val = await api('/api/videos/bulk-validate', {
      method: 'POST',
      body: JSON.stringify({ videos: [draft] }),
    });
    if (val.data.invalid.length > 0) {
      els.videoFormError.textContent = val.data.invalid[0].reason;
      els.videoFormError.hidden = false;
      return;
    }
    await createUserVideo(state.user.uid, val.data.valid[0].video);
    els.formAddVideo.reset();
    els.modalAddVideo.hidden = true;
    toast('Video saved to cloud library');
    await loadCloudData();
  } catch (err) {
    els.videoFormError.textContent = friendlyError(err);
    els.videoFormError.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});

// Bulk import handlers
els.bulkFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  els.bulkInput.value = await file.text();
});

document.getElementById('btn-load-bulk-sample').addEventListener('click', () => {
  els.bulkInput.value = [
    'title,file_path,duration,width,height,fps,tags',
    'Hook test A,https://cdn.example.com/hook-a.mp4,28,1080,1920,30,hook|vertical',
    'Feature spotlight,https://cdn.example.com/feature.mp4,75,1920,1080,30,product|demo',
    'Square recap,https://cdn.example.com/recap.mp4,55,1080,1080,30,recap',
  ].join('\n');
});

document.getElementById('btn-preview-bulk').addEventListener('click', async () => {
  els.bulkError.hidden = true;
  let rows;
  try {
    rows = parseBulkInput(els.bulkInput.value);
  } catch (err) {
    els.bulkError.textContent = `Parse error: ${err.message}`;
    els.bulkError.hidden = false;
    return;
  }
  if (!rows.length) {
    els.bulkError.textContent = 'Paste CSV or JSON rows first.';
    els.bulkError.hidden = false;
    return;
  }
  try {
    const res = await api('/api/videos/bulk-validate', {
      method: 'POST',
      body: JSON.stringify({ videos: rows }),
    });
    state.bulkPreview = res.data;
    els.btnCommitBulk.disabled = res.data.valid.length === 0;
    els.bulkPreviewContainer.innerHTML = `
      <p class="meta-line">Valid: <strong>${res.data.valid.length}</strong> · Invalid: <strong class="${res.data.invalid.length ? 'state-err' : ''}">${res.data.invalid.length}</strong></p>
      <div class="table-scroll" style="max-height:180px;">
        <table class="data-table">
          <thead><tr><th>Row</th><th>Title</th><th>Result</th><th>Fits</th></tr></thead>
          <tbody>
            ${res.data.valid.map((v) => `<tr><td class="mono">${v.index + 1}</td><td>${esc(v.video.title)}</td><td class="state-ok">Valid</td><td>${esc(v.fittingPlatforms.join(', '))}</td></tr>`).join('')}
            ${res.data.invalid.map((inv) => `<tr><td class="mono">${inv.index + 1}</td><td>${esc(inv.title || '—')}</td><td class="state-err">${esc(inv.reason)}</td><td>—</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    els.bulkError.textContent = friendlyError(err);
    els.bulkError.hidden = false;
  }
});

els.btnCommitBulk.addEventListener('click', async () => {
  if (!state.bulkPreview?.valid?.length) return;
  els.btnCommitBulk.disabled = true;
  try {
    for (const item of state.bulkPreview.valid) {
      await createUserVideo(state.user.uid, item.video);
    }
    els.modalBulkImport.hidden = true;
    els.bulkInput.value = '';
    els.bulkPreviewContainer.innerHTML = '';
    toast(`Imported ${state.bulkPreview.valid.length} videos`);
    state.bulkPreview = null;
    await loadCloudData();
  } catch (err) {
    els.bulkError.textContent = friendlyError(err);
    els.bulkError.hidden = false;
    els.btnCommitBulk.disabled = false;
  }
});

els.formAddSchedule.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.scheduleFormError.hidden = true;
  const video = state.videos.find((v) => v.id === els.scheduleVideoSelect.value);
  const platforms = Array.from(els.schedulePlatformsGrid.querySelectorAll('input[name="sch-platform"]:checked')).map((i) => i.value);
  if (!video || !platforms.length) {
    els.scheduleFormError.textContent = 'Select a video and at least one platform.';
    els.scheduleFormError.hidden = false;
    return;
  }
  const cadence = document.getElementById('schedule-cadence').value;
  const delayMin = Math.max(1, Number(document.getElementById('schedule-delay').value) || 60);
  const submitBtn = document.getElementById('btn-submit-schedule');
  submitBtn.disabled = true;
  try {
    await createUserSchedule(state.user.uid, {
      label: document.getElementById('schedule-label').value.trim(),
      videoId: video.id,
      videoTitle: video.title,
      platforms,
      cadence,
      intervalMinutes: CADENCE_MINUTES[cadence] || 1440,
      enabled: true,
      nextRunAtMs: Date.now() + delayMin * 60000,
    });
    els.formAddSchedule.reset();
    els.modalAddSchedule.hidden = true;
    toast('Repost schedule saved');
    await loadCloudData();
  } catch (err) {
    els.scheduleFormError.textContent = friendlyError(err);
    els.scheduleFormError.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});

els.formAddWebhook.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.webhookFormError.hidden = true;
  const events = Array.from(document.querySelectorAll('input[name="wh-event"]:checked')).map((i) => i.value);
  if (!events.length) {
    els.webhookFormError.textContent = 'Select at least one event trigger.';
    els.webhookFormError.hidden = false;
    return;
  }
  const url = document.getElementById('webhook-url').value.trim();
  if (!/^https?:\/\/.+/.test(url)) {
    els.webhookFormError.textContent = 'Endpoint URL must start with http:// or https://';
    els.webhookFormError.hidden = false;
    return;
  }
  const submitBtn = document.getElementById('btn-submit-webhook');
  submitBtn.disabled = true;
  try {
    await createUserWebhook(state.user.uid, {
      label: document.getElementById('webhook-label').value.trim(),
      url,
      events,
      secretValue: document.getElementById('webhook-secret').value,
      enabled: true,
    });
    els.formAddWebhook.reset();
    els.modalAddWebhook.hidden = true;
    toast('Webhook endpoint added');
    await loadCloudData();
  } catch (err) {
    els.webhookFormError.textContent = friendlyError(err);
    els.webhookFormError.hidden = false;
  } finally {
    submitBtn.disabled = false;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    els.modalRunCycle.hidden = true;
    els.modalAddVideo.hidden = true;
    els.modalBulkImport.hidden = true;
    els.modalAddSchedule.hidden = true;
    els.modalAddWebhook.hidden = true;
    els.modalCompare.hidden = true;
    els.drawerCycle.hidden = true;
    closeMobileSidebar();
  }
});

// Active-tab scheduler tick (checks every 30s for due enabled schedules)
setInterval(async () => {
  if (!state.user || state.schedulerBusy) return;
  const due = state.schedules.filter((s) => s.enabled && Number(s.nextRunAtMs || 0) <= Date.now());
  if (!due.length) return;
  state.schedulerBusy = true;
  try {
    for (const sch of due) {
      await runSingleSchedule(sch);
    }
    await loadCloudData();
  } catch (err) {
    console.error('Scheduler error:', err);
  } finally {
    state.schedulerBusy = false;
  }
}, 30000);

// Boot Firebase & Auth Gate
const initialHash = window.location.hash.replace('#', '');
if (VIEW_LABELS[initialHash]) {
  state.view = initialHash;
  els.breadcrumbCurrent.textContent = VIEW_LABELS[initialHash];
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === initialHash);
  });
}

(async function boot() {
  try {
    await initFirebase();
    subscribeAuth(async (user) => {
      state.authReady = true;
      state.user = user;
      if (user) {
        els.authGate.hidden = true;
        els.appShell.hidden = false;
        els.userSummary.textContent = user.email || user.displayName || 'Signed in';
        await loadCloudData();
      } else {
        els.appShell.hidden = true;
        els.authGate.hidden = false;
      }
    });
  } catch (err) {
    els.authGate.hidden = false;
    els.authError.textContent = friendlyError(err);
    els.authError.hidden = false;
  }
})();
