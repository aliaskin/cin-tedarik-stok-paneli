import { get, put, head } from '@vercel/blob';
import { json, guard } from './_lib.js';

const PATH = 'private/app-data.json';
const MAX_BYTES = 3_500_000; // Vercel istek sınırı 4,5 MB; güvenli pay bırakılır.
const LIMITS = { products: 3000, suppliers: 3000, sales: 100000 };

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'Geçersiz veri';
  for (const k of Object.keys(LIMITS)) {
    if (!Array.isArray(data[k])) return 'Geçersiz veri: ' + k + ' listesi yok';
    if (data[k].length > LIMITS[k]) return k + ' kayıt sınırı aşıldı';
    if (data[k].some(x => !x || typeof x !== 'object' || Array.isArray(x))) return 'Geçersiz kayıt: ' + k;
  }
  if (data.settings != null && (typeof data.settings !== 'object' || Array.isArray(data.settings))) return 'Geçersiz ayarlar';
  const allowed = new Set(['products', 'suppliers', 'sales', 'settings', 'version']);
  for (const k of Object.keys(data)) if (!allowed.has(k)) return 'Bilinmeyen alan: ' + k.slice(0, 40);
  return null;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (!guard(req, res)) return;
    try {
      const b = await get(PATH, { access: 'private', useCache: false });
      if (!b) return json(res, 200, { data: null, etag: null });
      const data = await new Response(b.stream).json();
      return json(res, 200, { data, etag: b.blob.etag });
    } catch (e) {
      if (String(e?.message || '').toLowerCase().includes('not found')) return json(res, 200, { data: null, etag: null });
      console.error(e);
      return json(res, 500, { error: 'Veri okunamadı' });
    }
  }
  if (req.method === 'POST') {
    if (!guard(req, res, { write: true })) return;
    try {
      const data = req.body;
      const err = validate(data);
      if (err) return json(res, 400, { error: err });
      const body = JSON.stringify(data);
      if (Buffer.byteLength(body) > MAX_BYTES) return json(res, 413, { error: 'Veri çok büyük' });
      const expected = req.headers['if-match'];
      let current = null;
      try { current = await head(PATH, { access: 'private' }); } catch {}
      if (current && expected && expected !== current.etag) return json(res, 409, { error: 'Sürüm çakışması' });
      if (current && !expected) return json(res, 409, { error: 'Yenileme gerekli' });
      const saved = await put(PATH, body, {
        access: 'private', allowOverwrite: !!current, ifMatch: current?.etag,
        contentType: 'application/json', cacheControlMaxAge: 60
      });
      return json(res, 200, { ok: true, etag: saved.etag });
    } catch (e) {
      console.error(e);
      if (/precondition|etag|412/i.test(String(e?.message || ''))) return json(res, 409, { error: 'Sürüm çakışması' });
      return json(res, 500, { error: 'Buluta kaydedilemedi' });
    }
  }
  res.setHeader('Allow', 'GET, POST');
  return json(res, 405, { error: 'Method not allowed' });
}
