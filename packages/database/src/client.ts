import { config } from 'dotenv';
import { resolve } from 'node:path';
import { drizzle, type NodePgDatabase, type NodePgTransaction } from 'drizzle-orm/node-postgres';
import { ExtractTablesWithRelations, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { schema } from './schema/index.js';

config({ path: resolve(process.cwd(), '../../.env') });

export type AppDatabase = NodePgDatabase<typeof schema>;
export type AppTransaction = NodePgTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export function createDatabase(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }

  const pool = new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    db: drizzle(pool, { schema }),
    pool,
  };
}

export async function withTenant<T>(
  database: AppDatabase,
  resellerId: string,
  operation: (transaction: AppTransaction) => Promise<T>,
  organizationId?: string,
): Promise<T> {
  return database.transaction(async (transaction) => {
    await transaction.execute(
      sql`SELECT set_config('app.current_reseller_id', ${resellerId}, true)`,
    );
    await transaction.execute(
      sql`SELECT set_config('app.current_organization_id', ${organizationId ?? ''}, true)`,
    );
    return operation(transaction);
  });
}
