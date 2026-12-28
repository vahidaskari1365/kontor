export type IdentifierType = "meter" | "bill";
export type ProviderMode = "public" | "live" | "demo";
/** منبع واقعی داده: سرویس مستقیم برق من (SAAPA)، پیشخوان ساپا یا واسط سفارشی */
export type DataSource = "saapa" | "pishkhan" | "custom" | "manual" | "demo";
export type BillStatus = "paid" | "unpaid" | "overdue";
export type MeterStatus = "pending" | "ok" | "error";

export type ConsumptionPoint = {
  period: string;
  consumptionKwh: number;
  /** مبلغ قابل پرداخت همان دوره (تومان) — قبض پرداخت‌شده: مبلغ قبض، قبض بدهکار: بدهی */
  amount: number;
  /** وضعیت پرداخت آن دوره — بدهکار یا پرداخت‌شده */
  paid?: boolean;
  /** شناسه قبض همان دوره (۱۳ رقم) */
  billId?: string;
  /** تعداد روز دوره */
  days?: number;
  /** دیماند ثبت‌شدهٔ همان دوره (kW) — اگر سرویس بدهد */
  demandKw?: number;
  /** جمع شمارنده‌های کنتور هنگام قرائت همان دوره (بدون ضریب) — برای محاسبهٔ مصرف از اختلاف قرائت‌ها */
  registers?: number;
};

/** داده‌ای که از سامانه برق من (یا شبیه‌ساز) دریافت می‌شود */
export type MeterSnapshot = {
  meterNumber: string;
  billId: string;
  paymentId?: string;
  companyName?: string;
  customerName: string;
  customerCode: string;
  address: string;
  city: string;
  province: string;
  tariffType: string;
  phase: string;
  debtAmount: number;
  paidAmount: number;
  consumptionKwh: number;
  previousConsumptionKwh: number;
  readingCurrent: number;
  readingPrevious: number;
  /** دیماند ثبت‌شده (kW) — فقط اگر سرویس بدهد؛ در غیر این صورت null */
  demandKw?: number | null;
  periodLabel: string;
  billStatus: BillStatus;
  issueDate: string;
  dueDate: string;
  lastReadingAt: string;
  lastPaymentAt: string | null;
  history: ConsumptionPoint[];
  source: DataSource;
  /** داده از مسیر جایگزین (پیشخوان) گرفته شده و کامل نیست */
  degraded?: boolean;
  /** توضیح فارسی برای حالت دادهٔ جزئی */
  notice?: string;
  raw?: Record<string, unknown>;
};

export type ReadingDTO = {
  id: number;
  meterNumber: string;
  billId: string;
  paymentId: string;
  companyName: string;
  customerName: string;
  customerCode: string;
  address: string;
  city: string;
  province: string;
  tariffType: string;
  phase: string;
  debtAmount: number;
  paidAmount: number;
  consumptionKwh: number;
  previousConsumptionKwh: number;
  readingCurrent: number;
  readingPrevious: number;
  /** دیماند ثبت‌شده (kW) — اگر سرویس نداده باشد null */
  demandKw: number | null;
  periodLabel: string;
  billStatus: BillStatus;
  issueDate: string | null;
  dueDate: string | null;
  lastReadingAt: string | null;
  lastPaymentAt: string | null;
  history: ConsumptionPoint[];
  source: string;
  fetchedAt: string;
};

export type MeterDTO = {
  id: number;
  identifier: string;
  identifierType: IdentifierType;
  label: string | null;
  groupName: string | null;
  status: MeterStatus;
  lastError: string | null;
  lastFetchedAt: string | null;
  createdAt: string;
  reading: ReadingDTO | null;
};

export type MetersSummary = {
  totalMeters: number;
  totalDebt: number;
  totalConsumption: number;
  unpaidCount: number;
  overdueCount: number;
  errorCount: number;
  fetchedCount: number;
  lastFetchedAt: string | null;
};

export type MeterListResponse = {
  meters: MeterDTO[];
  summary: MetersSummary;
  providerMode: ProviderMode;
  accountConnected?: boolean;
  history?: { totalDebt: number; fetchedAt: string }[];
};

/** فاز استعلام گروهی — «lookup» دورهٔ اصلی و «retry» تلاش مجدد خودکار موارد ناموفق */
export type RefreshPhase = "lookup" | "retry";

export type RefreshItemResult = {
  id: number;
  identifier: string;
  ok: boolean;
  error?: string;
  /** در تلاش مجدد خودکار موفق/ناموفق شده است */
  retried?: boolean;
};

export type RefreshResponse = {
  results: RefreshItemResult[];
  accountConnected?: boolean;
  meters: MeterDTO[];
  summary: MetersSummary;
  providerMode: ProviderMode;
  durationMs: number;
};

export type ImportRow = {
  identifier: string;
  identifierType?: IdentifierType;
  label?: string | null;
  groupName?: string | null;
};

export type ImportResponse = {
  total: number;
  inserted: number;
  duplicate: number;
  invalid: number;
  invalidRows: { row: number; identifier: string; reason: string }[];
  batchId: number | null;
  createdMeterIds: number[];
};

export type ProviderConfig = {
  providerMode: ProviderMode;
  apiBaseUrl: string;
  apiKey: string;
  proxyUrl: string;
  httpMethod: "POST" | "GET";
  amountUnit: "toman" | "rial";
  timeoutMs: number;
};

export type ProviderStatus = {
  connected: boolean;
  mobile: string;
  displayName: string;
  nationalCode: string;
  connectedAt: string | null;
  tokenExpiresAt: string | null;
  lastSyncAt: string | null;
  baseUrl: string;
  billCount: number;
  bills: {
    billIdentifier: string;
    serialNumber: string;
    title: string;
    debtToman: number;
    isPaid: boolean;
    companyTitle: string;
    city: string;
    customerName: string;
  }[];
};

export type OtpStep = "code-sent" | "connected";

/** قرائت زندهٔ کنتور از پیشخوان ساپا (بدون توکن، بدون فیلتر جغرافیایی) */
export type LiveReadingDTO = {
  billIdentifier: string;
  serialNumber: string | null;
  customerName: string | null;
  /** تاریخ آخرین قرائت (شمسی، مثل ۱۴۰۵/۱۰/۰۱) */
  lastReadDate: string | null;
  lastReadIso: string | null;
  /** شمارندهٔ هر تعرفه — تجمعی از نصب کنتور */
  registers: { normal: number; peak: number; low: number };
  registerTotal: number;
  /** ضریب کنتور (ترانس جریان) */
  adjustmentFactor: number | null;
  digitNumber: number | null;
  /** تعداد روز دورهٔ جاری */
  days: number | null;
  /** نوع کنتور */
  counterType: number | null;
  fetchedAt: string;
};

/** قبض شناخته‌شدهٔ حساب برق من (کش سمت مرورگر — نگاشت شماره بدنه به شناسه قبض) */
export type CachedBill = {
  billIdentifier: string;
  serialNumber: string | null;
  title: string | null;
  debtRial: number;
  isPaid: boolean;
  companyTitle: string | null;
  city: string | null;
  customerName: string | null;
  marketType: string | null;
  lastSeenAt: string;
};

export type SettingsDTO = {
  providerMode: ProviderMode;
  apiBaseUrl: string;
  proxyUrl: string;
  httpMethod: "POST" | "GET";
  amountUnit: "toman" | "rial";
  timeoutMs: number;
  hasApiKey: boolean;
  apiKeyHint: string;
  updatedAt: string | null;
  envConfigured: boolean;
};
