import pg from "pg";
import { SEED_SKUS } from "../src/lib/data/seed.ts";

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;
let bootstrapPromise: Promise<void> | null = null;

export function getDatabaseUrl(): string {
  return (process.env.DATABASE_URL ?? "").trim();
}

export function isDatabaseConfigured(): boolean {
  const url = getDatabaseUrl();
  return Boolean(url && !url.startsWith("MY_") && /^postgres(ql)?:\/\//i.test(url));
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes("sslmode=disable")) return false;
  if (lower.includes("localhost") || lower.includes("127.0.0.1")) return false;
  return true;
}

export function getDbPool(): pg.Pool {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: url,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
      ...(shouldUseSsl(url) ? { ssl: { rejectUnauthorized: false } } : {}),
    });
    poolInstance.on("error", (err) => {
      console.error("[db] unexpected idle pool client error:", err.message);
    });
  }
  return poolInstance;
}

/**
 * Ensures relational tables exist and seeds the 59 real CSV SKUs idempotently
 * if the `skus` table is empty. Runs lazily on first DB request.
 */
export async function ensureDatabaseReady(pool: pg.Pool): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        await client.query(`
          CREATE TABLE IF NOT EXISTS inventory_meta (
            key TEXT PRIMARY KEY,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS skus (
            id TEXT PRIMARY KEY,
            item_code TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            type_name_en TEXT NOT NULL,
            summary_type TEXT NOT NULL,
            account_id TEXT NOT NULL,
            account_description TEXT NOT NULL,
            unit TEXT NOT NULL,
            unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
            theoretical_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
            min_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
            yield_std DOUBLE PRECISION NOT NULL DEFAULT 1,
            head_count INTEGER NULL,
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS intakes (
            id TEXT PRIMARY KEY,
            supplier TEXT NOT NULL,
            invoice_no TEXT NULL,
            date TEXT NOT NULL,
            source TEXT NOT NULL,
            total DOUBLE PRECISION NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS intake_lines (
            id SERIAL PRIMARY KEY,
            intake_id TEXT NOT NULL REFERENCES intakes(id) ON DELETE CASCADE,
            sku_id TEXT NULL REFERENCES skus(id) ON DELETE SET NULL,
            raw_name TEXT NOT NULL,
            qty DOUBLE PRECISION NOT NULL,
            unit TEXT NOT NULL,
            unit_price DOUBLE PRECISION NOT NULL,
            confidence DOUBLE PRECISION NOT NULL DEFAULT 1
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS soaks (
            id TEXT PRIMARY KEY,
            sku_id TEXT NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
            batch_no TEXT NOT NULL UNIQUE,
            dry_weight DOUBLE PRECISION NOT NULL,
            wet_weight DOUBLE PRECISION NULL,
            started_at TEXT NOT NULL,
            finished_at TEXT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS stock_counts (
            id TEXT PRIMARY KEY,
            date TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `);

        await client.query(`
          CREATE TABLE IF NOT EXISTS stock_count_items (
            id SERIAL PRIMARY KEY,
            count_id TEXT NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
            sku_id TEXT NOT NULL REFERENCES skus(id) ON DELETE CASCADE,
            actual_qty DOUBLE PRECISION NOT NULL
          )
        `);

        await client.query(
          `INSERT INTO inventory_meta (key, version, updated_at)
           VALUES ('state', 1, NOW())
           ON CONFLICT (key) DO NOTHING`
        );

        const countRes = await client.query<{ cnt: number }>(
          "SELECT COUNT(*)::int AS cnt FROM skus"
        );
        if ((countRes.rows[0]?.cnt ?? 0) === 0) {
          for (let i = 0; i < SEED_SKUS.length; i += 1) {
            const sku = SEED_SKUS[i];
            await client.query(
              `INSERT INTO skus (
                 id, item_code, name, category, type_name_en, summary_type,
                 account_id, account_description, unit, unit_price,
                 theoretical_qty, min_qty, yield_std, head_count, sort_order
               ) VALUES (
                 $1, $2, $3, $4, $5, $6,
                 $7, $8, $9, $10,
                 $11, $12, $13, $14, $15
               )
               ON CONFLICT (id) DO NOTHING`,
              [
                sku.id,
                sku.itemCode,
                sku.name,
                sku.category,
                sku.typeNameEn,
                sku.summaryType,
                sku.accountId,
                sku.accountDescription,
                sku.unit,
                sku.unitPrice,
                sku.theoreticalQty,
                sku.minQty,
                sku.yieldStd,
                sku.headCount ?? null,
                i + 1,
              ]
            );
          }
        }

        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        bootstrapPromise = null;
        throw err;
      } finally {
        client.release();
      }
    })();
  }
  await bootstrapPromise;
}
