import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** کنتورها / شناسه‌هایی که کاربر برای پایش اضافه کرده است */
export const meters = pgTable(
  "meters",
  {
    id: serial("id").primaryKey(),
    identifier: varchar("identifier", { length: 40 }).notNull(),
    identifierType: varchar("identifier_type", { length: 16 })
      .notNull()
      .default("meter"), // meter | bill
    label: varchar("label", { length: 160 }),
    groupName: varchar("group_name", { length: 120 }),
    status: varchar("status", { length: 16 }).notNull().default("pending"), // pending | ok | error
    lastError: text("last_error"),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("meters_identifier_unique").on(table.identifier),
    index("meters_created_at_idx").on(table.createdAt),
  ],
);

/** هر بار استعلام، یک عکس (snapshot) از وضعیت کنتور ذخیره می‌شود */
export const readings = pgTable(
  "meter_readings",
  {
    id: serial("id").primaryKey(),
    meterId: integer("meter_id")
      .notNull()
      .references(() => meters.id, { onDelete: "cascade" }),
    meterNumber: varchar("meter_number", { length: 40 }),
    billId: varchar("bill_id", { length: 40 }),
    paymentId: varchar("payment_id", { length: 40 }),
    companyName: varchar("company_name", { length: 120 }),
    customerName: varchar("customer_name", { length: 180 }),
    customerCode: varchar("customer_code", { length: 40 }),
    address: text("address"),
    city: varchar("city", { length: 80 }),
    province: varchar("province", { length: 80 }),
    tariffType: varchar("tariff_type", { length: 60 }),
    phase: varchar("phase", { length: 40 }),
    debtAmount: integer("debt_amount").notNull().default(0),
    paidAmount: integer("paid_amount").notNull().default(0),
    consumptionKwh: integer("consumption_kwh").notNull().default(0),
    previousConsumptionKwh: integer("previous_consumption_kwh").notNull().default(0),
    readingCurrent: integer("reading_current").notNull().default(0),
    readingPrevious: integer("reading_previous").notNull().default(0),
    periodLabel: varchar("period_label", { length: 60 }),
    billStatus: varchar("bill_status", { length: 24 }).notNull().default("unpaid"),
    issueDate: timestamp("issue_date", { withTimezone: true }),
    dueDate: timestamp("due_date", { withTimezone: true }),
    lastReadingAt: timestamp("last_reading_at", { withTimezone: true }),
    lastPaymentAt: timestamp("last_payment_at", { withTimezone: true }),
    history: jsonb("history")
      .$type<{ period: string; consumptionKwh: number; amount: number }[]>()
      .notNull()
      .default([]),
    source: varchar("source", { length: 16 }).notNull().default("demo"),
    raw: jsonb("raw"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("readings_meter_id_idx").on(table.meterId),
    index("readings_fetched_at_idx").on(table.fetchedAt),
  ],
);

/** تاریخچهٔ فایل‌های اکسل بارگذاری‌شده */
export const importBatches = pgTable("import_batches", {
  id: serial("id").primaryKey(),
  fileName: varchar("file_name", { length: 240 }),
  totalRows: integer("total_rows").notNull().default(0),
  insertedRows: integer("inserted_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  invalidRows: integer("invalid_rows").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** تنظیمات اتصال به سامانه «برق من» */
export const appSettings = pgTable("app_settings", {
  id: integer("id").primaryKey().default(1),
  providerMode: varchar("provider_mode", { length: 16 }).notNull().default("demo"), // demo | live
  apiBaseUrl: text("api_base_url"),
  apiKey: text("api_key"),
  proxyUrl: text("proxy_url"),
  httpMethod: varchar("http_method", { length: 8 }).notNull().default("POST"),
  amountUnit: varchar("amount_unit", { length: 8 }).notNull().default("toman"), // toman | rial
  timeoutMs: integer("timeout_ms").notNull().default(12000),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** جلسه احراز هویت حساب کاربر در سامانه برق من (SAAPA) */
export const providerAccounts = pgTable("provider_accounts", {
  id: integer("id").primaryKey().default(1),
  mobile: varchar("mobile", { length: 15 }).notNull(),
  token: text("token").notNull(),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  firstName: varchar("first_name", { length: 120 }),
  lastName: varchar("last_name", { length: 120 }),
  mobileNumber: varchar("mobile_number", { length: 20 }),
  nationalCode: varchar("national_code", { length: 20 }),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
});

/** قبوض/انشعاب‌های واقعی که از حساب برق من کاربر خوانده شده‌اند */
export const saapaBills = pgTable(
  "saapa_bills",
  {
    id: serial("id").primaryKey(),
    billIdentifier: varchar("bill_identifier", { length: 24 }).notNull(),
    serialNumber: varchar("serial_number", { length: 40 }),
    title: varchar("title", { length: 200 }),
    debtRial: integer("debt_rial").notNull().default(0),
    isPaid: varchar("is_paid", { length: 8 }),
    companyTitle: varchar("company_title", { length: 120 }),
    city: varchar("city", { length: 80 }),
    customerName: varchar("customer_name", { length: 160 }),
    marketType: varchar("market_type", { length: 80 }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("saapa_bills_identifier_unique").on(table.billIdentifier)],
);

export type ProviderAccount = typeof providerAccounts.$inferSelect;
export type SaapaBillRow = typeof saapaBills.$inferSelect;

export type Meter = typeof meters.$inferSelect;
export type NewMeter = typeof meters.$inferInsert;
export type Reading = typeof readings.$inferSelect;
export type NewReading = typeof readings.$inferInsert;
export type AppSettings = typeof appSettings.$inferSelect;
export type ImportBatch = typeof importBatches.$inferSelect;
