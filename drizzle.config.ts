import "dotenv/config";
import { defineConfig } from "drizzle-kit";

/**
 * drizzle-kit آدرس پایگاه‌داده را از متغیر محیطی DATABASE_URL می‌خواند
 * (فایل .env هم به‌صورت خودکار خوانده می‌شود) تا همین دستور هم روی
 * پایگاه‌داده محلی و هم روی پایگاه‌داده ابری (مثلاً Vercel Postgres) کار کند:
 *
 *   DATABASE_URL=postgres://... npx drizzle-kit push
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: {
    url:
      process.env.DATABASE_URL?.trim()
      || "postgresql://postgres:postgres@127.0.0.1:5432/app_db",
  },
});
