import pg from 'pg';

// Dates civiles (OID 1082) laissées en texte YYYY-MM-DD : jamais converties en instant.
pg.types.setTypeParser(1082, (value) => value);
// bigint (OID 20) : montants en centimes, bornés à 10^12, donc exacts en number.
pg.types.setTypeParser(20, (value) => Number(value));

export type Db = pg.Pool;

export function createDb(databaseUrl: string | undefined): Db {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL absente : indiquer l’adresse de la base PostgreSQL.');
  }
  return new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 30_000,
    query_timeout: 35_000,
  });
}

/** Exécute fn dans une transaction ; annule en cas d'erreur. */
export async function transaction<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // La connexion n'est plus fiable ; conserver l'erreur de l'opération initiale.
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
