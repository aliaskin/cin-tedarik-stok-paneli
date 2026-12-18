import { put } from '@vercel/blob';
import { json, guard } from './_lib.js';

// Tarayıcı fotoğrafı yüklemeden önce küçültür (en fazla 1600 px JPEG). Vercel istek gövdesi 4,5 MB ile sınırlı.
const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAGIC = {
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/webp': b => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP'
};

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return json(res, 405, { error: 'Method not allowed' }); }
  if (!guard(req, res, { write: true })) return;
  try {
    const { name, type, data } = req.body || {};
    if (!TYPES[type]) return json(res, 400, { error: 'JPEG, PNG veya WebP gerekli' });
    if (!data || typeof data !== 'string' || data.length > Math.ceil(MAX_BYTES * 4 / 3) + 4) return json(res, 400, { error: 'Dosya boş veya 3 MB sınırını aşıyor' });
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES) return json(res, 400, { error: '3 MB sınırı' });
    if (!MAGIC[type](bytes)) return json(res, 400, { error: 'Dosya içeriği bildirilen görsel türüyle uyuşmuyor' });
    const key = 'images/' + Date.now() + '-' + Math.random().toString(36).slice(2, 10) + '.' + TYPES[type];
    const blob = await put(key, bytes, { access: 'private', contentType: type });
    return json(res, 200, { pathname: blob.pathname, name: String(name || 'image').slice(0, 100) });
  } catch (e) {
    console.error(e);
    return json(res, 500, { error: 'Fotoğraf yüklenemedi' });
  }
}
