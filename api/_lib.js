// Ortak API yardımcıları. "_" ile başlayan dosyalar Vercel'de ayrı fonksiyon olarak yayınlanmaz.
import { timingSafeEqual } from 'node:crypto';

export const json = (res, status, data) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(data));
};

/**
 * İkinci koruma katmanı. Vercel Authentication zaten açık; ek olarak:
 * - PANEL_TOKEN ortam değişkeni tanımlıysa her istek "X-Panel-Token" başlığında bu anahtarı taşımalı.
 * - Yazma isteklerinde Origin başka bir siteyse istek reddedilir (CSRF).
 */
export function guard(req, res, { write = false } = {}) {
  if (write) {
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (origin) {
      let ok = false;
      try { ok = new URL(origin).host === host; } catch {}
      if (!ok) { json(res, 403, { error: 'Bu kaynaktan yazma izni yok' }); return false; }
    }
    const ct = String(req.headers['content-type'] || '');
    if (!ct.startsWith('application/json')) { json(res, 415, { error: 'JSON bekleniyor' }); return false; }
  }
  const expected = process.env.PANEL_TOKEN;
  if (expected) {
    const got = String(req.headers['x-panel-token'] || '');
    const a = Buffer.from(got), b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) { json(res, 401, { error: 'Panel anahtarı gerekli', auth: true }); return false; }
  }
  return true;
}
