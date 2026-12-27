import { loadConfig, type DbConfig } from '../../src/app_init/config.js';
import { PostgresDBService } from '../../src/modules/_shared_/controllers/DbServices/PostgresDBService.js';

export interface TestDbContext {
  readonly db: PostgresDBService;
  readonly databaseName: string;
  close(): Promise<void>;
}

export function getTestDbConfig(): DbConfig {
  const config = loadConfig();
  const target =
    config.testDatabaseUrl ??
    new URL('/proteccion_animal_test', config.db.connectionString).toString();
  const url = new URL(target);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!databaseName.endsWith('_test') || databaseName === 'proteccion_animal_dev') {
    throw new Error('Las pruebas de integración requieren una base aislada *_test');
  }
  return {
    connectionString: url.toString(),
    max: 1,
    connectionTimeoutMillis: config.db.connectionTimeoutMillis,
    idleTimeoutMillis: config.db.idleTimeoutMillis,
    statementTimeoutMillis: config.db.statementTimeoutMillis,
  };
}

export async function createTestDb(): Promise<TestDbContext> {
  const db = new PostgresDBService(getTestDbConfig());
  const result = await db.query<{ name: string }>('SELECT current_database() AS name');
  const databaseName = result.rows[0]?.name ?? '';
  if (!databaseName.endsWith('_test')) {
    await db.close();
    throw new Error('Destino de pruebas no aislado');
  }
  return {
    db,
    databaseName,
    close: () => db.close(),
  };
}
