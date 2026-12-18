import { get } from '@vercel/blob';
import { json, guard } from './_lib.js';

// Özel (private) blob'daki ürün fotoğrafını panelde gösterir. Yalnızca upload.js'in ürettiği yollar kabul edilir.
const SAFE = /^images\/\d{10,16}-[a-z0-9]{4,12}\.(jpg|png|webp)$/;
const CT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return json(res, 405, { error: 'Method not allowed' }); }
  const url = new URL(req.url, 'http://x');
  const p = url.searchParams.get('p') || '';
  if (!SAFE.test(p)) return json(res, 400, { error: 'Geçersiz yol' });
  // <img> etiketi başlık gönderemediği için anahtar sorgu parametresiyle de kabul edilir.
  if (!req.headers['x-panel-token'] && url.searchParams.get('t')) req.headers['x-panel-token'] = url.searchParams.get('t');
  if (!guard(req, res)) return;
  try {
    const b = await get(p, { access: 'private' });
    if (!b) return json(res, 404, { error: 'Bulunamadı' });
    const buf = Buffer.from(await new Response(b.stream).arrayBuffer());
    res.statusCode = 200;
    res.setHeader('Content-Type', CT[p.split('.').pop()]);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.end(buf);
  } catch (e) {
    if (String(e?.message || '').toLowerCase().includes('not found')) return json(res, 404, { error: 'Bulunamadı' });
    console.error(e);
    return json(res, 500, { error: 'Fotoğraf okunamadı' });
  }
}
