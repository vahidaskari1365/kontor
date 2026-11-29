export class ProviderError extends Error {
  /** سرویس برق من درخواست را به دلیل IP خارج از ایران مسدود کرد (فیلتر جغرافیایی) */
  readonly geoBlocked: boolean;
  /** مرورگر اجازه اتصال/خواندن پاسخ مستقیم را نداد (CORS یا قطع شبکه) */
  readonly corsBlocked: boolean;

  constructor(
    message: string,
    options: { geoBlocked?: boolean; corsBlocked?: boolean } = {},
  ) {
    super(message);
    this.name = "ProviderError";
    this.geoBlocked = Boolean(options.geoBlocked);
    this.corsBlocked = Boolean(options.corsBlocked);
  }
}
