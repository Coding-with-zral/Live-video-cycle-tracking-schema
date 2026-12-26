import { all, get, run } from '../db/index.js';
import { cycleSchema } from '../schema/cycle.js';

export async function listCycles({ limit = 20, offset = 0 } = {}) {
  const totalRow = await get('SELECT COUNT(*) as total FROM cycles');
  const rows = await all(
    'SELECT * FROM cycles ORDER BY created_at DESC LIMIT ? OFFSET ?',
    [limit, offset]
  );
  const cycles = [];
  const skipped = [];
  for (const row of rows) {
    // One unreadable row must not fail the whole page. Report what was skipped
    // so the data problem is still visible instead of silently disappearing.
    try {
      cycles.push(await buildCycle(row));
    } catch (e) {
      console.error(`[store] skipping unreadable cycle ${row.id}: ${e.message}`);
      skipped.push({ cycle_id: row.id, reason: e.schema_issues || e.message });
    }
  }
  return { cycles, total: totalRow.total, skipped };
}

export async function getCycle(id) {
  const row = await get('SELECT * FROM cycles WHERE id = ?', [id]);
  if (!row) return null;
  return buildCycle(row);
}

async function buildCycle(row) {
  const pubs = await all('SELECT * FROM pubs WHERE cycle_id = ?', [row.id]);
  const platforms = {};
  for (const p of pubs) {
    platforms[p.platform] = {
      status: p.status,
      url: p.url,
      variant_id: p.variant_id,
      metrics_1h: JSON.parse(p.metrics_json || '{}'),
    };
  }
  const cycle = {
    cycle_id: row.id,
    video_fingerprint: row.video_fingerprint,
    timestamp_utc: row.timestamp_utc,
    platforms,
    errors: JSON.parse(row.errors_json || '[]'),
    optimization_insights: JSON.parse(row.insights_json || '[]'),
    next_cycle_recommendations: JSON.parse(row.recommendations_json || '[]'),
  };
  // Normalize on read so stored data always satisfies the schema. A row that
  // predates a schema change, or was written by an older build, must not take
  // down the whole list: skip it and say so rather than 500-ing every caller.
  const parsed = cycleSchema.safeParse(cycle);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    const err = new Error(`Stored cycle ${row.id} does not satisfy the schema: ${detail.join('; ')}`);
    err.cycle_id = row.id;
    err.schema_issues = detail;
    throw err;
  }
  return parsed.data;
}

export async function storeVideo(video) {
  const r = await run(
    `INSERT INTO videos (title, description, tags, file_path, duration, width, height, fps, audio_spec, video_fingerprint)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      video.title,
      video.description || '',
      JSON.stringify(video.tags || []),
      video.file_path || '',
      video.duration || 0,
      video.width || 1920,
      video.height || 1080,
      video.fps || 30,
      video.audio_spec || 'aac 48k',
      video.video_fingerprint || '',
    ]
  );
  return { id: r.lastID };
}

export async function listVideos() {
  return all('SELECT * FROM videos ORDER BY created_at DESC');
}

export async function getVideo(id) {
  const row = await get('SELECT * FROM videos WHERE id = ?', [id]);
  if (!row) return null;
  row.tags = JSON.parse(row.tags || '[]');
  return row;
}

export async function recordCycle(id, status, errors, insights, recommendations) {
  await run(
    'UPDATE cycles SET status = ?, errors_json = ?, insights_json = ?, recommendations_json = ? WHERE id = ?',
    [
      status,
      JSON.stringify(errors),
      JSON.stringify(insights),
      JSON.stringify(recommendations),
      id,
    ]
  );
}

export async function deleteCycle(id) {
  await run('DELETE FROM pubs WHERE cycle_id = ?', [id]);
  const r = await run('DELETE FROM cycles WHERE id = ?', [id]);
  return r.changes > 0;
}

export async function deleteVideo(id) {
  const r = await run('DELETE FROM videos WHERE id = ?', [id]);
  return r.changes > 0;
}

export async function getOverviewStats() {
  const totalCyclesRow = await get('SELECT COUNT(*) as total FROM cycles');
  const totalVideosRow = await get('SELECT COUNT(*) as total FROM videos');
  const pubs = await all('SELECT * FROM pubs');
  const { cycles } = await listCycles({ limit: 50, offset: 0 });

  let totalViews = 0;
  let totalLikes = 0;
  let totalShares = 0;
  let totalComments = 0;
  let retentionSum = 0;
  let retentionCount = 0;
  let errorCount = 0;

  const byPlatform = {};
  for (const c of cycles) {
    errorCount += (c.errors || []).length;
  }

  for (const p of pubs) {
    const m = JSON.parse(p.metrics_json || '{}');
    const views = Number(m.views || 0);
    const likes = Number(m.likes || 0);
    const shares = Number(m.shares || 0);
    const comments = Number(m.comments || 0);
    const retention = typeof m.retentionRate === 'number' ? m.retentionRate : null;

    totalViews += views;
    totalLikes += likes;
    totalShares += shares;
    totalComments += comments;
    if (retention !== null) {
      retentionSum += retention;
      retentionCount += 1;
    }

    if (!byPlatform[p.platform]) {
      byPlatform[p.platform] = {
        platform: p.platform,
        pubs: 0,
        live: 0,
        failed: 0,
        views: 0,
        likes: 0,
        shares: 0,
        comments: 0,
        retentionSum: 0,
        retentionCount: 0,
        ctrSum: 0,
        ctrCount: 0,
      };
    }
    const bucket = byPlatform[p.platform];
    bucket.pubs += 1;
    if (p.status === 'live' || p.status === 'published') bucket.live += 1;
    if (p.status === 'failed') bucket.failed += 1;
    bucket.views += views;
    bucket.likes += likes;
    bucket.shares += shares;
    bucket.comments += comments;
    if (retention !== null) {
      bucket.retentionSum += retention;
      bucket.retentionCount += 1;
    }
    if (typeof m.ctr === 'number') {
      bucket.ctrSum += m.ctr;
      bucket.ctrCount += 1;
    }
  }

  const platformBreakdown = Object.values(byPlatform).map((b) => ({
    platform: b.platform,
    pubs: b.pubs,
    live: b.live,
    failed: b.failed,
    views: b.views,
    likes: b.likes,
    shares: b.shares,
    comments: b.comments,
    avgRetention: b.retentionCount ? +(b.retentionSum / b.retentionCount).toFixed(4) : 0,
    avgCtr: b.ctrCount ? +(b.ctrSum / b.ctrCount).toFixed(4) : 0,
    engagementRate: b.views > 0 ? +(((b.likes + b.comments * 3 + b.shares * 5) / b.views) * 100).toFixed(2) : 0,
  }));

  return {
    totalCycles: totalCyclesRow ? totalCyclesRow.total : 0,
    totalVideos: totalVideosRow ? totalVideosRow.total : 0,
    totalViews,
    totalLikes,
    totalShares,
    totalComments,
    avgRetention: retentionCount ? +(retentionSum / retentionCount).toFixed(4) : 0,
    errorCount,
    platformBreakdown,
  };
}