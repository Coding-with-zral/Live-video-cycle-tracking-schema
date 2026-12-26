import app from './app.js';
import { config } from './config/index.js';
import { migrationReady } from './db/migrate.js';
import { listVideos, getVideo } from './utils/store.js';
import { seedVideos } from './utils/seed.js';
import { createCycleForVideo } from './engine/orchestrator.js';

async function bootstrap() {
  await migrationReady;

  const existing = await listVideos();
  if (existing.length === 0) {
    const ids = await seedVideos();
    for (const id of ids) {
      const row = await getVideo(id);
      if (row) {
        await createCycleForVideo(row);
      }
    }
    console.log(`[video-pipeline] seeded ${ids.length} demo videos with initial publish cycles`);
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[video-pipeline] listening on http://0.0.0.0:${config.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[video-pipeline] failed to start:', err);
  process.exit(1);
});