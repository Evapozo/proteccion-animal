import type { PoolClient, QueryResult, QueryResultRow } from 'pg';

export interface IDBService {
  /** Consultas parametrizadas fuera de transacción; el texto SQL proviene solo del repositorio. */
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  /** Ejecuta fn con un único cliente pg y transacción explícita, liberándolo siempre. */
  withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
  /** Cierra el pool de forma ordenada. */
  close(): Promise<void>;
}
