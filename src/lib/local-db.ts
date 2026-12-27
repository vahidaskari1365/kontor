"use client";

/**
 * پایگاه‌داده محلی مرورگر (IndexedDB) — جایگزین کامل PostgreSQL.
 *
 * همهٔ داده‌های نرم‌افزار (کنتورها، استعلام‌ها، تنظیمات و جلسهٔ حساب برق من)
 * در همین مرورگر کاربر ذخیره می‌شود؛ بدون هیچ سرور دیتابیس، بدون متغیر
 * DATABASE_URL و بدون هیچ تنظیمی. به همین دلیل نرم‌افزار روی ورسل (یا هر
 * میزبانی دیگر) بدون هیچ وابستگی بیرونی بالا می‌آید.
 *
 * نکته: داده‌ها به مرورگر/دستگاه همین کاربر وابسته‌اند (مثل حافظهٔ اپ موبایل).
 */

const DB_NAME = "barghino";
const DB_VERSION = 1;

export const METER_STORE = "meters";
export const READING_STORE = "readings";
export const KV_STORE = "kv";

/** حداکثر تعداد رکورد استعلام نگه‌داری‌شده برای هر کنتور */
const MAX_READINGS_PER_METER = 40;

export type MeterRow = {
  id: number;
  identifier: string;
  identifierType: "meter" | "bill";
  label: string | null;
  groupName: string | null;
  status: "pending" | "ok" | "error";
  lastError: string | null;
  lastFetchedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReadingRow = {
  id: number;
  meterId: number;
  meterNumber: string | null;
  billId: string | null;
  paymentId: string | null;
  companyName: string | null;
  customerName: string | null;
  customerCode: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  tariffType: string | null;
  phase: string | null;
  debtAmount: number;
  paidAmount: number;
  consumptionKwh: number;
  previousConsumptionKwh: number;
  readingCurrent: number;
  readingPrevious: number;
  /** دیماند ثبت‌شده (kW) — اگر سرویس نداده باشد null */
  demandKw?: number | null;
  periodLabel: string | null;
  billStatus: string;
  issueDate: string | null;
  dueDate: string | null;
  lastReadingAt: string | null;
  lastPaymentAt: string | null;
  history: {
    period: string;
    consumptionKwh: number;
    amount: number;
    billId?: string;
    days?: number;
    demandKw?: number;
  }[];
  source: string;
  fetchedAt: string;
};

function assertBrowser(): IDBFactory {
  if (typeof window === "undefined" || !window.indexedDB) {
    throw new Error("ذخیره‌سازی محلی مرورگر در دسترس نیست.");
  }
  return window.indexedDB;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = assertBrowser().open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(METER_STORE)) {
          const meters = db.createObjectStore(METER_STORE, { keyPath: "id", autoIncrement: true });
          meters.createIndex("identifier", "identifier", { unique: true });
          meters.createIndex("createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains(READING_STORE)) {
          const readings = db.createObjectStore(READING_STORE, { keyPath: "id", autoIncrement: true });
          readings.createIndex("meterId", "meterId", { unique: false });
        }
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error ?? new Error("باز کردن پایگاه‌داده محلی ناموفق بود."));
      };
    });
  }
  return dbPromise;
}

function tx<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  run: (stores: { [name: string]: IDBObjectStore }) => IDBRequest<any> | IDBRequest<any>[] | void,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const names = Array.isArray(stores) ? stores : [stores];
        const transaction = db.transaction(names, mode);
        const objectStores: { [name: string]: IDBObjectStore } = {};
        for (const name of names) objectStores[name] = transaction.objectStore(name);
        const request = run(objectStores);
        transaction.oncomplete = () => {
          if (request === undefined) {
            resolve(undefined as T);
            return;
          }
          const result = Array.isArray(request)
            ? (request.map((item) => item.result) as unknown as T)
            : (request.result as T);
          resolve(result);
        };
        transaction.onerror = () =>
          reject(transaction.error ?? new Error("عملیات پایگاه‌داده محلی ناموفق بود."));
        transaction.onabort = () =>
          reject(transaction.error ?? new Error("عملیات پایگاه‌داده محلی لغو شد."));
      }),
  );
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("عملیات ناموفق بود."));
  });
}

/* ---------------- meters ---------------- */

export function getAllMeterRows(): Promise<MeterRow[]> {
  return tx<MeterRow[]>(METER_STORE, "readonly", ({ meters }) => meters.getAll() as IDBRequest<MeterRow[]>).then(
    (rows) => rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id)),
  );
}

export function getMeterRow(id: number): Promise<MeterRow | undefined> {
  return tx<MeterRow | undefined>(METER_STORE, "readonly", ({ meters }) => meters.get(id));
}

export function findMeterRowByIdentifier(identifier: string): Promise<MeterRow | undefined> {
  return openDb().then((db) => {
    const index = db.transaction(METER_STORE, "readonly").objectStore(METER_STORE).index("identifier");
    return wrap<MeterRow | undefined>(index.get(identifier) as IDBRequest<MeterRow | undefined>);
  });
}

export function putMeterRow(row: Omit<MeterRow, "id"> & { id?: number }): Promise<number> {
  return tx<IDBValidKey>(METER_STORE, "readwrite", ({ meters }) => meters.put(row as MeterRow)).then(
    (key) => Number(key),
  );
}

export function deleteMeterRows(ids: number[]): Promise<void> {
  return openDb().then(async () => {
    await tx<unknown[]>([METER_STORE, READING_STORE], "readwrite", ({ meters, readings }) => {
      const requests: IDBRequest<unknown>[] = [];
      for (const id of ids) {
        requests.push(meters.delete(id) as IDBRequest<unknown>);
        const cursorRequest = readings
          .index("meterId")
          .openCursor(IDBKeyRange.only(id)) as IDBRequest<unknown>;
        cursorRequest.onsuccess = () => {
          const cursor = (cursorRequest as IDBRequest<IDBCursorWithValue | null>).result;
          if (cursor) {
            cursor.delete();
            cursor.continue();
          }
        };
        requests.push(cursorRequest);
      }
      return requests;
    });
  });
}

/* ---------------- readings ---------------- */

export function getLatestReadingRow(meterId: number): Promise<ReadingRow | undefined> {
  return openDb().then((db) => {
    const index = db.transaction(READING_STORE, "readonly").objectStore(READING_STORE).index("meterId");
    return wrap<ReadingRow[]>(index.getAll(meterId) as IDBRequest<ReadingRow[]>).then((rows) => {
      if (!rows.length) return undefined;
      return rows.sort((a, b) => b.id - a.id)[0];
    });
  });
}

export function getReadingRowsForMeter(meterId: number, limit = 20): Promise<ReadingRow[]> {
  return openDb().then((db) => {
    const index = db.transaction(READING_STORE, "readonly").objectStore(READING_STORE).index("meterId");
    return wrap<ReadingRow[]>(index.getAll(meterId) as IDBRequest<ReadingRow[]>).then((rows) =>
      rows.sort((a, b) => b.id - a.id).slice(0, limit),
    );
  });
}

export function putReadingRow(row: Omit<ReadingRow, "id"> & { id?: number }): Promise<number> {
  return openDb().then(async (db) => {
    const meterId = row.meterId;
    const id = await tx<IDBValidKey>(READING_STORE, "readwrite", ({ readings }) =>
      readings.put(row as ReadingRow),
    ).then((key) => Number(key));
    // محدودکردن حجم: نگه‌داشتن آخرین رکوردها
    const index = db
      .transaction(READING_STORE, "readonly")
      .objectStore(READING_STORE)
      .index("meterId");
    const rows = await wrap<ReadingRow[]>(index.getAll(meterId) as IDBRequest<ReadingRow[]>);
    const stale = rows.sort((a, b) => b.id - a.id).slice(MAX_READINGS_PER_METER).map((item) => item.id);
    if (stale.length) {
      await tx<unknown[]>(READING_STORE, "readwrite", ({ readings }) =>
        stale.map((staleId) => readings.delete(staleId) as IDBRequest<unknown>),
      );
    }
    return id;
  });
}

/* ---------------- key/value (تنظیمات، حساب، قبوض) ---------------- */

export function kvGet<T>(key: string): Promise<T | null> {
  return tx<{ key: string; value: T } | undefined>(KV_STORE, "readonly", ({ kv }) => kv.get(key)).then(
    (row) => row?.value ?? null,
  );
}

export function kvSet<T>(key: string, value: T): Promise<void> {
  return tx<IDBValidKey>(KV_STORE, "readwrite", ({ kv }) => kv.put({ key, value })).then(() => undefined);
}

export function kvDelete(key: string): Promise<void> {
  return tx<undefined>(KV_STORE, "readwrite", ({ kv }) => kv.delete(key)).then(() => undefined);
}
