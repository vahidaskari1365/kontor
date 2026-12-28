/**
 * استاب «server-only» برای محیط تست (tsx/Node).
 *
 * پکیج server-only در باندلر Next با شرط react-server حل می‌شود و در Node
 * ساده موجود نیست؛ با نگاشت paths در tsconfig.json این فایل جایگزین می‌شود
 * تا تست‌ها بتوانند ماژول‌های سمت سرور (مثل pishkhan.ts) را هم import کنند.
 * رفتار اپ در Next تغییری نمی‌کند.
 */
export {};
