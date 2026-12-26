import crypto from 'node:crypto';
import { config } from '../config/index.js';
import { getAdapter, registeredPlatforms, adapterConfigured } from '../adapters/index.js';
import { PublishError } from '../adapters/base.js';
import { canonicalPlatformName } from '../schema/cycle.js';
import { computeInsights, computeRecommendations, evaluateAlertThresholds } from './optimizer.js';
import { fingerprintVideo, variantFor, PLATFORM_VARIANTS, durationFits } from '../utils/video.js';
import { run as dbRun } from '../db/index.js';

function uuid() {
  return crypto.randomUUID();
}

export const FAULT_MODES = ['none', 'http_503', 'rate_limit', 'timeout', 'metrics_unavailable'];

function simulatedFaultError(mode, platform) {
  if (mode === 'http_503') {
    return new PublishError(`Simulated HTTP 503 upstream failure on ${platform}`, {
      code: 'SIM_HTTP_503',
      retryable: true,
      platform,
    });
  }
  if (mode === 'rate_limit') {
    return new PublishError(`Simulated HTTP 429 rate limit exceeded on ${platform}`, {
      code: 'SIM_RATE_LIMIT',
      retryable: true,
      platform,
    });
  }
  if (mode === 'timeout') {
    return new PublishError(`Simulated network timeout after 5000ms on ${platform}`, {
      code: 'SIM_TIMEOUT',
      retryable: true,
      platform,
    });
  }
  return null;
}

async function persistCycle(cycle) {
  await dbRun(
    `INSERT INTO cycles (id, video_id, video_fingerprint, timestamp_utc, status, errors_json, insights_json, recommendations_json)
     VALUES (?,?,?,?,?,?,?,?)`,
    [
      cycle.cycle_id,
      cycle.video_id || null,
      cycle.video_fingerprint || '',
      cycle.timestamp_utc,
      cycle.status || 'published',
      JSON.stringify(cycle.errors || []),
      JSON.stringify(cycle.optimization_insights || []),
      JSON.stringify(cycle.next_cycle_recommendations || []),
    ]
  );
  for (const [platform, p] of Object.entries(cycle.platforms)) {
    await dbRun(
      `INSERT INTO pubs (cycle_id, platform, status, url, variant_id, external_id, error, published_at, metrics_json)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        cycle.cycle_id,
        platform,
        p.status,
        p.url || '',
        p.variant_id || '',
        p.external_id || '',
        p.error || null,
        p.published_at || null,
        JSON.stringify(p.metrics_1h || {}),
      ]
    );
  }
}

export function summarizeCycle(cycle) {
  const entries = Object.values(cycle.platforms || {});
  let totalViews = 0;
  let totalLikes = 0;
  let totalShares = 0;
  let totalComments = 0;
  let retSum = 0;
  let retCount = 0;

  for (const entry of entries) {
    const m = entry.metrics_1h || {};
    totalViews += Number(m.views || 0);
    totalLikes += Number(m.likes || 0);
    totalShares += Number(m.shares || 0);
    totalComments += Number(m.comments || 0);
    if (typeof m.retentionRate === 'number') {
      retSum += m.retentionRate;
      retCount += 1;
    }
  }

  return {
    total_views: Math.round(totalViews),
    avg_retention: retCount ? +(retSum / retCount).toFixed(4) : 0,
    engagement_rate: totalViews > 0 ? +(((totalLikes + totalComments * 3 + totalShares * 5) / totalViews) * 100).toFixed(2) : 0,
    has_errors: (cycle.errors || []).length > 0,
  };
}

// Main entry: run a full publish cycle for a video across platforms.
export async function runCycle(video, { platforms, video_id, rules, faultModes, persist = true } = {}) {
  const platformList = (platforms && platforms.length ? platforms : registeredPlatforms())
    .map(canonicalPlatformName)
    .filter(Boolean);
  const faults = faultModes && typeof faultModes === 'object' ? faultModes : {};

  const fingerprint = video.video_fingerprint || fingerprintVideo(video);
  const cycleId = uuid();
  const timestamp_utc = new Date().toISOString();

  const cycle = {
    cycle_id: cycleId,
    video_fingerprint: fingerprint,
    timestamp_utc,
    platforms: {},
    errors: [],
    optimization_insights: [],
    next_cycle_recommendations: [],
    video_id: video_id || video.id || null,
    status: 'published',
  };

  for (const platform of platformList) {
    const adapter = getAdapter(platform);
    const index = platformList.indexOf(platform);
    const variant = variantFor(platform, index);
    const faultMode = FAULT_MODES.includes(faults[platform]) ? faults[platform] : 'none';

    try {
      if (!adapter) throw new Error(`No adapter registered for "${platform}"`);
      const injectedErr = simulatedFaultError(faultMode, platform);
      if (injectedErr) throw injectedErr;

      const pub = await adapter.publish({ video, variant });
      const entry = {
        status: 'live',
        url: pub.url,
        variant_id: variant.id,
        metrics_1h: {},
      };

      const metrics = await adapter.fetchMetrics(pub.external_id);
      entry.metrics_1h = {
        ...metrics,
        _simulated: adapter.simulated,
      };

      if (faultMode === 'metrics_unavailable') {
        cycle.errors.push({
          platform,
          message: `Simulated metrics unavailable on ${platform}; placeholder metrics returned.`,
          code: 'METRICS_UNAVAILABLE',
          retryable: true,
        });
      }

      if (adapter.metricsError) {
        cycle.errors.push({
          platform,
          message: adapter.metricsError,
          code: 'METRICS_UNAVAILABLE',
          retryable: true,
        });
        adapter.metricsError = null;
      }

      cycle.platforms[platform] = entry;
    } catch (e) {
      cycle.platforms[platform] = {
        status: 'failed',
        url: '',
        variant_id: variant ? variant.id : '',
        metrics_1h: {},
      };
      cycle.errors.push({
        platform,
        message: e.message || 'Publish failed',
        code: e.code,
        retryable: e.retryable,
      });
    }
  }

  // Optimization pass using optional custom rules.
  cycle.optimization_insights = computeInsights(cycle.platforms, rules);
  cycle.next_cycle_recommendations = computeRecommendations(cycle.platforms, {
    configured: adapterConfigured,
    rules,
  });

  const hasSuccess = Object.values(cycle.platforms).some(
    (p) => p.status === 'live' || p.status === 'published'
  );
  if (!hasSuccess && cycle.platforms && cycle.errors.length) {
    cycle.status = 'failed';
  }

  if (persist) {
    await persistCycle(cycle);
  }

  // Strip internal fields before returning the public envelope.
  const {
    video_id: _v,
    status: _s,
    ...publicCycle
  } = cycle;
  return publicCycle;
}

export async function runCycleDetailed(video, opts = {}) {
  const cycle = await runCycle(video, { ...opts, persist: opts.persist === true });
  return {
    cycle,
    stats: summarizeCycle(cycle),
    alerts: evaluateAlertThresholds(cycle.platforms, opts.rules),
  };
}

// Republish: run a new cycle for an existing video (a "repost").
export async function repostCycle(video, { platforms, video_id, rules, faultModes } = {}) {
  return runCycle(video, { platforms, video_id, rules, faultModes });
}

// Convenience: build cycle envelope for a video already in DB.
export async function createCycleForVideo(row, opts = {}) {
  const video = {
    ...row,
    tags: Array.isArray(row.tags) ? row.tags : JSON.parse(row.tags || '[]'),
  };
  return runCycle(video, {
    platforms: opts.platforms,
    video_id: row.id,
    rules: opts.rules,
    faultModes: opts.faultModes,
  });
}

export { registeredPlatforms, PLATFORM_VARIANTS, durationFits, config };