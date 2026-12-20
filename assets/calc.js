// Hesaplama çekirdeği: arayüzden bağımsız, saf fonksiyonlar (test/calc.test.js ile test edilir).
// Varsayım (kullanıcı, 18.12.2026): Çin'den depoya teslim 16 USD/kg; gümrük, ilave vergi ve KDV dahil.
// Kendi depo var: depo kirası / fulfillment gideri yok.

export const STAGES = {
  1: { name: 'Aşama 1 · Geniş tarama', short: 'Tarama', target: '30–50 ürün' },
  2: { name: 'Aşama 2 · Derin araştırma', short: 'Derin', target: '10–15 ürün' },
  3: { name: 'Aşama 3 · Final adayı', short: 'Final', target: '3–5 ürün' },
  4: { name: 'Aşama 4 · Ticari karar', short: 'Karar', target: 'karar' }
};

export const DECISIONS = ['SATIN AL', 'NUMUNE AL', 'BEKLET', 'ELE'];

export const CATEGORIES = [
  'Kadın giyim', 'Pijama ve ev giyimi', 'Kadın iç giyim', 'Ev tekstili',
  'Ev ve yaşam', 'Düzenleme ve depolama', 'Kişisel aksesuar', 'Güzellik aksesuarı',
  'Telefon aksesuarı', 'Diğer'
];

// Proje metnindeki 100 puanlık ağırlıklar. Her kriter 0–5 arası puanlanır.
export const CRITERIA = [
  { key: 'demand', label: 'Türkiye talep kanıtı', weight: 25 },
  { key: 'profit', label: 'Kârlılık potansiyeli', weight: 20, auto: true },
  { key: 'competition', label: 'Rekabet ve pazara giriş', weight: 10 },
  { key: 'supplier', label: 'Tedarikçi güvenilirliği', weight: 10 },
  { key: 'turnover', label: 'Stok dönüşü potansiyeli', weight: 10 },
  { key: 'logistics', label: 'Lojistik uygunluğu', weight: 10, auto: true },
  { key: 'b2b', label: 'B2B satış potansiyeli', weight: 5 },
  { key: 'risk', label: 'İade ve kalite riski (5 = düşük risk)', weight: 5 },
  { key: 'marketing', label: 'Reklam/içerikle pazarlanabilirlik', weight: 5 }
];

// Senaryo çarpanları. Kötümser: daha pahalı alış, düşük satış, pahalı reklam, fazla iade.
export const SCENARIOS = {
  kotumser: { label: 'Kötümser', china: 1.10, rate: 1.05, price: 0.90, cac: 1.30, returns: 1.5 },
  normal: { label: 'Normal', china: 1, rate: 1, price: 1, cac: 1, returns: 1 },
  iyimser: { label: 'İyimser', china: 0.92, rate: 1, price: 1.05, cac: 0.80, returns: 0.7 }
};

export const n = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (v == null || v === '') return 0;
  const x = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Depoya gelmiş birim maliyet (TL): (Çin alış USD + kg × navlun USD/kg) × kur */
export function landed(p, s, sc = SCENARIOS.normal) {
  const kg = n(p.weight) / 1000;
  return (n(p.china) * sc.china + kg * n(s.freight)) * n(s.rate) * sc.rate;
}

export function freightShare(p, s) {
  const l = landed(p, s);
  return l > 0 ? (n(p.weight) / 1000 * n(s.freight) * n(s.rate)) / l : 0;
}

/**
 * Kanal bazında birim katkı. Yüzdeler satış fiyatı üzerinden, sabitler TL/adet.
 * site: kendi site (ödeme komisyonu + reklam + kargo + paket + iade payı)
 * toptan: toptan fiyat − gelmiş maliyet − paket
 */
export function channels(p, s, sc = SCENARIOS.normal) {
  const cost = landed(p, s, sc);
  const ret = n(p.returnRate) * sc.returns / 100;
  const out = [];
  const add = (key, label, price, pct, fixed) => {
    if (!(price > 0)) return;
    const contrib = price - cost - fixed - price * pct;
    const breakEven = pct < 1 ? (cost + fixed) / (1 - pct) : Infinity;
    out.push({ key, label, price, cost, fixed, pct, contrib, margin: contrib / price, breakEven });
  };
  add('site', 'Kendi site / sosyal', n(p.price) * sc.price,
    n(p.paymentFee) / 100 + ret, n(p.cac) * sc.cac + n(p.ship) + n(p.pack));
  add('toptan', 'B2B toptan', n(p.wholesalePrice) * sc.price, 0, n(p.pack));
  return out;
}

export function best(list) {
  return list.reduce((b, c) => (!b || c.contrib > b.contrib ? c : b), null);
}

export function scenarioTable(p, s) {
  return Object.entries(SCENARIOS).map(([key, sc]) => ({ key, label: sc.label, channels: channels(p, s, sc) }));
}

/** Kârlılık puanı (0–5): normal senaryoda en iyi kanal marjı; kötümserde zarar varsa en fazla 2. */
export function autoProfit(p, s) {
  const b = best(channels(p, s));
  if (!b || b.contrib <= 0) return 0;
  const m = b.margin;
  let r = m < 0.10 ? 1 : m < 0.20 ? 2 : m < 0.30 ? 3 : m < 0.40 ? 4 : 5;
  const worst = best(channels(p, s, SCENARIOS.kotumser));
  if (!worst || worst.contrib <= 0) r = Math.min(r, 2);
  return r;
}

/** Lojistik puanı (0–5): kilo maliyetinin satış fiyatına oranı. */
export function autoLogistics(p, s) {
  const price = n(p.price) || n(p.wholesalePrice);
  if (!(price > 0) || !(n(p.weight) > 0)) return 0;
  const share = n(p.weight) / 1000 * n(s.freight) * n(s.rate) / price;
  return share <= 0.05 ? 5 : share <= 0.10 ? 4 : share <= 0.15 ? 3 : share <= 0.25 ? 2 : share <= 0.40 ? 1 : 0;
}

export function ratings(p, s) {
  const r = { ...(p.ratings || {}) };
  for (const c of CRITERIA) r[c.key] = clamp(Math.round(n(r[c.key])), 0, 5);
  r.profit = autoProfit(p, s);
  r.logistics = autoLogistics(p, s);
  return r;
}

export function score(p, s) {
  const r = ratings(p, s);
  const parts = CRITERIA.map(c => ({ ...c, rating: r[c.key], points: c.weight * r[c.key] / 5 }));
  return { total: Math.round(parts.reduce((a, x) => a + x.points, 0)), parts };
}

/**
 * Önerilen karar. Puan tek başına karar değildir: talep kanıtı zayıfsa SATIN AL çıkmaz,
 * numune ve tedarikçi doğrulaması olmadan büyük sipariş önerilmez.
 */
export function suggest(p, s) {
  const reasons = [];
  const missing = [];
  if (!(n(p.china) > 0)) missing.push('Çin alış fiyatı');
  if (!(n(p.weight) > 0)) missing.push('ağırlık');
  if (!(n(p.price) > 0 || n(p.wholesalePrice) > 0)) missing.push('satış fiyatı');
  if (!(n(s.rate) > 0)) missing.push('kur');
  if (missing.length) return { decision: 'BEKLET', reasons: ['Eksik veri: ' + missing.join(', ')] };

  const sc = score(p, s);
  const r = ratings(p, s);
  const normal = best(channels(p, s));
  const worst = best(channels(p, s, SCENARIOS.kotumser));

  if (!normal || normal.contrib <= 0) return { decision: 'ELE', reasons: ['Normal senaryoda hiçbir kanalda kâr kalmıyor'] };
  const unrated = CRITERIA.filter(c => !c.auto && !(p.ratings && p.ratings[c.key] != null && p.ratings[c.key] !== ''));
  if (unrated.length === CRITERIA.filter(c => !c.auto).length) return { decision: 'BEKLET', reasons: ['Kâr var ama kriter puanları (talep, rekabet, tedarikçi…) henüz girilmedi'] };
  if (unrated.length) return { decision: 'BEKLET', reasons: ['Puanlanmamış kriter: ' + unrated.map(c => c.label.replace(/ \(.*\)$/, '')).join(', '), 'Şu anki puan ' + sc.total + '/100 (puanlanmayanlar 0 sayılıyor)'] };
  if (sc.total < 40) return { decision: 'ELE', reasons: ['Puan ' + sc.total + '/100 (40 altı)'] };
  if (r.demand <= 1) return { decision: 'BEKLET', reasons: ['Türkiye talep kanıtı zayıf; önce talep doğrulanmalı'] };

  const sampleOk = p.sampleStatus === 'uygun';
  const buyChecks = [
    [sc.total >= 70, 'puan 70 ve üstü'],
    [!!worst && worst.contrib > 0, 'kötümser senaryoda kâr'],
    [r.demand >= 3, 'güçlü talep kanıtı (3/5+)'],
    [!!p.supplierVerified, 'doğrulanmış tedarikçi'],
    [sampleOk, 'numune onayı']
  ];
  if (buyChecks.every(x => x[0])) return { decision: 'SATIN AL', reasons: ['Tüm koşullar sağlandı; kontrollü ilk sipariş değerlendirilebilir'] };

  if (sc.total >= 55 && !sampleOk && p.sampleStatus !== 'uygun-degil') {
    reasons.push('Puan ' + sc.total + '/100 ve kâr var; kalite/kalıp numuneyle doğrulanmalı');
    if (!worst || worst.contrib <= 0) reasons.push('Kötümser senaryoda zarar: fiyatı ve alışı pazarlık et');
    return { decision: 'NUMUNE AL', reasons };
  }
  if (p.sampleStatus === 'uygun-degil') return { decision: 'ELE', reasons: ['Numune uygun bulunmadı'] };
  const lacking = buyChecks.filter(x => !x[0]).map(x => x[1]);
  return { decision: 'BEKLET', reasons: ['Eksik: ' + lacking.join(', ')] };
}

/** 30 günlük satışa göre stok devir süresi (gün). */
export function stockDays(stock, sold30) {
  const v = n(sold30) / 30;
  return v > 0 ? Math.ceil(n(stock) / v) : null;
}

// ---------- Eski kayıtları yeni modele taşıma ----------
const EVIDENCE_TO_DEMAND = { 0: 0, 1: 2, 2: 3, 3: 5 };
export function migrateProduct(p) {
  const q = { ...p };
  if (q.pcat && !q.cat) q.cat = q.pcat;
  delete q.pcat;
  q.ratings = { ...(q.ratings || {}) };
  if (q.evidence != null && q.ratings.demand == null) q.ratings.demand = EVIDENCE_TO_DEMAND[n(q.evidence)] ?? 0;
  if (n(q.importExtra) > 0) {
    q.notes = (q.notes ? q.notes + '\n' : '') + 'Eski "ek ithalat maliyeti": ' + n(q.importExtra) + ' ₺ (artık 16 USD/kg içinde sayılıyor).';
  }
  delete q.importExtra;
  // Pazaryeri (Trendyol) satış kanalı kaldırıldı: eski pazaryeri fiyatı örnek fiyat olarak kalır.
  if (n(q.mpPrice) > 0) {
    if (!n(q.trPriceLow)) q.trPriceLow = n(q.mpPrice);
    if (!n(q.trPriceHigh)) q.trPriceHigh = n(q.mpPrice);
    if (!n(q.price)) q.price = n(q.mpPrice);
  }
  delete q.mpPrice; delete q.mpCommission; delete q.mpShip;
  delete q.evidence;
  q.stage = clamp(Math.round(n(q.stage) || 1), 1, 4);
  if (!DECISIONS.includes(q.decision)) q.decision = '';
  return q;
}

// Varsayılan ayarlar. Satış giderleri araştırma raporundaki "normal" senaryodan (kendi site: ödeme %3,5, kargo 85 TL, reklam 120 TL).
export const DEFAULT_SETTINGS = {
  freight: 16, rate: 0, mode: 'auto', leadTimeDays: 10, safetyDays: 7, overstockDays: 90,
  saleDefaults: { paymentFee: 3.5, cac: 120, ship: 85, pack: 10, returnRate: 3 }
};

export function migrateDB(db) {
  const d = db && typeof db === 'object' ? db : {};
  const sd = { ...DEFAULT_SETTINGS.saleDefaults, ...(d.settings?.saleDefaults || {}) };
  delete sd.mpCommission; delete sd.mpShip;
  return {
    products: Array.isArray(d.products) ? d.products.map(migrateProduct) : [],
    suppliers: Array.isArray(d.suppliers) ? d.suppliers : [],
    sales: Array.isArray(d.sales) ? d.sales.map(x => (x && !x.type ? { ...x, type: 'satis' } : x)) : [],
    movements: Array.isArray(d.movements) ? d.movements : [],
    orders: Array.isArray(d.orders) ? d.orders : [],
    searches: Array.isArray(d.searches) ? d.searches : [],
    settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}), saleDefaults: sd },
    version: 3
  };
}

// ---------- Araştırma verisini içe aktarma (CSV / JSON) ----------
const ALIASES = {
  name: ['urun', 'ürün', 'aday', 'name', 'product', 'urun_adi'],
  cat: ['kategori', 'category', 'cat', 'pcat'],
  weightKg: ['agirlik_kg', 'ağırlık_kg', 'weight_kg', 'kg'],
  weightG: ['agirlik_g', 'agirlik_gram', 'weight_g', 'weight', 'gram'],
  china: ['cin_alis_usd_tahmin', 'cin_alis_usd', 'cin_fiyat_usd', 'china_usd', 'china', 'fob_usd', 'exw_usd'],
  price: ['satis_fiyati_tl', 'site_fiyati_tl', 'price', 'satis_tl'],
  priceText: ['satis_fiyati', 'tr_fiyat', 'rakip_fiyat'],
  refPrice: ['trendyol_fiyati_tl', 'trendyol_ornek_fiyat', 'pazaryeri_fiyati_tl', 'mp_price'],
  wholesalePrice: ['toptan_fiyat_tl', 'b2b_fiyat_tl', 'wholesale_price'],
  stage: ['asama', 'aşama', 'stage'],
  result: ['sonuc', 'sonuç'],
  decision: ['karar', 'decision'],
  reason: ['neden', 'gerekce', 'gerekçe', 'reason'],
  importedScore: ['puan_100', 'puan', 'score'],
  extId: ['id', 'no', 'kod'],
  source: ['kaynak', 'source', 'kaynak_url'],
  researchDate: ['tarih', 'arastirma_tarihi', 'date']
};

const norm = s => String(s ?? '').toLocaleLowerCase('tr-TR').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9%]+/g, ' ').trim();

function pick(row, key) {
  for (const a of ALIASES[key]) {
    for (const k of Object.keys(row)) if (norm(k).replace(/ /g, '_') === norm(a).replace(/ /g, '_')) {
      const v = row[k];
      if (v !== null && v !== undefined && v !== '') return v;
    }
  }
  return undefined;
}

export function parsePriceRange(text) {
  const nums = String(text ?? '').replace(/(\d)\.(\d{3})/g, '$1$2').match(/\d+(?:[.,]\d+)?/g);
  if (!nums) return null;
  const vals = nums.map(x => n(x)).filter(x => x > 0);
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return { lo, hi, mid: Math.round((lo + hi) / 2) };
}

function stageOf(v) {
  const t = norm(v);
  if (!t) return undefined;
  if (/final/.test(t)) return 3;
  if (/karar/.test(t)) return 4;
  const m = t.match(/[1-4]/);
  return m ? Number(m[0]) : undefined;
}

function decisionOf(v) {
  const t = String(v ?? '').toLocaleUpperCase('tr-TR').trim();
  return DECISIONS.find(d => t === d || t.replace(/_/g, ' ') === d) || '';
}

/** Tek bir ham satırı ürün alanlarına çevirir (yalnızca bulunan alanlar döner). */
export function mapRow(row, meta = {}) {
  const out = {};
  const name = pick(row, 'name');
  if (!name) return null;
  out.name = String(name).trim().slice(0, 200);
  const cat = pick(row, 'cat'); if (cat) out.cat = String(cat).slice(0, 80);
  const kg = pick(row, 'weightKg'), g = pick(row, 'weightG');
  if (kg !== undefined) out.weight = Math.round(n(kg) * 1000);
  else if (g !== undefined) out.weight = Math.round(n(g));
  const china = pick(row, 'china'); if (china !== undefined) out.china = n(china);
  const price = pick(row, 'price'); if (price !== undefined) out.price = n(price);
  const ptext = pick(row, 'priceText');
  if (ptext !== undefined) {
    const r = parsePriceRange(ptext);
    if (r) { out.trPriceLow = r.lo; out.trPriceHigh = r.hi; if (out.price === undefined) out.price = r.mid; }
    out.priceNote = String(ptext).slice(0, 200);
  }
  // Trendyol yalnızca örnek/rakip fiyat referansıdır, satış kanalı değildir.
  const ref = pick(row, 'refPrice');
  if (ref !== undefined && n(ref) > 0) { if (out.trPriceLow === undefined) out.trPriceLow = n(ref); if (out.trPriceHigh === undefined) out.trPriceHigh = n(ref); }
  const wh = pick(row, 'wholesalePrice'); if (wh !== undefined) out.wholesalePrice = n(wh);
  const st = stageOf(pick(row, 'stage'));
  const res = pick(row, 'result');
  const dec = decisionOf(pick(row, 'decision'));
  if (st) out.stage = st;
  if (res !== undefined) {
    const rs = stageOf(res), rd = decisionOf(res);
    if (rs && !out.stage) out.stage = rs;
    if (rd) { out.decision = rd; if (!out.stage) out.stage = 1; }
  }
  if (dec) out.decision = dec;
  const reason = pick(row, 'reason'); if (reason) out.decisionNote = String(reason).slice(0, 500);
  const sc = pick(row, 'importedScore'); if (sc !== undefined && n(sc) > 0) out.importedScore = n(sc);
  const id = pick(row, 'extId'); if (id !== undefined) out.extId = String(id).slice(0, 80);
  const src = pick(row, 'source') ?? meta.source; if (src) out.source = String(src).slice(0, 300);
  const date = pick(row, 'researchDate') ?? meta.date; if (date) out.researchDate = String(date).slice(0, 20);
  return out;
}

export function parseCSV(text) {
  const src = String(text).replace(/^\ufeff/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(x => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim());
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Dosya içeriğinden ham satırlar + meta. JSON: dizi, {products:[...]} veya araştırma dosyası. */
export function extractRows(text, filename = '') {
  const t = String(text).trim();
  if (/\.json$/i.test(filename) || t.startsWith('{') || t.startsWith('[')) {
    const j = JSON.parse(t);
    if (Array.isArray(j)) return { rows: j, meta: {} };
    const meta = { source: j.meta?.kaynak_rapor || j.meta?.source, date: j.meta?.tarih || j.meta?.date };
    // Önce ileri aşamalar gelsin; birleştirmede ileri aşama verisi baskın olsun diye sonra işlenir.
    const keys = Object.keys(j).filter(k => Array.isArray(j[k]));
    const order = k => (/final|karar/.test(k) ? 3 : /2/.test(k) ? 2 : 1);
    keys.sort((a, b) => order(a) - order(b));
    return { rows: keys.flatMap(k => j[k]), meta };
  }
  return { rows: parseCSV(t), meta: {} };
}

function sameName(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  return s.length >= 6 && l.startsWith(s);
}

/**
 * İçe aktarılan satırları mevcut ürünlerle birleştirir. Eşleşme: extId, sonra isim.
 * Sadece dosyada bulunan alanlar güncellenir; kullanıcının girdiği diğer alanlar korunur.
 * Kullanıcının elle verdiği nihai karar (decisionManual) üzerine yazılmaz.
 */
export function planImport(products, mapped, newId) {
  const result = products.map(p => ({ ...p }));
  let added = 0, updated = 0;
  const touched = new Set();
  for (const m of mapped) {
    if (!m) continue;
    let idx = m.extId ? result.findIndex(p => p.extId && p.extId === m.extId) : -1;
    if (idx < 0) idx = result.findIndex(p => sameName(p.name, m.name));
    if (idx >= 0) {
      const cur = result[idx];
      const next = { ...cur, ...m, name: cur.name.length >= m.name.length ? cur.name : m.name };
      if (cur.decisionManual) { next.decision = cur.decision; next.decisionNote = cur.decisionNote; }
      if (n(cur.stage) > n(m.stage)) next.stage = cur.stage;
      next.ratings = { ...(cur.ratings || {}) };
      result[idx] = next;
      if (!touched.has(next.id)) updated++;
      touched.add(next.id);
    } else {
      const p = migrateProduct({ id: newId(), stock: 0, ratings: {}, ...m });
      result.push(p); touched.add(p.id); added++;
    }
  }
  return { products: result, added, updated };
}
