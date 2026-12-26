// MOCKED — in-memory stub replacing native sqlite3 (data is lost on restart)
const tables = {
  videos: [],
  cycles: [],
  pubs: [],
};

const seq = {
  videos: 0,
  pubs: 0,
};

const defaults = {
  videos: () => ({
    title: '',
    description: '',
    tags: '[]',
    file_path: '',
    duration: 0,
    width: 1920,
    height: 1080,
    fps: 30,
    audio_spec: 'aac 48k',
    video_fingerprint: '',
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
  }),
  cycles: () => ({
    id: '',
    video_id: null,
    video_fingerprint: '',
    timestamp_utc: '',
    status: 'pending',
    errors_json: '[]',
    insights_json: '[]',
    recommendations_json: '[]',
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
  }),
  pubs: () => ({
    cycle_id: '',
    platform: '',
    status: 'pending',
    url: '',
    variant_id: '',
    external_id: '',
    error: null,
    published_at: null,
    metrics_json: '{}',
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
  }),
};

const tableInfo = {
  cycles: [
    { name: 'id', notnull: 0 },
    { name: 'video_id', notnull: 0 },
    { name: 'video_fingerprint', notnull: 1 },
    { name: 'timestamp_utc', notnull: 1 },
    { name: 'status', notnull: 1 },
    { name: 'errors_json', notnull: 1 },
    { name: 'insights_json', notnull: 1 },
    { name: 'recommendations_json', notnull: 1 },
    { name: 'created_at', notnull: 0 },
  ],
};

function sortByCreatedDesc(rows) {
  return rows
    .map((row, idx) => ({ row, idx }))
    .sort((a, b) => {
      if (a.row.created_at !== b.row.created_at) {
        return a.row.created_at < b.row.created_at ? 1 : -1;
      }
      return b.idx - a.idx;
    })
    .map(({ row }) => ({ ...row }));
}

async function run(sql, params = []) {
  const normalized = sql.replace(/\s+/g, ' ').trim();

  if (/^(CREATE TABLE|ALTER TABLE|DROP TABLE|PRAGMA|BEGIN|COMMIT|ROLLBACK)/i.test(normalized)) {
    return { lastID: 0, changes: 0 };
  }

  const insertMatch = normalized.match(/^INSERT INTO (\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
  if (insertMatch) {
    const table = insertMatch[1].toLowerCase();
    const cols = insertMatch[2].split(',').map((c) => c.trim());
    if (!tables[table]) throw new Error(`Unknown table: ${table}`);

    const row = defaults[table]();
    if (table === 'videos' || table === 'pubs') {
      seq[table] += 1;
      row.id = seq[table];
    }
    cols.forEach((col, i) => {
      row[col] = params[i] !== undefined ? params[i] : row[col];
    });
    tables[table].push(row);
    return { lastID: typeof row.id === 'number' ? row.id : 0, changes: 1 };
  }

  const updateCycleMatch = normalized.match(
    /^UPDATE cycles SET status = \?, errors_json = \?, insights_json = \?, recommendations_json = \? WHERE id = \?/i
  );
  if (updateCycleMatch) {
    const [status, errors_json, insights_json, recommendations_json, id] = params;
    const target = tables.cycles.find((r) => r.id === id);
    if (!target) return { lastID: 0, changes: 0 };
    target.status = status;
    target.errors_json = errors_json;
    target.insights_json = insights_json;
    target.recommendations_json = recommendations_json;
    return { lastID: 0, changes: 1 };
  }

  if (/^DELETE FROM pubs WHERE cycle_id = \?/i.test(normalized)) {
    const before = tables.pubs.length;
    tables.pubs = tables.pubs.filter((r) => r.cycle_id !== params[0]);
    return { lastID: 0, changes: before - tables.pubs.length };
  }

  if (/^DELETE FROM cycles WHERE id = \?/i.test(normalized)) {
    const before = tables.cycles.length;
    tables.cycles = tables.cycles.filter((r) => r.id !== params[0]);
    return { lastID: 0, changes: before - tables.cycles.length };
  }

  if (/^DELETE FROM videos WHERE id = \?/i.test(normalized)) {
    const id = Number(params[0]);
    const before = tables.videos.length;
    tables.videos = tables.videos.filter((r) => r.id !== id);
    return { lastID: 0, changes: before - tables.videos.length };
  }

  return { lastID: 0, changes: 0 };
}

async function get(sql, params = []) {
  const normalized = sql.replace(/\s+/g, ' ').trim();

  if (/^SELECT COUNT\(\*\) as total FROM cycles/i.test(normalized)) {
    return { total: tables.cycles.length };
  }

  if (/^SELECT COUNT\(\*\) as total FROM videos/i.test(normalized)) {
    return { total: tables.videos.length };
  }

  if (/^SELECT \* FROM cycles WHERE id = \?/i.test(normalized)) {
    const row = tables.cycles.find((r) => r.id === params[0]);
    return row ? { ...row } : undefined;
  }

  if (/^SELECT \* FROM videos WHERE id = \?/i.test(normalized)) {
    const id = Number(params[0]);
    const row = tables.videos.find((r) => r.id === id);
    return row ? { ...row } : undefined;
  }

  return undefined;
}

async function all(sql, params = []) {
  const normalized = sql.replace(/\s+/g, ' ').trim();

  const pragmaMatch = normalized.match(/^PRAGMA table_info\((\w+)\)/i);
  if (pragmaMatch) {
    return tableInfo[pragmaMatch[1].toLowerCase()] || [];
  }

  if (/^SELECT \* FROM cycles ORDER BY created_at DESC LIMIT \? OFFSET \?/i.test(normalized)) {
    const limit = Number(params[0] ?? 20);
    const offset = Number(params[1] ?? 0);
    return sortByCreatedDesc(tables.cycles).slice(offset, offset + limit);
  }

  if (/^SELECT \* FROM pubs WHERE cycle_id = \?/i.test(normalized)) {
    return tables.pubs
      .filter((r) => r.cycle_id === params[0])
      .map((r) => ({ ...r }));
  }

  if (/^SELECT \* FROM pubs$/i.test(normalized)) {
    return tables.pubs.map((r) => ({ ...r }));
  }

  if (/^SELECT \* FROM videos ORDER BY created_at DESC/i.test(normalized)) {
    return sortByCreatedDesc(tables.videos);
  }

  return [];
}

function transaction(fn) {
  return (async () => {
    await run('BEGIN');
    try {
      const result = await fn();
      await run('COMMIT');
      return result;
    } catch (e) {
      await run('ROLLBACK');
      throw e;
    }
  })();
}

export { run, get, all, transaction };
