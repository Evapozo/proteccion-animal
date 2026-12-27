import { loadConfig } from './config.js';
import { createApp } from './config_pipeline_express/configPipeline.js';
import { PostgresDBService } from '../modules/_shared_/controllers/DbServices/PostgresDBService.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = new PostgresDBService(config.db);
  const app = createApp(db, { config });

  const server = app.listen(config.port, config.host, () => {
    console.info(`Backend escuchando en http://${config.host}:${config.port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Cierre solicitado (${signal})`);
    const forceExit = setTimeout(() => process.exit(1), 10000);
    forceExit.unref();
    server.close(() => {
      void db
        .close()
        .then(() => {
          clearTimeout(forceExit);
          process.exit(0);
        })
        .catch(() => {
          clearTimeout(forceExit);
          process.exit(1);
        });
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  console.error(
    `Arranque fallido: ${error instanceof Error ? error.message : 'error desconocido'}`,
  );
  process.exit(1);
});
