import { Router } from 'express';
import { ok, created, ApiError, asyncHandler } from '../utils/http.js';
import {
  runCycle,
  runCycleDetailed,
  repostCycle,
  createCycleForVideo,
  registeredPlatforms,
} from '../engine/orchestrator.js';
import {
  computeInsights,
  computeRecommendations,
  evaluateAlertThresholds,
  normalizeRules,
} from '../engine/optimizer.js';
import { adapterConfigured } from '../adapters/index.js';
import {
  listCycles,
  getCycle,
  getVideo,
  storeVideo,
  listVideos,
  deleteVideo,
  deleteCycle,
  getOverviewStats,
} from '../utils/store.js';
import { validateCycle } from '../schema/cycle.js';
import { fingerprintVideo, VARIANT_PROFILES } from '../utils/video.js';
import { dispatchWebhook } from '../utils/webhook.js';

const PLATFORM_ENV_VARS = {
  youtube: ['YOUTUBE_API_KEY', 'YOUTUBE_CHANNEL_ID', 'YOUTUBE_UPLOAD_TOKEN'],
  tiktok: ['TIKTOK_ACCESS_TOKEN', 'TIKTOK_OPEN_ID'],
  instagram: ['INSTAGRAM_ACCESS_TOKEN'],
  x: ['X_API_KEY', 'X_API_SECRET'],
  facebook: ['FACEBOOK_ACCESS_TOKEN'],
};

const VALID_WEBHOOK_EVENTS = ['cycle.completed', 'cycle.failed', 'alert.threshold', 'test.ping'];

function csvEscape(val) {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCyclesCsv(cycles) {
  const header = [
    'cycle_id',
    'timestamp_utc',
    'video_fingerprint',
    'platform',
    'status',
    'variant_id',
    'views',
    'likes',
    'shares',
    'comments',
    'retention_rate',
    'ctr',
    'simulated',
    'url',
  ];
  const lines = [header.join(',')];
  for (const c of cycles) {
    for (const [platform, entry] of Object.entries(c.platforms || {})) {
      const m = entry.metrics_1h || {};
      lines.push(
        [
          c.cycle_id,
          c.timestamp_utc,
          c.video_fingerprint,
          platform,
          entry.status,
          entry.variant_id,
          m.views ?? '',
          m.likes ?? '',
          m.shares ?? '',
          m.comments ?? '',
          m.retentionRate ?? '',
          m.ctr ?? '',
          m._simulated ?? '',
          entry.url ?? '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }
  return lines.join('\n');
}

export const overviewRouter = Router();

overviewRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const stats = await getOverviewStats();
    ok(res, stats);
  })
);

export const cyclesRouter = Router();

cyclesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10) || 20));
    const { cycles, total, skipped } = await listCycles({ limit, offset: (page - 1) * limit });
    ok(res, cycles, { page, limit, total, ...(skipped.length ? { skipped } : {}) });
  })
);

cyclesRouter.get(
  '/platforms',
  asyncHandler(async (req, res) => {
    ok(res, registeredPlatforms());
  })
);

cyclesRouter.get(
  '/platforms/details',
  asyncHandler(async (req, res) => {
    const details = registeredPlatforms().map((name, idx) => {
      const profile = VARIANT_PROFILES[name] || { aspect: '16:9', maxDuration: 600, label: 'standard' };
      const configured = adapterConfigured(name);
      return {
        name,
        variantId: `${name}-v${idx + 1}-${profile.label.split('-')[0]}`,
        aspect: profile.aspect,
        maxDuration: profile.maxDuration,
        label: profile.label,
        configured,
        mode: configured ? 'live' : 'simulated',
        envVars: PLATFORM_ENV_VARS[name] || [],
      };
    });
    ok(res, details);
  })
);

cyclesRouter.get(
  '/export/csv',
  asyncHandler(async (req, res) => {
    const { cycles } = await listCycles({ limit: 100, offset: 0 });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="video-cycles-export.csv"');
    res.send(buildCyclesCsv(cycles));
  })
);

cyclesRouter.post(
  '/export/csv',
  asyncHandler(async (req, res) => {
    const cycles = Array.isArray(req.body?.cycles) ? req.body.cycles : [];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="video-cycles-export.csv"');
    res.send(buildCyclesCsv(cycles));
  })
);

cyclesRouter.post(
  '/run-stateless',
  asyncHandler(async (req, res) => {
    const { video, platforms, rules, faultModes } = req.body || {};
    if (!video || typeof video !== 'object' || !String(video.title || '').trim()) {
      throw new ApiError(400, 'video.title is required');
    }
    if (platforms && !Array.isArray(platforms)) {
      throw new ApiError(400, 'platforms must be an array');
    }
    const cleanVideo = {
      title: String(video.title).trim().slice(0, 200),
      description: String(video.description || '').slice(0, 2000),
      tags: Array.isArray(video.tags) ? video.tags.slice(0, 20).map((t) => String(t).slice(0, 40)) : [],
      file_path: String(video.file_path || '').slice(0, 1000),
      duration: Math.max(0, Number(video.duration) || 30),
      width: Math.max(1, Number(video.width) || 1080),
      height: Math.max(1, Number(video.height) || 1920),
      fps: Math.max(1, Number(video.fps) || 30),
      audio_spec: String(video.audio_spec || 'aac 48k').slice(0, 100),
      video_fingerprint:
        typeof video.video_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(video.video_fingerprint)
          ? video.video_fingerprint
          : undefined,
    };
    const result = await runCycleDetailed(cleanVideo, {
      platforms,
      rules,
      faultModes,
      persist: false,
    });
    created(res, result);
  })
);

cyclesRouter.post(
  '/preview-rules',
  asyncHandler(async (req, res) => {
    const { platforms, rules } = req.body || {};
    if (!platforms || typeof platforms !== 'object') {
      throw new ApiError(400, 'platforms object is required');
    }
    const normalized = normalizeRules(rules);
    ok(res, {
      rules: normalized,
      optimization_insights: computeInsights(platforms, normalized),
      next_cycle_recommendations: computeRecommendations(platforms, {
        configured: adapterConfigured,
        rules: normalized,
      }),
      alerts: evaluateAlertThresholds(platforms, normalized),
    });
  })
);

cyclesRouter.get(
  '/:id/export',
  asyncHandler(async (req, res) => {
    const cycle = await getCycle(req.params.id);
    if (!cycle) throw new ApiError(404, 'Cycle not found');
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="cycle-${safeId}.json"`);
    res.send(JSON.stringify(cycle, null, 2));
  })
);

cyclesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const cycle = await getCycle(req.params.id);
    if (!cycle) throw new ApiError(404, 'Cycle not found');
    ok(res, cycle);
  })
);

cyclesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const removed = await deleteCycle(req.params.id);
    if (!removed) throw new ApiError(404, 'Cycle not found');
    ok(res, { deleted: true, id: req.params.id });
  })
);

cyclesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const { video, video_id, platforms, rules, faultModes } = req.body || {};

    if (!video_id && !video) throw new ApiError(400, 'Provide a video or video_id');
    if (platforms && !Array.isArray(platforms)) throw new ApiError(400, 'platforms must be an array');

    let cycle;
    if (video_id) {
      const row = await getVideo(video_id);
      if (!row) throw new ApiError(404, 'Video not found');
      cycle = await createCycleForVideo(row, { platforms, rules, faultModes });
    } else {
      if (!video.title) throw new ApiError(400, 'video.title is required');
      cycle = await runCycle(video, { platforms, rules, faultModes });
    }
    created(res, cycle);
  })
);

cyclesRouter.post(
  '/:id/repost',
  asyncHandler(async (req, res) => {
    const row = await getVideo(req.params.id);
    if (!row) throw new ApiError(404, 'Video not found');
    const { platforms, rules, faultModes } = req.body || {};
    const cycle = await repostCycle(row, { platforms, video_id: row.id, rules, faultModes });
    created(res, cycle);
  })
);

cyclesRouter.post(
  '/validate',
  asyncHandler(async (req, res) => {
    try {
      const parsed = validateCycle(req.body);
      ok(res, { valid: true, cycle: parsed });
    } catch (e) {
      throw new ApiError(400, 'Invalid cycle JSON', e.issues || e.message);
    }
  })
);

export const videosRouter = Router();

videosRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const videos = await listVideos();
    ok(res, videos);
  })
);

videosRouter.post(
  '/bulk-validate',
  asyncHandler(async (req, res) => {
    const items = Array.isArray(req.body?.videos) ? req.body.videos : null;
    if (!items || items.length === 0) {
      throw new ApiError(400, 'Provide a non-empty videos array');
    }
    if (items.length > 50) {
      throw new ApiError(400, 'Bulk import supports at most 50 videos per batch');
    }

    const valid = [];
    const invalid = [];

    items.forEach((raw, index) => {
      const title = String(raw?.title || '').trim();
      if (!title) {
        invalid.push({ index, reason: 'title is required' });
        return;
      }
      if (title.length > 200) {
        invalid.push({ index, reason: 'title exceeds 200 characters' });
        return;
      }
      const duration = Number(raw?.duration ?? 30);
      const width = Math.round(Number(raw?.width ?? 1080));
      const height = Math.round(Number(raw?.height ?? 1920));
      const fps = Math.round(Number(raw?.fps ?? 30));

      if (!Number.isFinite(duration) || duration < 0 || duration > 86400) {
        invalid.push({ index, title, reason: 'duration must be between 0 and 86400 seconds' });
        return;
      }
      if (!Number.isFinite(width) || width < 1 || width > 16384 || !Number.isFinite(height) || height < 1 || height > 16384) {
        invalid.push({ index, title, reason: 'width and height must be between 1 and 16384' });
        return;
      }
      if (!Number.isFinite(fps) || fps < 1 || fps > 240) {
        invalid.push({ index, title, reason: 'fps must be between 1 and 240' });
        return;
      }

      const filePath = String(raw?.file_path || '').trim();
      const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(filePath);
      if (filePath && hasScheme && !/^https?:\/\//i.test(filePath)) {
        invalid.push({ index, title, reason: 'file_path must use http(s) or a valid relative path' });
        return;
      }

      const tags = Array.isArray(raw?.tags)
        ? raw.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
        : String(raw?.tags || '')
            .split(/[,;|]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20);

      const normalized = {
        title,
        description: String(raw?.description || '').trim().slice(0, 2000),
        tags,
        file_path: filePath.slice(0, 1000),
        duration,
        width,
        height,
        fps,
        audio_spec: String(raw?.audio_spec || 'aac 48k').trim().slice(0, 100),
      };
      normalized.video_fingerprint = fingerprintVideo(normalized);
      const fittingPlatforms = Object.entries(VARIANT_PROFILES)
        .filter(([, p]) => duration <= p.maxDuration)
        .map(([name]) => name);

      valid.push({ index, video: normalized, fittingPlatforms });
    });

    ok(res, { valid, invalid });
  })
);

videosRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const v = req.body || {};
    if (!v.title) throw new ApiError(400, 'title is required');
    const payload = {
      ...v,
      duration: Number(v.duration) || 0,
      width: Number(v.width) || 1920,
      height: Number(v.height) || 1080,
      fps: Number(v.fps) || 30,
      audio_spec: v.audio_spec || 'aac 48k',
      tags: Array.isArray(v.tags) ? v.tags : [],
    };
    if (!payload.video_fingerprint) {
      payload.video_fingerprint = fingerprintVideo(payload);
    }
    const result = await storeVideo(payload);
    created(res, { ...result, video_fingerprint: payload.video_fingerprint });
  })
);

videosRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const removed = await deleteVideo(req.params.id);
    if (!removed) throw new ApiError(404, 'Video not found');
    ok(res, { deleted: true, id: Number(req.params.id) });
  })
);

export const webhooksRouter = Router();

webhooksRouter.post(
  '/dispatch',
  asyncHandler(async (req, res) => {
    const { url, event, payload, secret } = req.body || {};
    if (!url || typeof url !== 'string') {
      throw new ApiError(400, 'url is required');
    }
    const safeEvent = VALID_WEBHOOK_EVENTS.includes(event) ? event : 'test.ping';
    let result;
    try {
      result = await dispatchWebhook({
        url: url.trim(),
        event: safeEvent,
        payload: payload && typeof payload === 'object' ? payload : { ping: true },
        secret: typeof secret === 'string' ? secret : '',
      });
    } catch (err) {
      throw new ApiError(400, err.message);
    }
    ok(res, result);
  })
);