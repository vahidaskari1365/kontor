import "server-only";

/**
 * ساخت خودکار اسکیمای پایگاه‌داده در اولین اجرا.
 *
 * هدف: روی ورسل (یا هر میزبان تازه) به‌محض آنکه DATABASE_URL به یک پایگاه‌داده
 * PostgreSQL خالی اشاره کند، جدول‌ها بدون هیچ دستور دستی ساخته شوند.
 * این ماژول هر دستور را idempotent می‌سازد (IF NOT EXISTS) تا اجرای مکرر بی‌ضرر باشد.
 */

const statements: string[] = [
  `CREATE TABLE IF NOT EXISTS "app_settings" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "provider_mode" varchar(16) DEFAULT 'demo' NOT NULL,
  "api_base_url" text,
  "api_key" text,
  "proxy_url" text,
  "http_method" varchar(8) DEFAULT 'POST' NOT NULL,
  "amount_unit" varchar(8) DEFAULT 'toman' NOT NULL,
  "timeout_ms" integer DEFAULT 12000 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "import_batches" (
  "id" serial PRIMARY KEY NOT NULL,
  "file_name" varchar(240),
  "total_rows" integer DEFAULT 0 NOT NULL,
  "inserted_rows" integer DEFAULT 0 NOT NULL,
  "duplicate_rows" integer DEFAULT 0 NOT NULL,
  "invalid_rows" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "meters" (
  "id" serial PRIMARY KEY NOT NULL,
  "identifier" varchar(40) NOT NULL,
  "identifier_type" varchar(16) DEFAULT 'meter' NOT NULL,
  "label" varchar(160),
  "group_name" varchar(120),
  "status" varchar(16) DEFAULT 'pending' NOT NULL,
  "last_error" text,
  "last_fetched_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "provider_accounts" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "mobile" varchar(15) NOT NULL,
  "token" text NOT NULL,
  "token_expires_at" timestamp with time zone,
  "first_name" varchar(120),
  "last_name" varchar(120),
  "mobile_number" varchar(20),
  "national_code" varchar(20),
  "connected_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_sync_at" timestamp with time zone
)`,
  `CREATE TABLE IF NOT EXISTS "meter_readings" (
  "id" serial PRIMARY KEY NOT NULL,
  "meter_id" integer NOT NULL,
  "meter_number" varchar(40),
  "bill_id" varchar(40),
  "payment_id" varchar(40),
  "company_name" varchar(120),
  "customer_name" varchar(180),
  "customer_code" varchar(40),
  "address" text,
  "city" varchar(80),
  "province" varchar(80),
  "tariff_type" varchar(60),
  "phase" varchar(40),
  "debt_amount" integer DEFAULT 0 NOT NULL,
  "paid_amount" integer DEFAULT 0 NOT NULL,
  "consumption_kwh" integer DEFAULT 0 NOT NULL,
  "previous_consumption_kwh" integer DEFAULT 0 NOT NULL,
  "reading_current" integer DEFAULT 0 NOT NULL,
  "reading_previous" integer DEFAULT 0 NOT NULL,
  "period_label" varchar(60),
  "bill_status" varchar(24) DEFAULT 'unpaid' NOT NULL,
  "issue_date" timestamp with time zone,
  "due_date" timestamp with time zone,
  "last_reading_at" timestamp with time zone,
  "last_payment_at" timestamp with time zone,
  "history" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "source" varchar(16) DEFAULT 'demo' NOT NULL,
  "raw" jsonb,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS "saapa_bills" (
  "id" serial PRIMARY KEY NOT NULL,
  "bill_identifier" varchar(24) NOT NULL,
  "serial_number" varchar(40),
  "title" varchar(200),
  "debt_rial" integer DEFAULT 0 NOT NULL,
  "is_paid" varchar(8),
  "company_title" varchar(120),
  "city" varchar(80),
  "customer_name" varchar(160),
  "market_type" varchar(80),
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
)`,
  // PostgreSQL «ADD CONSTRAINT IF NOT EXISTS» ندارد؛ با DO block بررسی می‌شود
  `DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'meter_readings_meter_id_meters_id_fk'
  ) THEN
    ALTER TABLE "meter_readings" ADD CONSTRAINT "meter_readings_meter_id_meters_id_fk"
      FOREIGN KEY ("meter_id") REFERENCES "public"."meters"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "meters_identifier_unique" ON "meters" USING btree ("identifier")`,
  `CREATE INDEX IF NOT EXISTS "meters_created_at_idx" ON "meters" USING btree ("created_at")`,
  `CREATE INDEX IF NOT EXISTS "readings_meter_id_idx" ON "meter_readings" USING btree ("meter_id")`,
  `CREATE INDEX IF NOT EXISTS "readings_fetched_at_idx" ON "meter_readings" USING btree ("fetched_at")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "saapa_bills_identifier_unique" ON "saapa_bills" USING btree ("bill_identifier")`,
];

let pending: Promise<void> | null = null;

/**
 * اجرای یک‌بارهٔ اسکیما در طول عمر هر نمونهٔ سرور.
 * اگر اجرای قبلی شکست بخورد، در فراخوانی بعدی دوباره تلاش می‌شود.
 *
 * @param run اجراکنندهٔ یک دستور SQL خام (بدون پارامتر)
 */
export async function ensureSchema(run: (statement: string) => Promise<unknown>): Promise<void> {
  if (!pending) {
    pending = (async () => {
      for (const statement of statements) {
        await run(statement);
      }
    })();
    pending.catch(() => {
      pending = null; // اجازهٔ تلاش دوباره در درخواست بعدی
    });
  }
  return pending;
}
