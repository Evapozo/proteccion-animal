
import {
    Pool,
    type PoolClient,
    type QueryResult,
    type QueryResultRow
} from 'pg';

import type { DbConfig } from '../../../../app_init/config.js';
import type { IDBService } from './IDBService.js';

export class PostgresDBService implements IDBService {
    private readonly pool: Pool;

    constructor(config: DbConfig) {
        this.pool = new Pool({
            connectionString: config.connectionString,
            max: config.max,
            connectionTimeoutMillis: config.connectionTimeoutMillis,
            idleTimeoutMillis: config.idleTimeoutMillis,
            statement_timeout: config.statementTimeoutMillis,
            allowExitOnIdle: false,
        });

        // Gestionar errores inesperados de conexiones inactivas.
        this.pool.on('error', () => {
            console.error('Error inesperado en el pool de PostgreSQL');
        });
    }

    query<T extends QueryResultRow = QueryResultRow>(
        text: string,
        params?: unknown[]
    ): Promise<QueryResult<T>> {
        return this.pool.query<T>(text, params);
    }

    async withTransaction<T>(
        fn: (client: PoolClient) => Promise<T>
    ): Promise<T> {
        const client = await this.pool.connect();
        let discardClient = false;

        try {
            await client.query('BEGIN');

            const result = await fn(client);

            await client.query('COMMIT');

            return result;
        } catch (error) {
            try {
                await client.query('ROLLBACK');
            } catch {
                // No reutilizar un cliente si el rollback ha fallado.
                discardClient = true;

                console.error('Error al revertir una transacción');
            }

            // Preservar el error original.
            throw error;
        } finally {
            client.release(discardClient);
        }
    }

    async close(): Promise<void> {
        await this.pool.end();
    }
}
