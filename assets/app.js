import * as C from './calc.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(Number(v) || 0);
const usd = v => '$' + (Number(v) || 0).toFixed(2);
const int = v => Math.round(C.n(v));
const uid = () => crypto.randomUUID();
const LS_DB = 'trade_db', LS_TOKEN = 'panel_token';
const STATUSES = ['İletişim kurulmadı', 'Mesaj gönderildi', 'Fiyat listesi bekleniyor', 'Numune istendi', 'Görüşme yapıldı', 'Uygun tedarikçi', 'Uygun değil'];
const STYPES = { 'tr-toptanci': 'TR toptancı', 'cn-uretici': 'Çin üretici', 'cn-araci': 'Çin aracı', 'belirsiz': 'Belirsiz' };

function readLocal() { try { return JSON.parse(localStorage.getItem(LS_DB) || 'null'); } catch { return null; } }
let db = C.migrateDB(readLocal());
let fx = { rate: 0, source: '', updated: '' };
let etag = null, online = false, conflict = false, pendingImport = null, saving = Promise.resolve();

const seed = [['Alas Ev Tekstil', 'Ev tekstili / organizer', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 493 20 21'], ['Clariss Toka Aksesuar', 'Saç aksesuarı / toka', 'Fatih, İstanbul', '+90 212 526 97 97'], ['Toksoy Kozmetik', 'Güzellik / nail art', 'Tahtakale, Fatih, İstanbul', '+90 212 520 51 53'], ['Dantelci Tekstil Aksesuarları', 'Tekstil aksesuarı', 'Fatih, İstanbul', '+90 507 646 89 08'], ['Taksesuar Toptan Bijuteri', 'Bijuteri / aksesuar', 'Fatih, İstanbul', '+90 532 130 96 49'], ['OCEAN KOZMETİK', 'Güzellik / salon malzemesi', 'Ümraniye, İstanbul', '+90 532 425 67 72'], ['Nuha Home', 'Ev gereçleri', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 35 06'], ['Hükümdar Toka Aksesuar', 'Toka / hediyelik', 'Fatih, İstanbul', '+90 542 156 21 39'], ['Tohana / Alemdar Hediyelik', 'Ev-yaşam / hediyelik', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 08 33'], ['Maciter Kozmetik', 'Kuaför / kozmetik', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 26 86'], ['Damgacı Tekstil', 'Ev tekstili', 'Merter, İstanbul', '+90 212 558 26 94']];
function ensureIds() {
  if (!db.suppliers.length) db.suppliers = seed.map(x => ({ id: uid(), name: x[0], type: 'tr-toptanci', cat: x[1], address: x[2], phone: x[3], status: 'İletişim kurulmadı', notes: 'Fiyat, MOQ, fatura, numune ve toptan koşulları teyit edilmeli.' }));
  for (const list of [db.products, db.suppliers, db.sales]) for (const x of list) if (!x.id) x.id = uid();
}
ensureIds();

const beauty = [
  { n: 'Missha Juicy-Pang Water Blusher', kind: 'Likit allık', rating: '4,5 / 11.211 değerlendirme', price: '~374,90 TL', flag: 'Türkiye’de listeli', risk: 'Kore menşeli formüllü ürün; distribütörlük/orijinallik ve ÜTS doğrulanmalı.', note: 'Trendyol Kore makyaj sayfasında çok favorilenen ürün olarak görünüyor. Rekabet mevcut; doğrudan "Türkiye’de yok" fırsatı değil.' },
  { n: 'Missha M Perfect Cover BB Cream', kind: 'BB krem', rating: '4,4 / 17.100 değerlendirme', price: '~424,90 TL', flag: 'Türkiye’de listeli', risk: 'Ton seçimi, formül güvenliği, ÜTS ve menşe belgeleri.', note: 'Güçlü ilgi sinyali fakat çok bilinen SKU; ton/renk iadesi ve rekabet dikkate alınmalı.' },
  { n: 'Missha Cushion Foundation', kind: 'Cushion fondöten', rating: '4,2 / 1.419 değerlendirme', price: '~594,90 TL', flag: 'Türkiye’de listeli', risk: 'Ton skalası, SPF iddiası ve kozmetik uyumu.', note: 'Yedekli/refill formatı ve doğru ton eşleştirme içerikleriyle farklılaşma araştırılabilir.' },
  { n: 'Lip tint / lip oil', kind: 'Dudak makyajı', rating: 'Kategori sinyali', price: 'Ürün bazında değişir', flag: 'Rekabet mevcut', risk: 'Dudakla temas eden kozmetik; formül ve etiket dokümanları gerekir.', note: 'Sosyal medyada renk swatch ve kalıcılık içeriğine uygun; Çin üretimi ise Kore menşeli diye sunulamaz.' },
  { n: 'Toner pad / sheet mask', kind: 'Cilt bakım', rating: 'Kategori sinyali', price: 'Ürün bazında değişir', flag: 'K-Beauty kategorisi mevcut', risk: 'Sıvı/ıslak ürün, mikrobiyoloji, koruyucu sistem, güvenlilik dosyası.', note: 'Tekrar satın alma potansiyeli olabilir ama mevzuat ve ürün stabilitesi bariyeri yüksek.' },
  { n: 'Cushion puff / makyaj süngeri seti', kind: 'Kozmetik aksesuarı', rating: 'SKU bazında talep doğrulanmalı', price: 'Fiyat testi gerekli', flag: 'Çin tedarik hattına uygun', risk: 'Malzeme güvenliği, hijyen, kalite kontrol.', note: 'Formül içermez; küçük ve hafif olabilir. Çin’den farklı şekil/doku setleri getirip kendi marka ambalajınla test etmek daha düşük regülasyonlu rota.' },
  { n: 'Makyaj fırçası mini seti', kind: 'Makyaj aksesuarı', rating: 'SKU bazında talep doğrulanmalı', price: 'Fiyat testi gerekli', flag: 'Çin tedarik hattına uygun', risk: 'Kıl dökülmesi, ferrule/handle kalitesi, hijyen.', note: 'UGC videosunda kolay gösterilir; tek fırça yerine 3-5 parçalı seyahat seti incelenebilir.' },
  { n: 'Silikon fırça temizleme aparatı', kind: 'Güzellik aksesuarı', rating: 'SKU bazında talep doğrulanmalı', price: 'Fiyat testi gerekli', flag: 'Çin tedarik hattına uygun', risk: 'Silikon kokusu, kalıp ve temizlik testi.', note: 'Kozmetik formülü yok; gramajı düşük ve demo içeriğine uygun. Türkiye’de rakip fiyatı ve yorumları ölçülmeli.' }
];

// ---------------- Ayarlar ve kur ----------------
function rate() { return db.settings.mode === 'manual' ? C.n(db.settings.rate) : (fx.rate || C.n(db.settings.rate)); }
const S = () => ({ freight: C.n(db.settings.freight), rate: rate() });

async function refreshRate() {
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
    const j = await r.json();
    if (!(j.rates?.TRY > 0)) throw Error('kur yok');
    fx = { rate: j.rates.TRY, source: 'open.er-api.com', updated: new Date().toLocaleString('tr-TR') };
    if (db.settings.mode === 'auto') { db.settings.rate = fx.rate; localSave(); } // buluta yalnızca bir sonraki kayıtta gider
    render();
  } catch { $('rateText').textContent = 'Kur alınamadı · son kayıtlı kur'; }
}

// ---------------- Bulut ----------------
function token() { return localStorage.getItem(LS_TOKEN) || ''; }
async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (token()) headers['X-Panel-Token'] = token();
  const r = await fetch(path, { cache: 'no-store', ...opts, headers });
  if (r.status === 401) {
    notice('Panel anahtarı gerekli. Ayarlar → Panel anahtarı bölümüne gir.', 'warn');
    throw Error('Yetki yok');
  }
  return r;
}
function notice(text, kind = 'warn', buttons = []) {
  const el = $('syncNotice');
  el.textContent = text;
  el.style.background = kind === 'ok' ? '#e9f7f0' : kind === 'bad' ? '#fdecec' : '#fff7e6';
  el.style.color = kind === 'ok' ? '#176447' : kind === 'bad' ? '#8f2f2f' : '#72541b';
  for (const [label, action] of buttons) {
    const b = document.createElement('button');
    b.className = 'btn small secondary'; b.textContent = label; b.dataset.action = action;
    el.append(document.createElement('br'), b);
  }
}
function readText(file) {
  if (file.text) return file.text();
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsText(file); });
}
function localSave() { try { localStorage.setItem(LS_DB, JSON.stringify(db)); } catch {} }

async function loadCloud() {
  try {
    const r = await api('/api/data');
    if (!r.ok) throw Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.data) { db = C.migrateDB(j.data); ensureIds(); localSave(); }
    etag = j.etag || null; online = true; conflict = false;
    notice('Bulut senkronizasyonu aktif · özel depolama', 'ok');
  } catch (e) {
    online = false;
    if (e.message !== 'Yetki yok') notice('Bulut bağlantısı kurulamadı; şu anda yerel kayıt kullanılıyor. ' + e.message);
  }
}

function saveDB() {
  localSave();
  saving = saving.then(doSave, doSave);
  return saving;
}
async function doSave() {
  if (!online || conflict) return;
  try {
    const r = await api('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': etag || '' }, body: JSON.stringify(db) });
    if (r.status === 409) {
      conflict = true;
      notice('Veri başka bir cihazda değişmiş. Değişikliğin bu cihazda duruyor ama buluta yazılmadı.', 'bad',
        [['Buluttaki sürümü yükle', 'reloadCloud'], ['Benimkini buluta yaz', 'forceSave']]);
      return;
    }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Error(j.error || 'HTTP ' + r.status); }
    const j = await r.json();
    etag = j.etag || etag;
  } catch (e) {
    if (e.message !== 'Yetki yok') notice('Bulut kaydı başarısız; yerel yedek tutuldu. ' + e.message, 'bad', [['Tekrar dene', 'retrySave']]);
  }
}
async function forceSave() {
  try {
    const r = await api('/api/data');
    const j = await r.json();
    etag = j.etag || null; conflict = false;
    await saveDB();
    if (!conflict) notice('Bu cihazdaki veri buluta yazıldı.', 'ok');
  } catch (e) { notice('Kaydedilemedi: ' + e.message, 'bad'); }
}

// ---------------- Hesap yardımcıları ----------------
function sold(id) { return db.sales.filter(s => s.productId === id).reduce((a, s) => a + C.n(s.qty), 0); }
function sales30(id) { return db.sales.filter(s => s.productId === id && Date.now() - new Date(s.date).getTime() <= 30 * 864e5).reduce((a, s) => a + C.n(s.qty), 0); }
function finalDecision(p) { return p.decision || C.suggest(p, S()).decision; }
function decPill(p) {
  const d = p.decision || C.suggest(p, S()).decision;
  const cls = { 'SATIN AL': 'satin', 'NUMUNE AL': 'numune', 'BEKLET': 'beklet', 'ELE': 'ele' }[d] || 'none';
  return '<span class="dec dec-' + cls + (p.decision ? '' : ' sugg') + '" title="' + (p.decision ? 'Senin kararın' : 'Panelin önerisi') + '">' + esc(d || '—') + '</span>';
}
function photoUrl(path) { return '/api/photo?p=' + encodeURIComponent(path) + (token() ? '&t=' + encodeURIComponent(token()) : ''); }

// ---------------- Render ----------------
function render() {
  const s = S();
  $('rateText').textContent = s.rate ? '1 USD = ' + s.rate.toFixed(4) + ' TRY' + (db.settings.mode === 'manual' ? ' · Manuel' : '') : 'Kur girilmedi';
  $('rateSource').textContent = 'Kaynak: ' + (fx.source || 'kayıtlı/manuel') + ' · Güncelleme: ' + (fx.updated || 'bilinmiyor');
  $('freight').value = db.settings.freight; $('manualRate').value = db.settings.rate || ''; $('rateMode').value = db.settings.mode;
  $('freightNote').textContent = db.settings.freight;
  renderDash(s); renderFunnel(s); renderProducts(s); renderSuppliers(); renderBeauty();
}

function renderDash(s) {
  const P = db.products;
  const stock = P.reduce((a, p) => a + C.n(p.stock), 0);
  const stockCost = P.reduce((a, p) => a + C.landed(p, s) * C.n(p.stock), 0);
  const potential = P.reduce((a, p) => { const b = C.best(C.channels(p, s)); return a + (b ? b.contrib : 0) * C.n(p.stock); }, 0);
  const revenue = db.sales.reduce((a, x) => a + C.n(x.revenue), 0), real = db.sales.reduce((a, x) => a + C.n(x.profit), 0);
  const soldAll = db.sales.reduce((a, x) => a + C.n(x.qty), 0);
  const stats = [['Mevcut stok', stock + ' adet', 'Kalan toplam ürün'], ['Stoktaki sermaye', money(stockCost), 'Gelmiş maliyetle'], ['Stok satılırsa katkı', money(potential), 'En iyi kanal, normal senaryo'], ['Satılan', soldAll + ' adet', 'Kayıtlı satış'], ['Gerçekleşen ciro', money(revenue), 'Satış kayıtlarından'], ['Gerçekleşen katkı', money(real), 'Sabit gider ve gelir vergisi öncesi'], ['Katalog', P.length + ' ürün', 'Tüm aşamalar'], ['Tedarikçi', db.suppliers.length + ' firma', db.suppliers.filter(x => x.verified).length + ' doğrulanmış']];
  $('stats').innerHTML = stats.map(x => '<div class="card"><div class="k">' + esc(x[0]) + '</div><div class="v">' + esc(x[1]) + '</div><div class="sub">' + esc(x[2]) + '</div></div>').join('');
  $('funnelStats').innerHTML = [1, 2, 3, 4].map(k => {
    const list = P.filter(p => C.n(p.stage) === k);
    const by = d => list.filter(p => finalDecision(p) === d).length;
    return '<div class="card"><div class="k">' + esc(C.STAGES[k].name) + '</div><div class="v">' + list.length + '</div><div class="sub">Hedef ' + esc(C.STAGES[k].target) + ' · Satın al ' + by('SATIN AL') + ' · Numune ' + by('NUMUNE AL') + ' · Beklet ' + by('BEKLET') + ' · Ele ' + by('ELE') + '</div></div>';
  }).join('');
  const inStock = P.filter(p => C.n(p.stock) > 0 || sold(p.id) > 0);
  $('dashRows').innerHTML = inStock.map(p => {
    const s30 = sales30(p.id), days = C.stockDays(p.stock, s30);
    return '<tr><td>' + esc(p.name) + '</td><td>' + int(p.stock) + '</td><td>' + s30 + '</td><td>' + (s30 / 30).toFixed(2) + '</td><td>' + (days ? days + ' gün' : 'Veri yok') + '</td><td>' + money(C.landed(p, s) * C.n(p.stock)) + '</td></tr>';
  }).join('');
  $('dashEmpty').classList.toggle('hide', inStock.length > 0);
  $('recentSales').innerHTML = db.sales.slice(-5).reverse().map(x => '<div style="padding:8px 0;border-bottom:1px solid var(--line)"><b>' + esc(x.name) + '</b><div class="sub">' + int(x.qty) + ' adet · ' + esc(x.channelLabel || '') + ' · ' + esc(new Date(x.date).toLocaleDateString('tr-TR')) + ' · ' + money(x.revenue) + ' ciro · ' + money(x.profit) + ' katkı</div></div>').join('') || 'Henüz satış yok.';
}

function renderFunnel(s) {
  $('stageCols').innerHTML = [1, 2, 3, 4].map(k => {
    const list = db.products.filter(p => C.n(p.stage) === k).map(p => ({ p, sc: C.score(p, s).total })).sort((a, b) => b.sc - a.sc);
    const cards = list.map(({ p, sc }) => {
      const b = C.best(C.channels(p, s));
      return '<div class="pcard"><b>' + esc(p.name) + '</b><div class="mini">' + esc(p.cat || '') + ' · ' + sc + '/100 · ' + (b ? 'katkı ' + money(b.contrib) : 'fiyat eksik') + '</div><div class="row" style="margin-top:6px">' + decPill(p) +
        '<div class="actions">' + (k > 1 ? '<button class="btn secondary small" data-action="stageDown" data-id="' + esc(p.id) + '" aria-label="Önceki aşama">◀</button>' : '') +
        '<button class="btn secondary small" data-action="editProduct" data-id="' + esc(p.id) + '">Aç</button>' +
        (k < 4 ? '<button class="btn secondary small" data-action="stageUp" data-id="' + esc(p.id) + '" aria-label="Sonraki aşama">▶</button>' : '') + '</div></div></div>';
    }).join('') || '<div class="empty">Boş</div>';
    return '<div class="stagecol"><h3>' + esc(C.STAGES[k].name) + ' (' + list.length + ')</h3><div class="target">Hedef: ' + esc(C.STAGES[k].target) + '</div>' + cards + '</div>';
  }).join('');
}

function renderProducts(s) {
  const fs = $('filterStage').value, fd = $('filterDecision').value;
  const list = db.products.filter(p => (!fs || String(p.stage) === fs) && (!fd || finalDecision(p) === fd));
  $('productRows').innerHTML = list.map(p => {
    const b = C.best(C.channels(p, s));
    const img = p.photoPath ? '<img class="thumb" alt="" loading="lazy" src="' + esc(photoUrl(p.photoPath)) + '">' : '';
    return '<tr><td>' + img + '<b>' + esc(p.name) + '</b><div class="sub">' + esc(p.cat || '') + (p.researchDate ? ' · ' + esc(p.researchDate) : '') + '</div></td><td>' + int(p.stage) + '</td><td>' + C.score(p, s).total + '</td><td>' + decPill(p) + '</td><td>' + usd(p.china) + '</td><td>' + int(p.weight) + ' g</td><td>' + money(C.landed(p, s)) + '</td><td class="' + (b && b.contrib >= 0 ? 'good' : 'bad') + '">' + (b ? money(b.contrib) + '<div class="mini">' + esc(b.label) + '</div>' : '—') + '</td><td>' + int(p.stock) + '</td><td>' + sold(p.id) +
      '</td><td><div class="actions"><button class="btn secondary small" data-action="editProduct" data-id="' + esc(p.id) + '">Düzenle</button><button class="btn secondary small" data-action="recordSale" data-id="' + esc(p.id) + '">Satış</button><button class="btn danger small" data-action="deleteProduct" data-id="' + esc(p.id) + '">Sil</button></div></td></tr>';
  }).join('');
  $('productEmpty').classList.toggle('hide', list.length > 0);
  $('productEmpty').textContent = db.products.length ? 'Filtreye uyan ürün yok.' : 'Katalog boş.';
}

function renderSuppliers() {
  $('supplierRows').innerHTML = db.suppliers.map(s => '<tr><td><b>' + esc(s.name) + '</b>' + (s.verified ? ' <span class="pill">doğrulandı</span>' : '') + '</td><td>' + esc(STYPES[s.type] || '—') + '</td><td>' + esc(s.cat || '') + '</td><td>' + esc([s.address, s.platform].filter(Boolean).join(' · ')) + '</td><td>' + (s.phone ? '<a href="tel:' + esc(String(s.phone).replace(/[^\d+]/g, '')) + '">' + esc(s.phone) + '</a>' : '—') +
    '</td><td><select data-action="supplierStatus" data-id="' + esc(s.id) + '">' + STATUSES.map(v => '<option' + (s.status === v ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select></td><td><button class="btn secondary small" data-action="editSupplier" data-id="' + esc(s.id) + '">Düzenle</button></td></tr>').join('');
  $('supplierNames').innerHTML = db.suppliers.map(s => '<option value="' + esc(s.name) + '">').join('');
}

function renderBeauty() {
  if ($('beautyCards').childElementCount) return;
  $('beautyCards').innerHTML = beauty.map((b, i) => '<div class="card idea"><span class="pill">' + esc(b.flag) + '</span><h3>' + esc(b.n) + '</h3><p><b>' + esc(b.kind) + '</b> · ' + esc(b.rating) + '</p><p><b>Gözlenen fiyat:</b> ' + esc(b.price) + '</p><p>' + esc(b.note) + '</p><p><b>Risk:</b> ' + esc(b.risk) + '</p><button class="btn secondary small" data-action="addBeauty" data-i="' + i + '">Ürün listeme ekle</button></div>').join('');
}

function tab(t) {
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  ['dash', 'funnel', 'products', 'add', 'import', 'beauty', 'suppliers', 'settings'].forEach(x => $(x).classList.toggle('hide', x !== t));
  render();
  if (t === 'add') evaluate();
  window.scrollTo({ top: 0 });
}

// ---------------- Ürün formu ----------------
const NUM_FIELDS = ['china', 'weight', 'price', 'paymentFee', 'cac', 'ship', 'mpPrice', 'mpCommission', 'mpShip', 'wholesalePrice', 'pack', 'returnRate', 'stock', 'moq', 'supplierCount', 'trPriceLow', 'trPriceHigh', 'localWholesale', 'competitors', 'reviews', 'variants'];
const TEXT_FIELDS = ['origin', 'source', 'researchDate', 'supplier', 'sampleStatus', 'compliance', 'decision', 'decisionNote', 'notes', 'photoPath'];

function buildForm() {
  $('pcat').innerHTML = C.CATEGORIES.map(c => '<option>' + esc(c) + '</option>').join('');
  $('ratingInputs').innerHTML = C.CRITERIA.map(c => '<label for="r_' + c.key + '">' + esc(c.label) + ' <span class="mini">(' + c.weight + ' puan)</span></label>' +
    (c.auto ? '<span class="auto" id="r_' + c.key + '">–</span>' : '<select id="r_' + c.key + '"><option value="">–</option>' + [0, 1, 2, 3, 4, 5].map(v => '<option>' + v + '</option>').join('') + '</select>')).join('');
}

function readForm() {
  const p = { id: $('pid').value || uid(), name: $('pname').value.trim(), cat: $('pcat').value, stage: C.n($('stage').value) || 1 };
  for (const k of NUM_FIELDS) { const v = $(k).value; if (v !== '') p[k] = C.n(v); }
  for (const k of TEXT_FIELDS) { const v = $(k).value; if (v !== '') p[k] = v; }
  p.supplierVerified = $('supplierVerified').checked;
  p.ratings = {};
  for (const c of C.CRITERIA) if (!c.auto && $('r_' + c.key).value !== '') p.ratings[c.key] = C.n($('r_' + c.key).value);
  p.decisionManual = !!p.decision;
  return p;
}

function clearForm() {
  $('productForm').reset(); $('pid').value = ''; $('photoPath').value = '';
  $('photoState').textContent = 'Fotoğraf yok.'; $('formTitle').textContent = 'Yeni ürün';
  $('researchDate').value = new Date().toISOString().slice(0, 10);
  evaluate();
}

function editProduct(id) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  tab('add'); clearForm();
  $('pid').value = id; $('formTitle').textContent = 'Ürünü düzenle';
  $('pname').value = p.name || '';
  if (p.cat && !C.CATEGORIES.includes(p.cat)) $('pcat').insertAdjacentHTML('beforeend', '<option>' + esc(p.cat) + '</option>');
  $('pcat').value = p.cat || 'Diğer'; $('stage').value = String(p.stage || 1);
  for (const k of [...NUM_FIELDS, ...TEXT_FIELDS]) $(k).value = p[k] ?? '';
  $('supplierVerified').checked = !!p.supplierVerified;
  for (const c of C.CRITERIA) if (!c.auto) $('r_' + c.key).value = p.ratings?.[c.key] ?? '';
  $('photoState').innerHTML = p.photoPath ? '<img class="thumb" alt="" src="' + esc(photoUrl(p.photoPath)) + '"> Kayıtlı fotoğraf' : 'Fotoğraf yok.';
  if (p.importedScore) $('photoState').insertAdjacentHTML('beforeend', '<br>Araştırma raporundaki puan: ' + esc(p.importedScore));
  evaluate();
}

function evaluate() {
  const p = readForm(), s = S();
  const r = C.ratings(p, s);
  for (const c of C.CRITERIA) if (c.auto) $('r_' + c.key).textContent = r[c.key] + '/5';
  if (!s.rate) { $('evaluation').textContent = 'Önce kuru güncelle veya Ayarlar\'dan manuel gir.'; return; }
  if (!(p.china >= 0 && p.weight > 0) || !(p.price > 0 || p.mpPrice > 0 || p.wholesalePrice > 0)) {
    $('evaluation').innerHTML = '<div class="empty">Çin fiyatı, ağırlık ve en az bir satış fiyatı gir.</div>'; return;
  }
  const sc = C.score(p, s), sug = C.suggest(p, s), table = C.scenarioTable(p, s);
  const cost = C.landed(p, s), kgShare = C.freightShare(p, s);
  const keys = table[1].channels.map(c => c.key);
  const head = '<tr><th>Kanal</th>' + table.map(t => '<th>' + esc(t.label) + '</th>').join('') + '<th>Başabaş fiyat</th></tr>';
  const rows = keys.map(k => {
    const cells = table.map(t => { const c = t.channels.find(x => x.key === k); return '<td class="' + (c.contrib >= 0 ? 'good' : 'bad') + '">' + money(c.contrib) + '<div class="mini">%' + (c.margin * 100).toFixed(0) + '</div></td>'; }).join('');
    const n = table[1].channels.find(x => x.key === k);
    return '<tr><td>' + esc(n.label) + '<div class="mini">' + money(n.price) + '</div></td>' + cells + '<td>' + money(n.breakEven) + '</td></tr>';
  }).join('');
  const parts = sc.parts.map(x => '<tr><td>' + esc(x.label) + '</td><td>' + x.rating + '/5</td><td>' + x.points.toFixed(1) + '</td></tr>').join('');
  const cmp = [];
  if (p.trPriceLow || p.trPriceHigh) cmp.push('Türkiye rakip fiyatı: ' + money(p.trPriceLow) + ' – ' + money(p.trPriceHigh));
  if (p.localWholesale) cmp.push('Türkiye toptancı fiyatı ' + money(p.localWholesale) + (p.localWholesale <= cost ? ' · yerelden almak Çin\'den ucuz veya eşit' : ' · Çin ' + money(p.localWholesale - cost) + ' daha ucuz'));
  const chosen = p.decision ? '<p class="sub">Senin kararın: <b>' + esc(p.decision) + '</b>' + (p.decision !== sug.decision ? ' (panel önerisi farklı)' : '') + '</p>' : '';
  $('evaluation').innerHTML = '<div class="producthero" style="grid-template-columns:1fr auto"><div><div class="k">Panelin önerisi</div><div class="v">' + esc(sug.decision) + '</div><ul class="reasons">' + sug.reasons.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' + chosen + '</div><div style="text-align:right"><div class="score">' + sc.total + '</div><div class="mini">/100</div></div></div><div class="bar"><i style="width:' + sc.total + '%"></i></div>' +
    '<p class="sub">Gelmiş maliyet <b>' + money(cost) + '</b>/adet · kilo payı %' + (kgShare * 100).toFixed(0) + ' · (' + usd(p.china) + ' + ' + (p.weight / 1000).toFixed(3) + ' kg × ' + s.freight + ' $) × ' + s.rate.toFixed(2) + '</p>' +
    (cmp.length ? '<p class="sub">' + cmp.map(esc).join('<br>') + '</p>' : '') +
    '<div class="tablewrap"><table class="evtable"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
    '<h3 class="section" style="font-size:13px;margin-top:12px">Puan dağılımı</h3><div class="tablewrap"><table class="evtable"><thead><tr><th>Kriter</th><th>Puan</th><th>Katkı</th></tr></thead><tbody>' + parts + '</tbody></table></div>';
}

async function submitProduct(e) {
  e.preventDefault();
  const p = readForm();
  if (!p.name) return alert('Ürün adı gerekli.');
  const i = db.products.findIndex(x => x.id === p.id);
  if (i >= 0) {
    const old = db.products[i];
    // Formda olmayan alanları (extId, importedScore, priceNote…) koru.
    db.products[i] = { ...old, ...p };
    for (const k of [...NUM_FIELDS, ...TEXT_FIELDS]) if (!(k in p)) delete db.products[i][k];
  } else db.products.push(p);
  await saveDB(); clearForm(); tab('products');
}

// Fotoğrafı tarayıcıda küçült (en fazla 1600 px, JPEG) → Vercel'in 4,5 MB istek sınırına takılmaz.
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
  return { type: 'image/jpeg', data: await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); }) };
}
async function uploadPhoto() {
  const f = $('photo').files[0]; if (!f) return;
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { $('photoState').textContent = 'JPEG, PNG veya WebP seç.'; return; }
  if (!online) { $('photoState').textContent = 'Bulut bağlantısı yok.'; return; }
  try {
    $('photoState').textContent = 'Yükleniyor…';
    const img = await shrinkImage(f);
    const r = await api('/api/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name, ...img }) });
    const j = await r.json();
    if (!r.ok) throw Error(j.error || 'Yükleme hatası');
    $('photoPath').value = j.pathname;
    $('photoState').innerHTML = '<img class="thumb" alt="" src="' + esc(photoUrl(j.pathname)) + '"> Buluta yüklendi. Kaydetmeyi unutma.';
  } catch (e) { $('photoState').textContent = 'Yükleme başarısız: ' + e.message; }
}

function recordSale(id) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  const s = S(), chs = C.channels(p, s);
  if (!chs.length) return alert('Önce en az bir satış fiyatı gir.');
  const pickTxt = chs.map((c, i) => (i + 1) + ') ' + c.label).join('\n');
  const ci = Number(prompt('Hangi kanal?\n' + pickTxt, '1')) - 1;
  const ch = chs[ci]; if (!ch) return;
  const q = Number(prompt('Satılan adet? Stok: ' + int(p.stock), '1'));
  if (!Number.isInteger(q) || q < 1 || q > C.n(p.stock)) return alert('Geçerli stok adedi gir.');
  const price = Number(String(prompt('Gerçek satış fiyatı (₺/adet)', String(Math.round(ch.price)))).replace(',', '.'));
  if (!Number.isFinite(price) || price <= 0) return;
  const unit = price - ch.cost - ch.fixed - price * ch.pct;
  db.sales.push({ id: uid(), productId: id, name: p.name, channel: ch.key, channelLabel: ch.label, qty: q, price, revenue: q * price, profit: q * unit, date: new Date().toISOString() });
  p.stock = C.n(p.stock) - q;
  saveDB().then(render);
}

function moveStage(id, d) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  p.stage = Math.max(1, Math.min(4, C.n(p.stage) + d));
  saveDB(); render();
}

// ---------------- İçe aktarma ----------------
async function previewImport() {
  const f = $('importFile').files[0]; if (!f) return;
  try {
    if (f.size > 5 * 1024 * 1024) throw Error('Dosya 5 MB\'tan büyük');
    const { rows, meta } = C.extractRows(await readText(f), f.name);
    const mapped = rows.map(r => C.mapRow(r, meta)).filter(Boolean);
    if (!mapped.length) throw Error('Dosyada ürün adı sütunu bulunamadı (urun / aday / name)');
    const plan = C.planImport(db.products, mapped, uid);
    pendingImport = plan;
    const s = S();
    const sample = plan.products.filter(p => mapped.some(m => m.name === p.name || (m.extId && m.extId === p.extId))).slice(0, 60);
    $('importPreview').innerHTML = '<p><b>' + plan.added + '</b> yeni ürün, <b>' + plan.updated + '</b> güncelleme. ' + (meta.date ? 'Araştırma tarihi ' + esc(meta.date) + '. ' : '') + '</p><div class="tablewrap"><table><thead><tr><th>Ürün</th><th>Aşama</th><th>Rapor kararı</th><th>Panel önerisi</th><th>Gram</th><th>Çin $</th><th>Satış ₺</th><th>Gelmiş maliyet</th></tr></thead><tbody>' +
      sample.map(p => '<tr><td>' + esc(p.name) + '</td><td>' + int(p.stage) + '</td><td>' + esc(p.decision || '—') + '</td><td>' + esc(C.suggest(p, s).decision) + '</td><td>' + int(p.weight) + '</td><td>' + (p.china ? usd(p.china) : '—') + '</td><td>' + (p.price ? money(p.price) : '—') + '</td><td>' + (p.china ? money(C.landed(p, s)) : '—') + '</td></tr>').join('') + '</tbody></table></div>';
    $('importApply').classList.remove('hide'); $('importCancel').classList.remove('hide');
  } catch (e) { pendingImport = null; $('importPreview').textContent = 'Dosya okunamadı: ' + e.message; }
}
async function applyImport() {
  if (!pendingImport) return;
  db.products = pendingImport.products;
  const msg = pendingImport.added + ' ürün eklendi, ' + pendingImport.updated + ' ürün güncellendi.';
  cancelImport();
  await saveDB();
  $('importPreview').textContent = msg;
  render();
}
function cancelImport() { pendingImport = null; $('importFile').value = ''; $('importPreview').textContent = ''; $('importApply').classList.add('hide'); $('importCancel').classList.add('hide'); }

// ---------------- Tedarikçi ----------------
const SUP = { sname: 'name', stype: 'type', scat: 'cat', saddress: 'address', splatform: 'platform', sphone: 'phone', sweb: 'web', smoq: 'moq', sstatus: 'status', snotes: 'notes' };
function newSupplier() { $('supplierForm').reset(); $('sid').value = ''; tab('suppliers'); $('sname').focus(); }
function editSupplier(id) {
  const s = db.suppliers.find(x => x.id === id); if (!s) return;
  $('sid').value = id;
  for (const [a, b] of Object.entries(SUP)) $(a).value = s[b] || (a === 'stype' ? 'belirsiz' : '');
  $('sverified').checked = !!s.verified;
  $('supplierForm').scrollIntoView({ behavior: 'smooth' });
}
async function submitSupplier(e) {
  e.preventDefault();
  const id = $('sid').value || uid();
  const s = { id, verified: $('sverified').checked };
  for (const [a, b] of Object.entries(SUP)) s[b] = $(a).value.trim();
  if (s.web && !/^https?:\/\//i.test(s.web)) s.web = 'https://' + s.web;
  const i = db.suppliers.findIndex(x => x.id === id);
  if (i >= 0) db.suppliers[i] = { ...db.suppliers[i], ...s }; else db.suppliers.push(s);
  await saveDB(); $('supplierForm').reset(); $('sid').value = ''; render();
}

// ---------------- Diğer ----------------
function saveSettings() {
  db.settings.freight = C.n($('freight').value) || 16;
  db.settings.rate = C.n($('manualRate').value);
  db.settings.mode = $('rateMode').value;
  saveDB().then(render);
}
function download(name, type, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function backup() { download('urun-ticaret-yedegi-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json', JSON.stringify(db, null, 2)); }
async function restore() {
  const f = $('restoreFile').files[0]; if (!f) return;
  try {
    const j = JSON.parse(await readText(f));
    if (!Array.isArray(j.products) || !Array.isArray(j.suppliers) || !Array.isArray(j.sales)) throw Error('Dosya formatı geçersiz');
    if (confirm('Mevcut verilerin üzerine yedek yüklensin mi? (' + j.products.length + ' ürün, ' + j.suppliers.length + ' tedarikçi, ' + j.sales.length + ' satış)')) {
      db = C.migrateDB(j); ensureIds(); await saveDB(); render();
    }
  } catch (e) { alert(e.message); }
  $('restoreFile').value = '';
}
function exportCSV() {
  const s = S();
  const cols = [['name', 'Ürün'], ['cat', 'Kategori'], ['stage', 'Aşama'], ['decision', 'Karar'], ['china', 'Çin USD'], ['weight', 'Gram'], ['price', 'Site fiyatı'], ['mpPrice', 'Pazaryeri fiyatı'], ['mpCommission', 'Komisyon %'], ['wholesalePrice', 'Toptan fiyat'], ['stock', 'Stok'], ['source', 'Kaynak'], ['researchDate', 'Tarih'], ['notes', 'Notlar']];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@\t\r]/, "'$&") + '"';
  const rows = [[...cols.map(c => c[1]), 'Gelmiş maliyet', 'Puan', 'Panel önerisi'].map(q).join(';'),
    ...db.products.map(p => [...cols.map(c => p[c[0]]), Math.round(C.landed(p, s)), C.score(p, s).total, C.suggest(p, s).decision].map(q).join(';'))];
  download('urun-katalogu.csv', 'text/csv;charset=utf-8', '\ufeff' + rows.join('\n'));
}
function addBeauty(i) {
  const b = beauty[i]; tab('add'); clearForm();
  $('pname').value = b.n; $('pcat').value = 'Güzellik aksesuarı';
  $('origin').value = b.flag.includes('Çin') ? 'Çin üretimi' : 'Menşei doğrulanmalı';
  $('notes').value = b.note + '\nRisk: ' + b.risk + '\nAraştırma: ' + b.flag;
  evaluate();
}
function searchBeauty() {
  const q = encodeURIComponent($('beautyQuery').value.trim());
  $('beautyLinks').innerHTML = q ? [['Google Trends', 'https://trends.google.com/trends/explore?geo=TR&q=' + q], ['Trendyol', 'https://www.trendyol.com/sr?q=' + q], ['Amazon Türkiye', 'https://www.amazon.com.tr/s?k=' + q], ['Hepsiburada', 'https://www.hepsiburada.com/ara?q=' + q], ['Gratis', 'https://www.gratis.com/arama?q=' + q], ['Watsons', 'https://www.watsons.com.tr/search?text=' + q], ['Alibaba', 'https://www.alibaba.com/trade/search?SearchText=' + q], ['1688', 'https://s.1688.com/selloffer/offer_search.htm?keywords=' + q]].map(x => '<a target="_blank" rel="noopener noreferrer" href="' + esc(x[1]) + '">' + esc(x[0]) + ' ↗</a>').join('') : '';
}

// ---------------- Olaylar ----------------
const actions = {
  refreshRate, exportCSV, backup, saveSettings, newSupplier, applyImport, cancelImport,
  newProduct: () => { tab('add'); clearForm(); },
  clearForm,
  editProduct: el => editProduct(el.dataset.id),
  recordSale: el => recordSale(el.dataset.id),
  deleteProduct: el => { const p = db.products.find(x => x.id === el.dataset.id); if (p && confirm('"' + p.name + '" silinsin mi? Geçmiş satışlar korunur.')) { db.products = db.products.filter(x => x.id !== p.id); saveDB().then(render); } },
  stageUp: el => moveStage(el.dataset.id, 1),
  stageDown: el => moveStage(el.dataset.id, -1),
  editSupplier: el => editSupplier(el.dataset.id),
  addBeauty: el => addBeauty(Number(el.dataset.i)),
  reloadCloud: async () => { conflict = false; await loadCloud(); render(); },
  forceSave,
  retrySave: () => { online = true; saveDB(); },
  saveToken: async () => { const t = $('panelToken').value.trim(); if (t) localStorage.setItem(LS_TOKEN, t); $('panelToken').value = ''; await loadCloud(); render(); },
  clearToken: () => { localStorage.removeItem(LS_TOKEN); notice('Anahtar bu cihazdan silindi.'); }
};
document.addEventListener('click', e => {
  const go = e.target.closest('[data-tab-go]'); if (go) return tab(go.dataset.tabGo);
  const t = e.target.closest('nav [data-tab]'); if (t) return tab(t.dataset.tab);
  const el = e.target.closest('button[data-action]');
  if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el); }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.matches('select[data-action="supplierStatus"]')) { const s = db.suppliers.find(x => x.id === el.dataset.id); if (s) { s.status = el.value; saveDB(); } }
});
$('productForm').addEventListener('submit', submitProduct);
$('productForm').addEventListener('input', evaluate);
$('productForm').addEventListener('change', evaluate);
$('supplierForm').addEventListener('submit', submitSupplier);
$('photo').addEventListener('change', uploadPhoto);
$('importFile').addEventListener('change', previewImport);
$('restoreFile').addEventListener('change', restore);
$('beautyQuery').addEventListener('input', searchBeauty);
$('filterStage').addEventListener('change', () => renderProducts(S()));
$('filterDecision').addEventListener('change', () => renderProducts(S()));

buildForm();
clearForm();
(async () => { render(); await loadCloud(); render(); refreshRate(); })();
