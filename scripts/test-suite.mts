/**
 * تست جامع نرم‌افزار برقینو — بدون مرورگر واقعی و بدون شبکه واقعی
 *
 * اجرا:  npm test
 *
 * این مجموعه شبیه‌سازی می‌کند:
 *   - IndexedDB مرورگر (fake-indexeddb)
 *   - شبکه (fetch شبیه‌سازی‌شده برای /api/* و سرویس برق من)
 * و بعد لایهٔ واقعی برنامه (src/lib/store.ts و توابع مشترک) را در مقیاس
 * ۳۰۰ کنتور می‌آزماید: صحت داده، هم‌زمانی، تلاش مجدد، پیشرفت، و ذخیره‌سازی.
 */
import assert from "node:assert/strict";
import "fake-indexeddb/auto";

/* ------------------------------------------------------------------ */
/* شبیه‌سازی محیط مرورگر                                               */
/* ------------------------------------------------------------------ */

const g = globalThis as unknown as Record<string, unknown>;
g.window = {
  indexedDB: g.indexedDB,
  location: new URL("http://localhost:3000/"),
  sessionStorage: null,
};

/* ------------------------------------------------------------------ */
/* شبکهٔ شبیه‌سازی‌شده                                                  */
/* ------------------------------------------------------------------ */

type RouteStats = { calls: number };
type Route = {
  name: string;
  match: (url: string) => boolean;
  handler: (url: string, init: RequestInit) => Promise<Response> | Response;
  stats: RouteStats;
};

const routes: Route[] = [];
let inFlight = 0;
let maxInFlight = 0;
const unexpectedCalls: string[] = [];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

g.fetch = (async (input: unknown, init: RequestInit = {}) => {
  const url = typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
  for (const route of routes) {
    if (route.match(url)) {
      route.stats.calls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        return await route.handler(url, init);
      } finally {
        inFlight -= 1;
      }
    }
  }
  unexpectedCalls.push(url);
  throw new Error(`درخواست شبیه‌سازی‌نشده: ${url}`);
}) as typeof fetch;

function resetNetwork(): void {
  for (const route of routes) route.stats.calls = 0;
  inFlight = 0;
  maxInFlight = 0;
  unexpectedCalls.length = 0;
}

function addRoute(name: string, match: (url: string) => boolean, handler: Route["handler"]): RouteStats {
  const stats: RouteStats = { calls: 0 };
  routes.push({ name, match, handler, stats });
  return stats;
}

/* ------------------------------------------------------------------ */
/* دادهٔ نمونهٔ سرویس برق من                                            */
/* ------------------------------------------------------------------ */

type PowerBill = Record<string, unknown>;

function powerBill(overrides: Partial<PowerBill> & { bill_identifier: string }): PowerBill {
  return {
    ispaid: false,
    isExpired: false,
    co_code: 23,
    company_name: "توزیع برق تهران بزرگ",
    Phase: 1,
    amper: 25,
    customer_name: "کاربر",
    customer_family: "نمونه",
    serial_number: "SER100",
    total_bill_debt: 0,
    payment_identifier: 12345678,
    payment_dead_line: "1404/08/25",
    site_address: "تهران، خیابان نمونه",
    service_add: "تهران، خیابان نمونه",
    subscriber_base: "555001",
    city: "تهران",
    tariff_type_name: "خانگی",
    total_use: 200,
    active_normaltime_reading: 1100,
    active_peaktime_reading: 0,
    active_low_time_reading: 0,
    active_weekendtime_reading: 0,
    last_read_date: "1404/07/15",
    gross_amount: 1234560,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* اجراکنندهٔ سادهٔ تست‌ها                                              */
/* ------------------------------------------------------------------ */

type TestCase = { name: string; fn: () => Promise<void> | void };
const tests: TestCase[] = [];
const test = (name: string, fn: () => Promise<void> | void): void => {
  tests.push({ name, fn });
};

let passedCount = 0;
const failures: { name: string; error: unknown }[] = [];

async function runAll(): Promise<void> {
  const startedAt = Date.now();
  for (const { name, fn } of tests) {
    const t0 = Date.now();
    try {
      await fn();
      passedCount += 1;
      console.log(`  OK  ${name} (${Date.now() - t0}ms)`);
    } catch (error) {
      failures.push({ name, error });
      console.log(`  FAIL  ${name}`);
      const stack = error instanceof Error ? (error.stack ?? "") : "";
      const location = stack.split("\n").find((line) => line.includes("test-suite") || line.includes("store.ts"));
      if (error instanceof Error) console.log(`    ${error.message.split("\n").slice(0, 12).join("\n    ")}`);
      else console.log(`    ${String(error)}`);
      if (location) console.log(`    ← ${location.trim()}`);
    }
  }
  console.log(`\nنتیجه: ${passedCount} موفق / ${failures.length} ناموفق — کل ${Date.now() - startedAt}ms`);
  if (unexpectedCalls.length) {
    console.log(`درخواست‌های شبیه‌سازی‌نشده: ${unexpectedCalls.slice(0, 3).join(" | ")}`);
  }
  if (failures.length) process.exitCode = 1;
}

/* ------------------------------------------------------------------ */
/* تست‌ها                                                              */
/* ------------------------------------------------------------------ */

const shared = await import("../src/lib/electricity/saapa-shared");
const format = await import("../src/lib/format");
const store = await import("../src/lib/store");
const localDb = await import("../src/lib/local-db");

addRoute("api:config", (url) => url.startsWith("/api/config"), () => jsonResponse({ providerMode: "live" }));

const lookupStats = addRoute(
  "api:lookup",
  (url) => url.startsWith("/api/lookup"),
  async () => {
    await wait(250);
    return jsonResponse({
      snapshot: {
        meterNumber: "DEGRADED", billId: "0000000000000", customerName: "—", customerCode: "",
        address: "—", city: "—", province: "—", tariffType: "—", phase: "—",
        debtAmount: 0, paidAmount: 0, consumptionKwh: 0, previousConsumptionKwh: 0,
        readingCurrent: 0, readingPrevious: 0, periodLabel: "دوره جاری", billStatus: "unpaid",
        issueDate: new Date().toISOString(), dueDate: new Date().toISOString(),
        lastReadingAt: new Date().toISOString(), lastPaymentAt: null, history: [], source: "pishkhan",
      },
      providerMode: "live",
      existingMeterId: null,
      degraded: true,
      notice: "دادهٔ جزئی",
      identifier: "0000000000000",
      identifierType: "bill",
    });
  },
);

/** برنامهٔ پاسخ‌دهی فعلی مسیر مستقیم GetPowerBillData — هر تست خودش تنظیم می‌کند */
type PowerBillPlan = (billIdentifier: string) => Promise<Response> | Response;
let powerBillPlanner: PowerBillPlan = () => jsonResponse({ status: 500, message: "پاسخی تعریف نشده" }, 500);

const powerBillStats = addRoute(
  "saapa:GetPowerBillData",
  (url) => url.includes("/api/ebills/GetPowerBillData"),
  async (_url, init) => {
    const body = JSON.parse(String(init.body ?? "{}")) as { bill_identifier?: string };
    return powerBillPlanner(String(body.bill_identifier ?? ""));
  },
);

const liveStats = addRoute(
  "api:live",
  (url) => url.startsWith("/api/live"),
  async (url, init) => {
    let billIdentifier = "";
    try {
      const body = JSON.parse(String(init.body ?? "{}")) as { billIdentifier?: string };
      billIdentifier = String(body.billIdentifier ?? "");
    } catch {
      /* مسیر جایگزین GET — بدون بدنه */
    }
    if (!billIdentifier) {
      const m = url.match(/billIdentifier=(\d+)/);
      billIdentifier = m?.[1] ?? "";
    }
    return jsonResponse({
      live: {
        billIdentifier,
        serialNumber: "SERLIVE",
        customerName: "کاربر نمونه",
        lastReadDate: "۱۴۰۵/۱۰/۰۱",
        lastReadIso: "2027-03-21T00:00:00.000Z",
        registers: { normal: 1250, peak: 0, low: 0 },
        registerTotal: 1250,
        adjustmentFactor: 1,
        digitNumber: 5,
        days: 12,
        counterType: 1,
        fetchedAt: new Date().toISOString(),
      },
      providerMode: "public",
    });
  },
);
void liveStats;

/* ---------------- توابع محض: قالب و شناسه ---------------- */

test("قالب: normalizeIdentifier ارقام فارسی/عربی و نویسه‌های اضافی را پاک می‌کند", () => {
  assert.equal(format.normalizeIdentifier("۱۲۳۴/۵۶"), "123456");
  assert.equal(format.normalizeIdentifier(" ٠١٢٣٤٥  "), "012345");
  assert.equal(format.normalizeIdentifier(null), "");
});

test("قالب: validateIdentifier مرزهای طول را درست رد می‌کند", () => {
  assert.equal(format.validateIdentifier("1234567890123").ok, true);
  assert.equal(format.validateIdentifier("12345").ok, false);
  assert.equal(format.validateIdentifier("123456789012345678901").ok, false);
  assert.equal(format.validateIdentifier("").ok, false);
  assert.equal(format.validateIdentifier("", { required: false }).ok, true);
});

test("قالب: formatNumber گروه‌بندی سه‌رقمی با ارقام فارسی", () => {
  assert.equal(format.formatNumber(1234567), "۱٬۲۳۴٬۵۶۷");
  assert.equal(format.formatNumber(null), "—");
  assert.equal(format.formatNumber(-500), "-۵۰۰");
});

test("قالب: jalaliPeriodSortKey مرتب‌سازی درست دوره‌های شمسی", () => {
  assert.equal(format.jalaliPeriodSortKey("مهر ۱۴۰۴"), "1404-07");
  assert.equal(format.jalaliPeriodSortKey("۱۴۰۴/۰۷"), "1404-07");
  assert.equal(format.jalaliPeriodSortKey("اردیبهشت 1403"), "1403-02");
  assert.equal(format.jalaliPeriodSortKey("1403/11"), "1403-11");
  assert.equal(format.jalaliPeriodSortKey("1404"), "1404-98");
  assert.equal(format.jalaliPeriodSortKey(null), "9999-99");
  assert.equal(format.jalaliPeriodSortKey("دوره جاری"), "9999-99");
  const labels = ["مرداد 1404", "فروردین 1403", "شهریور 1404", "مهر 1404", "اسفند 1402", "دی 1404"];
  const sorted = [...labels].sort((a, b) => {
    const ka = format.jalaliPeriodSortKey(a);
    const kb = format.jalaliPeriodSortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  assert.deepEqual(sorted, ["اسفند 1402", "فروردین 1403", "مرداد 1404", "شهریور 1404", "مهر 1404", "دی 1404"]);
});

/* ---------------- توابع مشترک ساپا ---------------- */

test("ساپا: subscriptionKeyOf کلید ۷ رقمی اشتراک (با ارقام فارسی)", () => {
  assert.equal(shared.subscriptionKeyOf("1234567890123"), "1234567");
  assert.equal(shared.subscriptionKeyOf("۱۲۳۴۵۶۷۸۹۰۱۲۳"), "1234567");
  assert.equal(shared.subscriptionKeyOf("123"), "123");
});

test("ساپا: normalizeSaapaBase و تشخیص فیلتر جغرافیایی", () => {
  assert.equal(shared.normalizeSaapaBase("https://uiapi2.saapa.ir/"), "https://uiapi2.saapa.ir");
  assert.equal(shared.normalizeSaapaBase(""), "https://uiapi2.saapa.ir");
  assert.equal(shared.looksLikeGeoBlock(403, "<!doctype html><html>Access Denied"), true);
  assert.equal(shared.looksLikeGeoBlock(200, "blocked from your IP or location"), true);
  assert.equal(shared.looksLikeGeoBlock(200, '{"status":200}'), false);
});

test("ساپا: اعتبارسنجی موبایل و کد تأیید", () => {
  assert.equal(shared.assertSaapaMobile("۰۹۱۲۳۴۵۶۷۸۹"), "09123456789");
  assert.equal(shared.assertSaapaMobile("989121234567"), "989121234567");
  assert.throws(() => shared.assertSaapaMobile("12345"));
  assert.equal(shared.normalizeOtpCode("۱۲۳۴"), "1234");
  assert.equal(shared.assertBillIdentifier(" ۱۲۳۴۵۶۷۸۹۰۱۲۳ "), "1234567890123");
  assert.throws(() => shared.assertBillIdentifier(""));
});

test("ساپا: mapSaapaBillToSnapshot نگاشت کامل (ریال→تومان، وضعیت، دوره، فاز)", () => {
  /* پرداخت‌شدهٔ بی‌بدهی: بدهی صفر → مبلغ پرداخت دقیق و وضعیت سبز */
  const paid = shared.mapSaapaBillToSnapshot({
    billIdentifier: "1234567890123",
    identifierType: "bill",
    identifier: "1234567890123",
    powerBill: powerBill({
      bill_identifier: "1234567890123",
      total_bill_debt: 0,
      total_use: 321,
      ispaid: true,
      gross_amount: 9876540,
      Phase: 3,
      amper: 25,
      serial_number: "SER777",
      last_read_date: "1404/07/15",
    }) as never,
  });
  assert.equal(paid.billId, "1234567890123");
  assert.equal(paid.meterNumber, "SER777");
  assert.equal(paid.debtAmount, 0);
  assert.equal(paid.paidAmount, 987654);
  assert.equal(paid.consumptionKwh, 321);
  assert.equal(paid.billStatus, "paid");
  assert.equal(paid.periodLabel, "مهر ۱۴۰۴");
  assert.ok(paid.phase.includes("سه‌فاز"));
  assert.equal(paid.readingCurrent, 1100);

  /* بدهکار: بدهی مثبت بر پرچم پرداخت مقدم است — مبلغ باید دقیق نشان داده شود
     (رفع اشکال «مبلغ رو نمیداد که این بده») */
  const debtor = shared.mapSaapaBillToSnapshot({
    billIdentifier: "1234567890123",
    identifierType: "bill",
    identifier: "1234567890123",
    powerBill: powerBill({
      bill_identifier: "1234567890123",
      total_bill_debt: 1234560,
      ispaid: true,
      gross_amount: 9876540,
      payment_dead_line: "1406/01/01",
    }) as never,
  });
  assert.equal(debtor.debtAmount, 123456, "مبلغ بدهکار باید دقیق و بر حسب تومان باشد");
  assert.equal(debtor.paidAmount, 0, "با بدهی واقعی نباید مبلغ پرداخت نمایش داده شود");
  assert.notEqual(debtor.billStatus, "paid", "قبض بدهکار نباید سبز (پرداخت‌شده) شود");
});

test("ساپا: قبض پرداخت‌نشدهٔ گذشته از مهلت = معوق", () => {
  const snapshot = shared.mapSaapaBillToSnapshot({
    billIdentifier: "1234567890123",
    identifierType: "bill",
    identifier: "1234567890123",
    powerBill: powerBill({
      bill_identifier: "1234567890123",
      ispaid: false,
      total_bill_debt: 500000,
      payment_dead_line: "1403/01/01",
    }) as never,
  });
  assert.equal(snapshot.billStatus, "overdue");
  assert.equal(snapshot.debtAmount, 50000);
});

test("ساپا: خطای نشست منقضی (کد ۵۶۱) پیام راهنما می‌دهد", () => {
  const message = shared.readError({ error: [{ ErrorCode: 561, ErrorMsg: "token" }] }, 200);
  assert.ok(message.includes("منقضی"));
});

test("شناسهٔ ۱۴ رقمی باغ ۱ — پیشخوان با شناسهٔ واقعی ۱۳ رقمی همان اشتراک جبران می‌شود", async () => {
  resetNetwork();
  const seen: string[] = [];
  addRoute(
    "pishkhan:GetLastReadData",
    (url) => url.includes("/api/sale/GetLastReadData"),
    async (_url, init) => {
      const body = JSON.parse(String(init.body ?? "{}")) as { bill_identifier?: string };
      const id = String(body.bill_identifier ?? "");
      seen.push(id);
      if (id !== "6666815406222") {
        /* پیشخوان شناسهٔ ۱۴ رقمی و شناسه‌های ناشناخته را نمی‌شناسد (سناریوی واقعی باغ ۱) */
        return jsonResponse({ status: 400, message: "شناسه قبض یافت نشد" }, 400);
      }
      return jsonResponse({
        status: 200,
        data: {
          bill_identifier: id,
          last_read_date: "1405/09/01",
          normal: 21916.53,
          peak: 6304.99,
          low: 11820.02,
          adjustment_factor: 60,
          digit_number: 6,
          days: 36,
          customer_name: "واحدکشاورزي شهيدبهشتي",
          serial_number: "11049611067598",
        },
      });
    },
  );
  const { fetchLastReadData } = await import("../src/lib/electricity/pishkhan");
  const lastRead = await fetchLastReadData("66668154062222");
  assert.deepEqual(
    seen,
    ["66668154062222", "66668154062222", "6666815406222"],
    "اول شناسهٔ اصلی با یک تلاش مجدد گذرا، سپس شناسهٔ واقعی ۱۳ رقمی",
  );
  assert.equal(lastRead.normal, 21916.53);
  assert.equal(lastRead.adjustment_factor, 60);

  /* شناسهٔ ۱۳ رقمی ناشناخته — بدون جبران، خطای صادقانه */
  const beforeUnknown = seen.length;
  await assert.rejects(() => fetchLastReadData("2100000000001"), /شناسه قبض یافت نشد/);
  assert.deepEqual(seen.slice(beforeUnknown), ["2100000000001", "2100000000001"], "شناسهٔ ناشناخته فقط تلاش مجدد می‌شود نه جبران");
});

/* ---------------- استعلام سریع: مسابقهٔ دو مسیر ---------------- */

const RACE_ID = "9000001000001";

test("استعلام: مسیر مستقیم سریع‌تر برنده می‌شود و preferDirect یاد گرفته می‌شود", async () => {
  await store.saveStoredSettings({ preferDirect: false });
  await store.saveBillsCache([]);
  powerBillPlanner = async (id) => {
    await wait(40);
    return jsonResponse({
      status: 200,
      data: powerBill({ bill_identifier: id, total_bill_debt: 4321000, total_use: 350 }),
    });
  };
  const context: Record<string, unknown> = {};
  const result = await store.quickLookup(RACE_ID, "bill", context as never);
  assert.ok(!result.degraded, "نتیجهٔ کامل مسیر مستقیم باید برنده شود نه دادهٔ جزئی سرور");
  assert.equal(result.snapshot.debtAmount, 432100);
  assert.equal(context.preferDirect, true, "کورتکس گروه باید مستقیم را یاد گرفته باشد");
  await wait(60);
  assert.equal((await store.getStoredSettings()).preferDirect, true, "تنظیمات ذخیره‌شده هم باید مستقیم شود");
});

test("استعلام: با preferDirect فعال، سرور اصلاً صدا زده نمی‌شود", async () => {
  await store.saveStoredSettings({ preferDirect: true });
  resetNetwork();
  const lookupCallsBefore = lookupStats.calls;
  const result = await store.quickLookup("9000001000002", "bill");
  assert.equal(result.snapshot.billId, "9000001000002");
  assert.equal(lookupStats.calls, lookupCallsBefore, "مسیر سرور نباید صدا زده شود");
});

test("استعلام: دادهٔ جزئی سرور فقط تا مهلت ۳ ثانیه پذیرفته می‌شود", async () => {
  await store.saveStoredSettings({ preferDirect: false });
  resetNetwork();
  const lookupCallsBefore = lookupStats.calls;
  powerBillPlanner = async (id) => {
    await wait(3600);
    return jsonResponse({ status: 200, data: powerBill({ bill_identifier: id, total_bill_debt: 111000 }) });
  };
  const t0 = Date.now();
  const result = await store.quickLookup("9000001000003", "bill");
  const elapsed = Date.now() - t0;
  assert.equal(result.degraded, true, "پاسخ جزئی سرور باید برگردد");
  assert.ok(elapsed >= 2800 && elapsed < 4500, `زمان انتظار باید حدود ۳ ثانیه باشد (${elapsed}ms)`);
  assert.equal(lookupStats.calls, lookupCallsBefore + 1);
  await wait(60);
  assert.equal((await store.getStoredSettings()).preferDirect, false, "در این مسیر مستقیم یاد گرفته نمی‌شود");
  powerBillPlanner = () => jsonResponse({ status: 500, message: "پاسخی تعریف نشده" }, 500);
  resetNetwork();
});

/* ---------------- کنتورهای پایهٔ کاربر ---------------- */

const SEED_FLAG = "seed-meters-applied";
const SEED_IDS = ["6666854206222", "6666815106229", "66668154062222", "6666816506220"];

test("کنتورهای پایهٔ کاربر — ثبت یک‌بار در نخستین باز شدن با نام‌های داده‌شده", async () => {
  await localDb.kvDelete(SEED_FLAG);
  const first = await store.fetchMeterList();
  const seeded = first.meters.filter((m) => SEED_IDS.includes(m.identifier));
  assert.equal(seeded.length, 4, "۵ شناسهٔ کاربر با شناسهٔ تکراری باید ۴ کنتور بسازد");
  const bagh = seeded.find((m) => m.identifier === "66668154062222");
  assert.ok(bagh, "شناسهٔ ۱۴ رقمی «باغ 1» باید دقیقاً ثبت شود");
  assert.equal(bagh?.label, "باغ 1");
  const combined = seeded.find((m) => m.identifier === "6666816506220");
  assert.equal(combined?.label, "کمپ دیلم تعمیرگاه / دیلم", "شناسهٔ تکراری کاربر فقط یک ردیف با نام ترکیبی");
  const again = await store.fetchMeterList();
  assert.equal(
    again.meters.filter((m) => SEED_IDS.includes(m.identifier)).length,
    4,
    "باز شدن دوبارهٔ داشبورد نباید ردیف تکراری بسازد",
  );
  /* پاک‌سازی برای تست‌های بعدی؛ پرچم می‌ماند تا در استعلام گروهی بذر دوباره کاشته نشود */
  await localDb.deleteMeterRows(seeded.map((m) => m.id));
});

/* ---------------- استعلام گروهی ۳۰۰ کنتور ---------------- */

const SCALE_COUNT = 300;
const TRANSIENT_FAIL_POSITIONS = new Set([30, 70, 110, 150, 190, 230, 270, 295]); // خطای گذرا — در تلاش مجدد موفق می‌شود
const PERMANENT_FAIL_INDEX = 123; // خطای قطعی — نباید تلاش مجدد شود
const scaleIds: string[] = [];
const scaleCalls = new Map<string, number>();

for (let i = 0; i < SCALE_COUNT; i += 1) scaleIds.push(`2100000${String(i + 1).padStart(6, "0")}`);

test("استعلام گروهی: ۳۰۰ کنتور — کامل، بدون تکرار، هم‌زمانی ≤۱۶ و تلاش مجدد خودکار", async () => {
  await store.saveStoredSettings({ preferDirect: true });
  await store.saveBillsCache([]);

  scaleCalls.clear();
  resetNetwork();
  const progressEvents: { done: number; total: number; phase: string }[] = [];

  powerBillPlanner = async (id) => {
    scaleCalls.set(id, (scaleCalls.get(id) ?? 0) + 1);
    const index = scaleIds.indexOf(id);
    if (index < 0) return jsonResponse({ status: 500, message: "شناسه ناشناس" }, 500);
    if (index === PERMANENT_FAIL_INDEX) {
      return jsonResponse({ status: 400, message: "شناسه قبض نامعتبر است" }, 400);
    }
    if (TRANSIENT_FAIL_POSITIONS.has(index) && scaleCalls.get(id) === 1) {
      return jsonResponse({ status: 500, message: "خطای موقت سرور" }, 500);
    }
    await wait(15 + Math.random() * 35);
    return jsonResponse({
      status: 200,
      data: powerBill({
        bill_identifier: id,
        serial_number: `SER${id}`,
        total_bill_debt: (index + 1) * 10000,
        total_use: 100 + (index % 50),
        ispaid: index % 3 === 0,
        gross_amount: (index + 1) * 20000,
        last_read_date: `1404/${String((index % 12) + 1).padStart(2, "0")}/15`,
      }),
    });
  };

  for (const id of scaleIds) {
    await store.upsertMeterRow({ identifier: id, identifierType: "bill", label: `کنتور ${id}` });
  }

  const t0 = Date.now();
  const results = await store.refreshMetersByIds([], {
    onProgress: (done, total, phase) => progressEvents.push({ done, total, phase: phase ?? "lookup" }),
  });
  const elapsed = Date.now() - t0;

  /* کامل و بدون تکرار */
  assert.equal(results.length, SCALE_COUNT, "تعداد نتایج باید ۳۰۰ باشد");
  assert.equal(new Set(results.map((r) => r.id)).size, SCALE_COUNT, "شناسهٔ کنتورها نباید تکراری باشد");
  assert.equal(unexpectedCalls.length, 0, "هیچ درخواست ناشناخته‌ای نباید رخ دهد");

  /* صحت موفق/ناموفق */
  const okResults = results.filter((r) => r.ok);
  const failedResults = results.filter((r) => !r.ok);
  assert.equal(okResults.length, SCALE_COUNT - 1, "همهٔ کنتورها جز خطای قطعی باید موفق شوند");
  assert.equal(failedResults.length, 1, "فقط کنتور با خطای قطعی ناموفق می‌ماند");
  assert.ok(failedResults[0].error?.includes("شناسه قبض"), "پیام خطای قطعی باید حفظ شود");
  assert.ok(TRANSIENT_FAIL_POSITIONS.size === 8);
  const retriedOk = okResults.filter((r) => r.retried);
  assert.equal(retriedOk.length, TRANSIENT_FAIL_POSITIONS.size, "۸ مورد گذرا باید در تلاش مجدد موفق شوند");

  /* خطای گذرا = دقیقاً دو بار صدا، خطای قطعی = دقیقاً یک بار */
  for (const index of TRANSIENT_FAIL_POSITIONS) {
    assert.equal(scaleCalls.get(scaleIds[index]), 2, `کنتور ${index} باید دقیقاً دو بار صدا زده شود`);
  }
  assert.equal(scaleCalls.get(scaleIds[PERMANENT_FAIL_INDEX]), 1, "خطای قطعی نباید تلاش مجدد شود");

  /* مسیر سرور نباید صدا زده شود (preferDirect) */
  assert.equal(lookupStats.calls, 0, "با preferDirect مسیر سرور نباید صدا زده شود");

  /* کنترل هم‌زمانی */
  assert.ok(maxInFlight <= 16, `هم‌زمانی نباید از ۱۶ بیشتر شود (${maxInFlight})`);
  assert.ok(maxInFlight >= 8, `هم‌زمانی واقعی باید بالا باشد (${maxInFlight})`);

  /* پیشرفت: افزایشی و کامل */
  const finalEvent = progressEvents[progressEvents.length - 1];
  assert.equal(finalEvent.total, SCALE_COUNT);
  assert.equal(finalEvent.done, SCALE_COUNT + TRANSIENT_FAIL_POSITIONS.size, "پیشرفت نهایی = دورهٔ اصلی + تلاش مجدد");
  for (let i = 1; i < progressEvents.length; i += 1) {
    assert.ok(progressEvents[i].done > progressEvents[i - 1].done, "پیشرفت باید افزایشی باشد");
  }

  /* وضعیت پایگاه‌داده */
  const rows = await store.fetchMeterList();
  assert.equal(rows.meters.length, SCALE_COUNT);
  const errorRows = rows.meters.filter((m) => m.status === "error");
  assert.equal(errorRows.length, 1);
  assert.ok(errorRows[0].lastError?.includes("شناسه قبض"));
  const withReading = rows.meters.filter((m) => m.reading);
  assert.equal(withReading.length, SCALE_COUNT - 1, "همهٔ موفق‌ها باید رکورد استعلام داشته باشند");
  const sample = rows.meters.find((m) => m.identifier === scaleIds[10]);
  assert.ok(sample?.reading);
  assert.equal(sample.reading.debtAmount, (10 + 1) * 1000);
  assert.equal(sample.reading.consumptionKwh, 100 + (10 % 50));
  assert.equal(sample.reading.meterNumber, `SER${scaleIds[10]}`);
  assert.equal(sample.reading.billId, scaleIds[10]);

  console.log(`    → ۳۰۰ استعلام در ${elapsed}ms (هم‌زمانی بیشینه: ${maxInFlight})`);
});

/* ---------------- ریز مصرف (خلاصه مصرف) ---------------- */

const HIST_PREFIX = "3100001";
const HIST_CURRENT = `${HIST_PREFIX}000000`; // شناسهٔ کنتور اصلی
const HIST_METER_SERIAL = "HISTSER";

test("ریز مصرف: یافتن قبض‌های همان اشتراک، سقف ۱۲۰، ادغام و ذخیرهٔ تاریخچه", async () => {
  const { meter } = await store.upsertMeterRow({
    identifier: HIST_CURRENT,
    identifierType: "bill",
    label: "کنتور ریز مصرف",
  });

  const cache = [
    {
      billIdentifier: HIST_CURRENT, serialNumber: HIST_METER_SERIAL, title: "کنتور اصلی",
      debtRial: 0, isPaid: false, companyTitle: "توزیع", city: "تهران",
      customerName: "کاربر نمونه", marketType: null, lastSeenAt: new Date().toISOString(),
    },
    ...Array.from({ length: 20 }, (_, i) => ({
      billIdentifier: `${HIST_PREFIX}${String(i + 1).padStart(6, "0")}`,
      serialNumber: null, title: `دورهٔ ${i + 1}`, debtRial: 0,
      isPaid: i < 12, companyTitle: "توزیع", city: "تهران",
      customerName: null, marketType: null, lastSeenAt: new Date().toISOString(),
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      billIdentifier: `4200002${String(i + 1).padStart(6, "0")}`,
      serialNumber: null, title: "اشتراک دیگر", debtRial: 0, isPaid: true,
      companyTitle: "توزیع", city: "تهران",
      customerName: null, marketType: null, lastSeenAt: new Date().toISOString(),
    })),
    {
      billIdentifier: `${HIST_PREFIX}999999`, serialNumber: "OTHERSER", title: "اشتراک دیگر",
      debtRial: 0, isPaid: true, companyTitle: "توزیع", city: "تهران",
      customerName: null, marketType: null, lastSeenAt: new Date().toISOString(),
    },
  ];
  await store.saveBillsCache(cache);

  /* استعلام اولیهٔ کنتور اصلی */
  powerBillPlanner = async (id) => {
    if (id === HIST_CURRENT) {
      return jsonResponse({
        status: 200,
        data: powerBill({
          bill_identifier: id, serial_number: HIST_METER_SERIAL,
          total_bill_debt: 250000, total_use: 250, last_read_date: "1404/07/10",
        }),
      });
    }
    return jsonResponse({ status: 500, message: "شناسه ناشناس" }, 500);
  };
  await store.refreshMetersByIds([meter.id]);
  const dto = await store.getMeterById(meter.id);
  assert.equal(dto?.reading?.billId, HIST_CURRENT);
  assert.equal(dto?.reading?.meterNumber, HIST_METER_SERIAL);

  /* برنامهٔ پاسخ قبض‌های دوره‌های قبل */
  resetNetwork();
  const progress: { done: number; total: number }[] = [];
  powerBillPlanner = async (id) => {
    if (!id.startsWith(HIST_PREFIX) || id === HIST_CURRENT || id === `${HIST_PREFIX}999999`) {
      return jsonResponse({ status: 500, message: "شناسه ناشناس" }, 500);
    }
    const index = Number(id.slice(HIST_PREFIX.length));
    if (index === 7) {
      /* مصرف صفر — نباید پذیرفته شود */
      return jsonResponse({
        status: 200,
        data: powerBill({ bill_identifier: id, total_use: 0, serial_number: HIST_METER_SERIAL }),
      });
    }
    if (index === 13) {
      /* شماره بدنهٔ متفاوت — یاد گرفته می‌شود و رد می‌شود */
      return jsonResponse({
        status: 200,
        data: powerBill({ bill_identifier: id, total_use: 500, serial_number: "WRONGSER" }),
      });
    }
    const year = index <= 12 ? 1404 : 1403;
    const month = ((index - 1) % 12) + 1;
    return jsonResponse({
      status: 200,
      data: powerBill({
        bill_identifier: id, serial_number: HIST_METER_SERIAL,
        total_use: 100 + index, gross_amount: (100 + index) * 50000,
        ispaid: true, total_bill_debt: 0,
        last_read_date: `${year}/${String(month).padStart(2, "0")}/10`,
      }),
    });
  };

  const result = await store.fetchConsumptionHistory(meter.id, {
    onProgress: (done, total) => progress.push({ done, total }),
  });

  assert.equal(result.fetchedBills, 21, "سقف ۱۲۰ قبض — همهٔ ۲۰ دورهٔ قبل + خود شناسه خوانده می‌شود");
  assert.equal(result.acceptedBills, 19, "دو قبض بی‌داده رد شوند (مصرف صفر و شمارهٔ بدنهٔ دیگر)");
  assert.equal(result.points.length, 19, "۱۸ نقطهٔ دورکار + ۱ نقطهٔ دورهٔ جاری — دوره‌های بی‌داده نمایش داده نمی‌شوند");

  /* مرتب‌سازی صعودی بر اساس دورهٔ شمسی و بدون تکرار */
  const keys = result.points.map((p) => format.jalaliPeriodSortKey(p.period));
  for (let i = 1; i < keys.length; i += 1) assert.ok(keys[i] > keys[i - 1], "نقاط باید صعودی مرتب باشند");
  assert.equal(new Set(keys).size, keys.length, "دوره‌ها نباید تکراری باشند");
  const localPoint = result.points.find((p) => p.period === "مهر ۱۴۰۴" && p.consumptionKwh === 250);
  assert.ok(localPoint, "دورهٔ جاری (نتیجهٔ استعلام اولیه) باید در ریز مصرف باشد");

  assert.equal(progress[progress.length - 1]?.done, 20);
  assert.equal(progress[progress.length - 1]?.total, 20);

  /* ذخیرهٔ آفلاین در آخرین استعلام */
  const historyDto = await store.getMeterById(meter.id);
  assert.equal(historyDto?.reading?.history.length, 19);

  /* یادگیری شماره بدنه در کش قبض */
  const savedCache = await store.getBillsCache();
  const learned = savedCache.find((b) => b.billIdentifier === `${HIST_PREFIX}000013`);
  assert.equal(learned?.serialNumber, "WRONGSER");
  const zeroBill = savedCache.find((b) => b.billIdentifier === `${HIST_PREFIX}000007`);
  assert.equal(zeroBill?.serialNumber, HIST_METER_SERIAL);
  const otherSubscription = savedCache.find((b) => b.billIdentifier.startsWith("4200002"));
  assert.equal(otherSubscription?.serialNumber, null, "قبض اشتراک دیگر نباید صدا زده شود");
  assert.equal(powerBillStats.calls, 21, "۲۰ دورهٔ قبل + خود شناسه صدا زده شده (شمارنده پس از استعلام اولیه صفر شده)");
});

test("ریز مصرف: بدون شناسهٔ قبض، خطای راهنما می‌دهد", async () => {
  const { meter } = await store.upsertMeterRow({ identifier: "8888888", identifierType: "bill", label: "بدون استعلام" });
  await assert.rejects(
    () => store.fetchConsumptionHistory(meter.id),
    /شناسه قبض/,
  );
});

/* ---------------- خلاصهٔ داشبورد و سقف رکوردها ---------------- */

test("خلاصهٔ داشبورد: شمارش‌ها و جمع بدهی با همهٔ کنتورها سازگار است", async () => {
  const { meters, summary } = await store.fetchMeterList();
  assert.equal(summary.totalMeters, meters.length);
  assert.equal(summary.errorCount, meters.filter((m) => m.status === "error").length);
  const manualDebt = meters.reduce((sum, m) => sum + (m.reading?.debtAmount ?? 0), 0);
  assert.equal(summary.totalDebt, manualDebt);
  const manualConsumption = meters.reduce((sum, m) => sum + (m.reading?.consumptionKwh ?? 0), 0);
  assert.equal(summary.totalConsumption, manualConsumption);
  assert.ok(summary.fetchedCount >= SCALE_COUNT);
});

test("پایگاه‌داده محلی: سقف ۴۰ رکورد استعلام برای هر کنتور رعایت می‌شود", async () => {
  const { meter } = await store.upsertMeterRow({ identifier: "7777777000001", identifierType: "bill", label: "سقف رکورد" });
  powerBillPlanner = (id) =>
    jsonResponse({
      status: 200,
      data: powerBill({ bill_identifier: id, serial_number: "SERCAP", total_use: 10 + (scaleCalls.size % 5) }),
    });
  for (let i = 0; i < 45; i += 1) {
    await store.refreshMetersByIds([meter.id]);
  }
  const history = await store.getMeterHistory(meter.id, 100);
  assert.ok(history.length > 0 && history.length <= 40, `تعداد رکوردها باید ≤۴۰ باشد (${history.length})`);
});

/* ------------------------------------------------------------------ */
/* اجرا                                                               */
/* ------------------------------------------------------------------ */

console.log("\nبرقینو — تست جامع نرم‌افزار\n");
await runAll();
process.exit(process.exitCode ?? 0);
