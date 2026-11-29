import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * اتصال پایگاه‌داده به‌صورت تنبل (lazy) ساخته می‌شود تا نبودِ موقت
 * DATABASE_URL باعث خطای import در API نشود (در حالت توسعه، چنین خطایی
 * صفحه HTML به‌جای JSON برمی‌گرداند).
 */
const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/app_db";

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 8000,
  });

pool.on("error", (error) => {
  console.error("[db] idle client error:", error.message);
});

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);

/** بررسی سریع سلامت اتصال پایگاه‌داده */
export async function pingDatabase(): Promise<{ ok: boolean; error?: string }> {
  try {
    await pool.query("select 1");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "خطای نامشخص" };
  }
}
