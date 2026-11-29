import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { ensureSchema } from "./ensure-schema";

/**
 * اتصال پایگاه‌داده به‌صورت تنبل (lazy) ساخته می‌شود تا نبودِ موقت
 * DATABASE_URL باعث خطای import در API نشود (در حالت توسعه، چنین خطایی
 * صفحه HTML به‌جای JSON برمی‌گرداند).
 *
 * سازگاری با ورسل (Serverless):
 * - اگر DATABASE_URL تنظیم نشده باشد، در تولید (production) خطای واضح فارسی
 *   داده می‌شود نه تلاش بی‌فایده برای اتصال به 127.0.0.1.
 * - برای پایگاه‌داده‌های ابری (Vercel Postgres / Neon / Supabase) SSL خودکار فعال می‌شود.
 * - روی توابع Serverless هر نمونه فقط یک اتصال در پول نگه می‌دارد تا سقف اتصال
 *   پایگاه‌داده ابری پر نشود.
 * - اولین کوئری هر نمونه، در صورت نیاز جدول‌ها را خودکار می‌سازد (بدون دستور دستی).
 */

const DEV_FALLBACK_URL = "postgresql://postgres:postgres@127.0.0.1:5432/app_db";

const databaseUrl = process.env.DATABASE_URL?.trim()
  || (process.env.NODE_ENV === "production" ? "" : DEV_FALLBACK_URL);

function missingDatabaseUrlError(): Error {
  return new Error(
    "پایگاه‌داده تنظیم نشده است: متغیر محیطی DATABASE_URL یافت نشد. "
    + "در ورسل به بخش Storage بروید، یک پایگاه‌داده Postgres بسازید و آن را به همین پروژه وصل کنید "
    + "(DATABASE_URL خودکار تزریق می‌شود)، سپس پروژه را دوباره Deploy کنید.",
  );
}

/** تشخیص خودکار SSL: برای میزبان‌های ابری فعال، برای localhost خاموش */
function resolveSsl(rawUrl: string): boolean | { rejectUnauthorized: false } {
  try {
    const url = new URL(rawUrl);
    // فقط پروتکل PostgreSQL؛ آدرس‌های دیگر را pg خودش خطا می‌دهد
    if (!/^postgres(ql)?:$/.test(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    const sslmode = (url.searchParams.get("sslmode") ?? "").toLowerCase();
    const sslParam = (url.searchParams.get("ssl") ?? "").toLowerCase();
    const isLocal = ["localhost", "127.0.0.1", "::1", "0.0.0.0"].includes(host)
      || host.endsWith(".local")
      || host.endsWith(".internal");

    if (sslmode === "disable" || sslParam === "false") return false;
    if (sslmode || sslParam === "true" || !isLocal) return { rejectUnauthorized: false };
    return false;
  } catch {
    // آدرس نامعتبر است؛ بگذاریم pg خودش خطای واضح بدهد
    return false;
  }
}

const isServerless = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY,
);

const globalForDb = globalThis as typeof globalThis & {
  __barghinoPgPool?: Pool;
};

function createPool(): Pool {
  return new Pool({
    connectionString: databaseUrl || undefined,
    ssl: databaseUrl ? resolveSsl(databaseUrl) : false,
    max: isServerless ? 1 : 10,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 10000,
  });
}

/**
 * یک لایهٔ محافظ روی Pool: پیش از نخستین کوئری واقعی هر نمونهٔ سرور،
 * اسکیمای پایگاه‌داده (در صورت نبودِ جدول‌ها) خودکار ساخته می‌شود.
 */
function gateWithSchema(client: Pool): Pool {
  const runSchemaStatement = (statement: string) =>
    client.query(statement) as unknown as Promise<unknown>;

  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "query" || prop === "connect") {
        return async (...args: unknown[]) => {
          if (!databaseUrl) throw missingDatabaseUrlError();
          await ensureSchema(runSchemaStatement);
          return (target[prop] as unknown as (...a: unknown[]) => unknown)(...args);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  }) as Pool;
}

const rawPool = globalForDb.__barghinoPgPool ?? createPool();
globalForDb.__barghinoPgPool = rawPool;

rawPool.on("error", (error) => {
  console.error("[db] idle client error:", error.message);
});

export const pool = gateWithSchema(rawPool);

export const db = drizzle(pool);

// گرم‌کردن: ساخت جدول‌ها هم‌زمان با سردشدن نمونهٔ سرور آغاز می‌شود تا نخستین
// درخواست کاربر منتظر نماند. خطاها در نخستین کوئری واقعی گزارش می‌شوند.
void (async () => {
  try {
    if (databaseUrl) {
      await ensureSchema((statement) => rawPool.query(statement) as unknown as Promise<unknown>);
    }
  } catch {
    /* نادیده گرفته می‌شود؛ در نخستین درخواست دوباره تلاش می‌شود */
  }
})();

/** بررسی سریع سلامت اتصال پایگاه‌داده */
export async function pingDatabase(): Promise<{ ok: boolean; error?: string }> {
  try {
    await pool.query("select 1");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "خطای نامشخص" };
  }
}
