import * as C from './calc.js';
import * as Q from './search.js';
import * as K from './stock.js';

// ---------------- Yardımcılar ----------------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(Number(v) || 0);
const usd = v => '$' + (Number(v) || 0).toFixed(2);
const int = v => Math.round(C.n(v));
const pct = v => '%' + (Number(v) * 100).toFixed(0);
const uid = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0, 10);
const dstr = d => { const t = new Date(d); return isNaN(t) ? '—' : t.toLocaleDateString('tr-TR'); };
const DAY = 864e5;
const LS_DB = 'trade_db', LS_TOKEN = 'panel_token';
const STATUSES = ['İletişim kurulmadı', 'Mesaj gönderildi', 'Fiyat listesi bekleniyor', 'Numune istendi', 'Görüşme yapıldı', 'Uygun tedarikçi', 'Uygun değil'];
const STYPES = { 'tr-toptanci': 'TR toptancı', 'cn-uretici': 'Çin üretici', 'cn-araci': 'Çin aracı', 'belirsiz': 'Belirsiz' };
const CHANNELS = { site: 'Kendi site / sosyal', pazaryeri: 'Pazaryeri', toptan: 'B2B toptan' };

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hide');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hide'), 2600);
}
/** Basit form penceresi. fields: [{id,label,type,value,attrs}] → değerler nesnesi ya da null. */
function ask(title, fields, okLabel = 'Kaydet') {
  return new Promise(resolve => {
    const dlg = $('dlg');
    $('dlgTitle').textContent = title; $('dlgOk').textContent = okLabel;
    $('dlgBody').innerHTML = fields.map(f => f.type === 'html' ? f.html : f.type === 'checkbox'
      ? '<div class="field check"><label><input type="checkbox" id="dlg_' + f.id + '"' + (f.value ? ' checked' : '') + '> ' + esc(f.label) + '</label></div>'
      : '<div class="field" style="margin-bottom:9px"><label for="dlg_' + f.id + '">' + esc(f.label) + '</label><input id="dlg_' + f.id + '" type="' + (f.type || 'text') + '" value="' + esc(f.value ?? '') + '" ' + (f.attrs || '') + '></div>').join('');
    const done = () => {
      dlg.removeEventListener('close', done);
      if (dlg.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const f of fields) if (f.type !== 'html') { const el = $('dlg_' + f.id); out[f.id] = f.type === 'checkbox' ? el.checked : el.value; }
      resolve(out);
    };
    dlg.addEventListener('close', done);
    dlg.returnValue = '';
    if (dlg.showModal) dlg.showModal(); else { resolve(null); }
  });
}
function readText(file) {
  if (file.text) return file.text();
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsText(file); });
}

// ---------------- Durum ----------------
function readLocal() { try { return JSON.parse(localStorage.getItem(LS_DB) || 'null'); } catch { return null; } }
let db = C.migrateDB(readLocal());
let fx = { rate: 0, source: '', updated: '' };
let etag = null, online = false, conflict = false, pendingImport = null, saving = Promise.resolve();
let current = 'dash';

const seed = [['Alas Ev Tekstil', 'Ev tekstili / organizer', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 493 20 21'], ['Clariss Toka Aksesuar', 'Saç aksesuarı / toka', 'Fatih, İstanbul', '+90 212 526 97 97'], ['Toksoy Kozmetik', 'Güzellik / nail art', 'Tahtakale, Fatih, İstanbul', '+90 212 520 51 53'], ['Dantelci Tekstil Aksesuarları', 'Tekstil aksesuarı', 'Fatih, İstanbul', '+90 507 646 89 08'], ['Taksesuar Toptan Bijuteri', 'Bijuteri / aksesuar', 'Fatih, İstanbul', '+90 532 130 96 49'], ['OCEAN KOZMETİK', 'Güzellik / salon malzemesi', 'Ümraniye, İstanbul', '+90 532 425 67 72'], ['Nuha Home', 'Ev gereçleri', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 35 06'], ['Hükümdar Toka Aksesuar', 'Toka / hediyelik', 'Fatih, İstanbul', '+90 542 156 21 39'], ['Tohana / Alemdar Hediyelik', 'Ev-yaşam / hediyelik', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 08 33'], ['Maciter Kozmetik', 'Kuaför / kozmetik', 'İSTOÇ, Bağcılar, İstanbul', '+90 212 659 26 86'], ['Damgacı Tekstil', 'Ev tekstili', 'Merter, İstanbul', '+90 212 558 26 94']];
function ensureIds() {
  if (!db.suppliers.length) db.suppliers = seed.map(x => ({ id: uid(), name: x[0], type: 'tr-toptanci', cat: x[1], address: x[2], phone: x[3], status: 'İletişim kurulmadı', notes: 'Fiyat, MOQ, fatura, numune ve toptan koşulları teyit edilmeli.' }));
  for (const k of ['products', 'suppliers', 'sales', 'movements', 'orders', 'searches']) for (const x of db[k]) if (!x.id) x.id = uid();
}
ensureIds();

function rate() { return db.settings.mode === 'manual' ? C.n(db.settings.rate) : (fx.rate || C.n(db.settings.rate)); }
const S = () => ({ freight: C.n(db.settings.freight), rate: rate() });
const prod = id => db.products.find(x => x.id === id);
const metrics = p => K.stockMetrics(db, p, db.settings);
const finalDecision = p => p.decision || C.suggest(p, S()).decision;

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
  if (r.status === 401) { notice('Panel anahtarı gerekli. Ayarlar → Panel anahtarı bölümüne gir.', 'warn'); throw Error('Yetki yok'); }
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
function saveDB() { localSave(); saving = saving.then(doSave, doSave); return saving; }
async function doSave() {
  if (!online || conflict) return;
  try {
    const r = await api('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json', 'If-Match': etag || '' }, body: JSON.stringify(db) });
    if (r.status === 409) {
      conflict = true;
      notice('Veri başka bir cihazda değişmiş. Değişikliğin bu cihazda duruyor ama buluta yazılmadı.', 'bad', [['Buluttaki sürümü yükle', 'reloadCloud'], ['Benimkini buluta yaz', 'forceSave']]);
      return;
    }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw Error(j.error || 'HTTP ' + r.status); }
    etag = (await r.json()).etag || etag;
  } catch (e) {
    if (e.message !== 'Yetki yok') notice('Bulut kaydı başarısız; yerel yedek tutuldu. ' + e.message, 'bad', [['Tekrar dene', 'retrySave']]);
  }
}
async function forceSave() {
  try {
    const j = await (await api('/api/data')).json();
    etag = j.etag || null; conflict = false;
    await saveDB();
    if (!conflict) notice('Bu cihazdaki veri buluta yazıldı.', 'ok');
  } catch (e) { notice('Kaydedilemedi: ' + e.message, 'bad'); }
}
async function commit(msg) { await saveDB(); render(); if (msg) toast(msg); }

// ---------------- Ortak parçalar ----------------
function decPill(p) {
  const d = finalDecision(p);
  const cls = { 'SATIN AL': 'satin', 'NUMUNE AL': 'numune', 'BEKLET': 'beklet', 'ELE': 'ele' }[d] || 'none';
  return '<span class="dec dec-' + cls + (p.decision ? '' : ' sugg') + '" title="' + (p.decision ? 'Senin kararın' : 'Panelin önerisi') + '">' + esc(d || '—') + '</span>';
}
const stPill = st => '<span class="st st-' + st + '">' + esc(K.STATE_LABEL[st] || st) + '</span>';
function photoUrl(path) { return '/api/photo?p=' + encodeURIComponent(path) + (token() ? '&t=' + encodeURIComponent(token()) : ''); }
const thumb = p => p.photoPath ? '<img class="thumb" alt="" loading="lazy" src="' + esc(photoUrl(p.photoPath)) + '">' : '';
const btn = (action, id, label, cls = 'secondary small') => '<button class="btn ' + cls + '" data-action="' + action + '" data-id="' + esc(id) + '">' + label + '</button>';
const soldTotal = id => db.sales.filter(s => s.productId === id).reduce((a, s) => a + C.n(s.qty), 0);
function productOptions(selected, { withEmpty = false } = {}) {
  const list = [...db.products].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  return (withEmpty ? '<option value="">Tüm ürünler</option>' : '') + list.map(p => '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + (p.sku ? ' · ' + esc(p.sku) : '') + ' (' + int(p.stock) + ')</option>').join('');
}

// ---------------- Render ----------------
function render() {
  const s = S();
  $('rateText').textContent = s.rate ? '1 USD = ' + s.rate.toFixed(4) + ' TRY' + (db.settings.mode === 'manual' ? ' · Manuel' : '') : 'Kur girilmedi';
  $('freightNote').textContent = db.settings.freight;
  const views = { dash: renderDash, search: renderSearch, funnel: renderFunnel, products: renderProducts, stock: renderStock, sales: renderSales, suppliers: renderSuppliers, settings: renderSettings };
  (views[current] || (() => {}))(s);
  $('supplierNames').innerHTML = db.suppliers.map(x => '<option value="' + esc(x.name) + '">').join('');
}

function renderDash(s) {
  const P = db.products;
  const stock = P.reduce((a, p) => a + C.n(p.stock), 0);
  const stockCost = P.reduce((a, p) => a + C.landed(p, s) * Math.max(0, C.n(p.stock)), 0);
  const potential = P.reduce((a, p) => { const b = C.best(C.channels(p, s)); return a + (b ? b.contrib : 0) * Math.max(0, C.n(p.stock)); }, 0);
  const open = db.orders.filter(o => o.status !== 'depoda');
  const openValue = open.reduce((a, o) => a + K.orderCost(o, s).total, 0);
  const crit = P.filter(p => ['kritik', 'tukendi'].includes(metrics(p).state) && (C.n(p.stock) > 0 || soldTotal(p.id) > 0));
  const stats = [['Mevcut stok', stock + ' adet', P.filter(p => C.n(p.stock) > 0).length + ' üründe'], ['Stoktaki sermaye', money(stockCost), 'Gelmiş maliyetle'], ['Stok satılırsa katkı', money(potential), 'En iyi kanal, normal senaryo'], ['Yoldaki sipariş', open.reduce((a, o) => a + C.n(o.qty), 0) + ' adet', money(openValue)],
    ['Kritik stok', crit.length + ' ürün', 'Sipariş noktasının altında'], ['Katalog', P.length + ' ürün', 'Tüm aşamalar'], ['Numune bekleyen', P.filter(p => finalDecision(p) === 'NUMUNE AL').length + ' ürün', 'Karar: NUMUNE AL'], ['Tedarikçi', db.suppliers.length + ' firma', db.suppliers.filter(x => x.verified).length + ' doğrulanmış']];
  $('stats').innerHTML = stats.map(x => '<div class="card"><div class="k">' + esc(x[0]) + '</div><div class="v">' + esc(x[1]) + '</div><div class="sub">' + esc(x[2]) + '</div></div>').join('');
  const alerts = [];
  for (const p of crit) { const m = metrics(p); alerts.push('<div class="alert">' + stPill(m.state) + ' <b>' + esc(p.name) + '</b>: ' + int(p.stock) + ' adet' + (m.daysLeft !== null ? ', yaklaşık ' + m.daysLeft + ' gün yeter' : '') + (m.incoming ? ', ' + m.incoming + ' yolda' : '') + (m.suggestQty ? '. Önerilen sipariş ' + m.suggestQty + ' adet.' : '.') + ' ' + btn('orderFor', p.id, 'Sipariş') + '</div>'); }
  for (const o of open.filter(o => o.eta && new Date(o.eta) < new Date(today()))) alerts.push('<div class="alert"><span class="st st-kritik">Gecikti</span> <b>' + esc(o.name) + '</b>: ' + int(o.qty) + ' adet, tahmini varış ' + dstr(o.eta) + ' geçti. ' + btn('receiveOrder', o.id, 'Depoya geldi') + '</div>');
  for (const p of P.filter(p => finalDecision(p) === 'NUMUNE AL' && (p.sampleStatus || 'yok') === 'yok').slice(0, 5)) alerts.push('<div class="alert"><span class="dec dec-numune">NUMUNE AL</span> <b>' + esc(p.name) + '</b>: numune henüz istenmedi. ' + btn('editProduct', p.id, 'Aç') + '</div>');
  $('alerts').innerHTML = alerts.join('') || 'Şu an dikkat isteyen bir şey yok.';
  $('dashOrders').innerHTML = open.sort((a, b) => String(a.eta).localeCompare(String(b.eta))).slice(0, 6).map(o => '<div class="alert"><b>' + esc(o.name) + '</b> · ' + int(o.qty) + ' adet · ' + esc(K.ORDER_STATUS[o.status] || o.status) + ' · varış ' + dstr(o.eta) + '</div>').join('') || 'Açık sipariş yok.';
  $('funnelStats').innerHTML = [1, 2, 3, 4].map(k => {
    const list = P.filter(p => C.n(p.stage) === k);
    const by = d => list.filter(p => finalDecision(p) === d).length;
    return '<div class="card"><div class="k">' + esc(C.STAGES[k].name) + '</div><div class="v">' + list.length + '</div><div class="sub">Hedef ' + esc(C.STAGES[k].target) + ' · Satın al ' + by('SATIN AL') + ' · Numune ' + by('NUMUNE AL') + ' · Beklet ' + by('BEKLET') + ' · Ele ' + by('ELE') + '</div></div>';
  }).join('');
  const t = salesTotals(30);
  $('salesStats').innerHTML = [['Satılan', t.qty + ' adet'], ['Ciro', money(t.revenue)], ['Katkı', money(t.profit)], ['İade oranı', t.sold ? pct(t.returned / t.sold) : '—']].map(x => '<div><div class="k">' + x[0] + '</div><div class="v" style="font-size:18px">' + esc(x[1]) + '</div></div>').join('');
  $('recentSales').innerHTML = db.sales.slice(-6).reverse().map(x => '<div class="alert"><b>' + esc(x.name) + '</b> · ' + (x.type === 'iade' ? '<span class="neg">iade</span> · ' : '') + int(Math.abs(x.qty)) + ' adet · ' + esc(x.channelLabel || '') + ' · ' + dstr(x.date) + ' · ' + money(x.revenue) + ' ciro · ' + money(x.profit) + ' katkı</div>').join('') || 'Henüz satış yok.';
}

function salesTotals(days, list = db.sales) {
  const since = days ? Date.now() - days * DAY : 0;
  const rows = list.filter(x => new Date(x.date).getTime() >= since);
  const sold = rows.filter(x => x.type !== 'iade').reduce((a, x) => a + C.n(x.qty), 0);
  const returned = rows.filter(x => x.type === 'iade').reduce((a, x) => a - C.n(x.qty), 0);
  return { rows, sold, returned, qty: sold - returned, revenue: rows.reduce((a, x) => a + C.n(x.revenue), 0), profit: rows.reduce((a, x) => a + C.n(x.profit), 0) };
}

// ----- Ürün ara -----
function filters() {
  const v = id => $(id).value;
  return { cats: v('fCat') ? [v('fCat')] : [], stages: v('fStage') ? [v('fStage')] : [], decisions: v('fDecision') ? [v('fDecision')] : [], stock: v('fStock'),
    scoreMin: v('fScore'), marginMin: v('fMargin'), contribMin: v('fContrib'), landedMax: v('fLanded'), weightMax: v('fWeight'), sample: v('fSample'), verified: $('fVerified').checked, sort: v('fSort'), dir: v('fDir') };
}
function renderSearch(s) {
  const cats = [...new Set([...C.CATEGORIES, ...db.products.map(p => p.cat).filter(Boolean)])];
  const sel = $('fCat').value;
  $('fCat').innerHTML = '<option value="">Tümü</option>' + cats.map(c => '<option' + (c === sel ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
  const res = Q.searchCatalog(db.products, $('qCatalog').value, filters(), s, { decisionOf: finalDecision, stockState: p => metrics(p).state });
  $('catalogCount').textContent = db.products.length ? res.length + ' / ' + db.products.length + ' ürün' : 'Katalog boş. Aşağıdan pazarda arayıp huniye ekleyebilir ya da İçe aktar sekmesinden araştırma dosyasını yükleyebilirsin.';
  $('catalogResults').innerHTML = res.slice(0, 60).map(r => {
    const p = r.p;
    return '<div class="rcard"><div class="top">' + thumb(p) + '<div style="flex:1;min-width:0"><h3>' + esc(p.name) + '</h3><div class="mini">' + esc(p.cat || '') + ' · Aşama ' + int(p.stage) + (p.sku ? ' · ' + esc(p.sku) : '') + '</div></div>' + decPill(p) + '</div>' +
      '<div class="kv"><div>Puan<b>' + r.score + '</b></div><div>Gelmiş<b>' + money(r.landed) + '</b></div><div>Katkı<b class="' + (r.best && r.best.contrib >= 0 ? 'good' : 'bad') + '">' + (r.best ? money(r.best.contrib) : '—') + '</b></div><div>Stok<b>' + int(p.stock) + '</b></div></div>' +
      '<div class="row"><div>' + (C.n(p.stock) > 0 || soldTotal(p.id) ? stPill(r.stockState) : '') + '</div><div class="actions">' + btn('editProduct', p.id, 'Aç') + btn('searchProduct', p.id, 'Pazarda ara') + btn('orderFor', p.id, 'Sipariş') + '</div></div></div>';
  }).join('') + (res.length > 60 ? '<div class="sub">İlk 60 sonuç gösteriliyor; filtreyi daralt.</div>' : '');
  renderMarket();
  renderSaved();
}
function renderMarket() {
  const groups = Q.searchLinks({ tr: $('qTr').value, en: $('qEn').value, zh: $('qZh').value, min: C.n($('qMin').value), max: C.n($('qMax').value) });
  $('marketLinks').innerHTML = groups.map(g => '<div class="linkgroup"><h4>' + esc(g.title) + '</h4><div class="links">' + g.links.map(([label, url]) => '<a target="_blank" rel="noopener noreferrer" href="' + esc(url) + '">' + esc(label) + ' ↗</a>').join('') + '</div></div>').join('');
  const q = quickCalc();
  $('quickResult').innerHTML = q || 'Çin fiyatı, ağırlık ve satış fiyatı gir. Satış giderleri Ayarlar\'daki varsayılanlardan gelir.';
}
function quickCalc() {
  const s = S(), china = C.n($('hChina').value), weight = C.n($('hWeight').value), price = C.n($('hPrice').value), mp = C.n($('hMp').value);
  if (!(weight > 0 && price > 0) || !s.rate) return '';
  const r = Q.quick({ china, weight, price, mpPrice: mp }, db.settings.saleDefaults, s);
  const rows = r.channels.filter(c => c.key !== 'toptan').map(c => '<tr><td>' + esc(c.label) + '</td><td>' + money(c.price) + '</td><td class="' + (c.contrib >= 0 ? 'good' : 'bad') + '">' + money(c.contrib) + '</td><td>' + pct(c.margin) + '</td><td>' + money(c.breakEven) + '</td></tr>').join('');
  const verdict = !r.channels.some(c => c.contrib > 0) ? '<b class="bad">Bu fiyatlarla hiçbir kanalda kâr kalmıyor.</b>' : r.worst && r.worst.contrib > 0 ? '<b class="good">Kötümser senaryoda da kâr var: huniye eklemeye değer.</b>' : '<b>Normalde kâr var ama kötümser senaryoda zarar: fiyat ve alışı doğrula.</b>';
  return '<p>Gelmiş maliyet <b>' + money(r.landed) + '</b> (kilo payı ' + money(weight / 1000 * s.freight * s.rate) + '). ' + verdict + '</p><div class="tablewrap"><table class="evtable"><thead><tr><th>Kanal</th><th>Fiyat</th><th>Katkı</th><th>Marj</th><th>Başabaş</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function renderSaved() {
  const list = [...db.searches].reverse();
  $('savedCount').textContent = list.length ? '(' + list.length + ')' : '';
  $('savedSearches').innerHTML = list.map(x => '<div class="alert"><b>' + esc(x.tr || x.en) + '</b> · ' + dstr(x.date) + (x.china ? ' · ' + usd(x.china) + ', ' + int(x.weight) + ' g, ' + money(x.price) : '') + (x.note ? '<div class="mini">' + esc(x.note) + '</div>' : '') + '<div class="actions" style="margin-top:4px">' + btn('loadSearch', x.id, 'Aç') + btn('deleteSearch', x.id, 'Sil', 'danger small') + '</div></div>').join('') || 'Kayıtlı arama yok.';
}
function setMarket(tr, en, zh) {
  $('qTr').value = tr || '';
  const t = Q.translate(tr || '');
  $('qEn').value = en || t.en; $('qZh').value = zh || t.zh;
  $('qEn').dataset.manual = en ? '1' : ''; $('qZh').dataset.manual = zh ? '1' : '';
  $('qUnknown').textContent = t.unknown.length && !zh ? 'Çince karşılığı bulunamayan kelimeler: ' + t.unknown.join(', ') + '. Çince alanını elle düzeltebilirsin.' : '';
}
async function addFromSearch() {
  const name = $('qTr').value.trim();
  if (!name) return toast('Önce Türkçe ürün adını yaz.');
  const ex = db.products.find(p => Q.norm(p.name) === Q.norm(name));
  if (ex && !confirm('"' + ex.name + '" zaten katalogda. Yine de yeni kayıt açılsın mı?')) return;
  const price = C.n($('hPrice').value), mp = C.n($('hMp').value);
  const p = C.migrateProduct({ id: uid(), name, stage: 1, stock: 0, ratings: {}, kwEn: $('qEn').value.trim(), kwZh: $('qZh').value.trim(), source: 'Pazar araması', researchDate: today(), updatedAt: new Date().toISOString(), ...db.settings.saleDefaults });
  if (C.n($('hChina').value)) p.china = C.n($('hChina').value);
  if (C.n($('hWeight').value)) p.weight = C.n($('hWeight').value);
  if (price) { p.price = price; p.mpPrice = mp || price; }
  if (C.n($('qMin').value)) p.trPriceLow = C.n($('qMin').value);
  if (C.n($('qMax').value)) p.trPriceHigh = C.n($('qMax').value);
  db.products.push(p);
  await commit('"' + name + '" huniye eklendi (Aşama 1).');
}
async function saveSearch() {
  const tr = $('qTr').value.trim(); if (!tr && !$('qEn').value.trim()) return toast('Önce bir arama yaz.');
  const v = await ask('Aramayı kaydet', [{ id: 'note', label: 'Not (isteğe bağlı)', value: '' }]);
  if (!v) return;
  db.searches.push({ id: uid(), tr, en: $('qEn').value.trim(), zh: $('qZh').value.trim(), min: C.n($('qMin').value), max: C.n($('qMax').value), china: C.n($('hChina').value), weight: C.n($('hWeight').value), price: C.n($('hPrice').value), mp: C.n($('hMp').value), note: v.note.slice(0, 300), date: new Date().toISOString() });
  await commit('Arama kaydedildi.');
}
function loadSearch(id) {
  const x = db.searches.find(y => y.id === id); if (!x) return;
  setMarket(x.tr, x.en, x.zh);
  $('qMin').value = x.min || ''; $('qMax').value = x.max || ''; $('hChina').value = x.china || ''; $('hWeight').value = x.weight || ''; $('hPrice').value = x.price || ''; $('hMp').value = x.mp || '';
  renderMarket(); $('qTr').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function searchProduct(id) {
  const p = prod(id); if (!p) return;
  tab('search'); setMarket(p.name, p.kwEn, p.kwZh);
  $('hChina').value = p.china || ''; $('hWeight').value = p.weight || ''; $('hPrice').value = p.price || ''; $('hMp').value = p.mpPrice || '';
  renderMarket(); $('qTr').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ----- Huni ve ürünler -----
function renderFunnel(s) {
  $('stageCols').innerHTML = [1, 2, 3, 4].map(k => {
    const list = db.products.filter(p => C.n(p.stage) === k).map(p => ({ p, sc: C.score(p, s).total })).sort((a, b) => b.sc - a.sc);
    const cards = list.map(({ p, sc }) => {
      const b = C.best(C.channels(p, s));
      return '<div class="pcard"><b>' + esc(p.name) + '</b><div class="mini">' + esc(p.cat || '') + ' · ' + sc + '/100 · ' + (b ? 'katkı ' + money(b.contrib) : 'fiyat eksik') + '</div><div class="row" style="margin-top:6px">' + decPill(p) +
        '<div class="actions">' + (k > 1 ? '<button class="btn secondary small" data-action="stageDown" data-id="' + esc(p.id) + '" aria-label="Önceki aşama">◀</button>' : '') + btn('editProduct', p.id, 'Aç') +
        (k < 4 ? '<button class="btn secondary small" data-action="stageUp" data-id="' + esc(p.id) + '" aria-label="Sonraki aşama">▶</button>' : '') + '</div></div></div>';
    }).join('') || '<div class="empty">Boş</div>';
    return '<div class="stagecol"><h3>' + esc(C.STAGES[k].name) + ' (' + list.length + ')</h3><div class="target">Hedef: ' + esc(C.STAGES[k].target) + '</div>' + cards + '</div>';
  }).join('');
}
function renderProducts(s) {
  const list = db.products;
  $('productRows').innerHTML = list.map(p => {
    const b = C.best(C.channels(p, s));
    return '<tr><td>' + thumb(p) + '<b>' + esc(p.name) + '</b><div class="sub">' + esc(p.cat || '') + (p.sku ? ' · ' + esc(p.sku) : '') + (p.researchDate ? ' · ' + esc(p.researchDate) : '') + '</div></td><td>' + int(p.stage) + '</td><td>' + C.score(p, s).total + '</td><td>' + decPill(p) + '</td><td>' + usd(p.china) + '</td><td>' + int(p.weight) + ' g</td><td>' + money(C.landed(p, s)) + '</td><td class="' + (b && b.contrib >= 0 ? 'good' : 'bad') + '">' + (b ? money(b.contrib) + '<div class="mini">' + esc(b.label) + '</div>' : '—') + '</td><td>' + int(p.stock) + '</td><td>' + soldTotal(p.id) +
      '</td><td><div class="actions">' + btn('editProduct', p.id, 'Düzenle') + btn('saleFor', p.id, 'Satış') + btn('deleteProduct', p.id, 'Sil', 'danger small') + '</div></td></tr>';
  }).join('');
  $('productEmpty').classList.toggle('hide', list.length > 0);
}

// ----- Stok -----
function renderStock(s) {
  const P = db.products;
  const f = $('stockFilter').value, q = Q.norm($('stockQuery').value);
  const rows = P.map(p => ({ p, m: metrics(p) })).filter(({ p, m }) => {
    if (q && !Q.norm(p.name + ' ' + (p.sku || '') + ' ' + (p.location || '')).includes(q)) return false;
    if (f === 'all') return true;
    if (f === 'kritik') return ['kritik', 'tukendi'].includes(m.state) && (C.n(p.stock) > 0 || soldTotal(p.id) > 0 || m.incoming > 0);
    if (f) return m.state === f;
    return C.n(p.stock) !== 0 || m.incoming > 0 || db.movements.some(x => x.productId === p.id);
  }).sort((a, b) => ['tukendi', 'kritik', 'normal', 'hareketsiz', 'fazla'].indexOf(a.m.state) - ['tukendi', 'kritik', 'normal', 'hareketsiz', 'fazla'].indexOf(b.m.state));
  $('stockRows').innerHTML = rows.map(({ p, m }) => '<tr><td><b>' + esc(p.name) + '</b><div class="sub">' + esc([p.sku, p.location].filter(Boolean).join(' · ')) + '</div></td><td>' + int(p.stock) + '</td><td>' + (m.incoming || '—') + '</td><td>' + m.sold30 + '</td><td>' + (m.daysLeft ?? '—') + '</td><td>' + (m.threshold || '—') + '</td><td>' + stPill(m.state) + (m.suggestQty ? '<div class="mini">Öneri: ' + m.suggestQty + ' adet</div>' : '') + '</td><td>' + money(C.landed(p, s) * Math.max(0, C.n(p.stock))) + '</td><td><div class="actions">' + btn('moveFor', p.id, 'Hareket') + btn('orderFor', p.id, 'Sipariş') + btn('saleFor', p.id, 'Satış') + '</div></td></tr>').join('');
  $('stockEmpty').classList.toggle('hide', rows.length > 0);
  const open = db.orders.filter(o => o.status !== 'depoda');
  const crit = P.filter(p => ['kritik', 'tukendi'].includes(metrics(p).state) && (C.n(p.stock) > 0 || soldTotal(p.id) > 0));
  $('stockStats').innerHTML = [['Toplam stok', P.reduce((a, p) => a + Math.max(0, C.n(p.stock)), 0) + ' adet'], ['Stok değeri', money(P.reduce((a, p) => a + C.landed(p, s) * Math.max(0, C.n(p.stock)), 0))], ['Kritik / tükenen', crit.length + ' ürün'], ['Yoldaki sipariş', open.reduce((a, o) => a + C.n(o.qty), 0) + ' adet · ' + money(open.reduce((a, o) => a + K.orderCost(o, s).total, 0))]]
    .map(x => '<div class="card"><div class="k">' + esc(x[0]) + '</div><div class="v">' + esc(x[1]) + '</div></div>').join('');
  for (const id of ['mProduct', 'oProduct']) { const v = $(id).value; $(id).innerHTML = productOptions(v); }
  const mf = $('moveFilter').value; $('moveFilter').innerHTML = productOptions(mf, { withEmpty: true });
  const orders = [...db.orders].sort((a, b) => (a.status === 'depoda') - (b.status === 'depoda') || String(b.orderDate).localeCompare(String(a.orderDate)));
  $('orderRows').innerHTML = orders.map(o => {
    const c = o.status === 'depoda' ? { total: o.landedTotal, unit: o.landedUnit } : K.orderCost(o, s);
    const late = o.status !== 'depoda' && o.eta && new Date(o.eta) < new Date(today());
    return '<tr class="' + (o.status === 'depoda' ? 'muted-row' : '') + '"><td><b>' + esc(o.name) + '</b>' + (o.note ? '<div class="mini">' + esc(o.note) + '</div>' : '') + '</td><td>' + esc(o.supplier || '—') + '</td><td>' + int(o.receivedQty ?? o.qty) + '</td><td>' + money(c.total) + '<div class="mini">' + money(c.unit) + '/adet</div></td><td>' + dstr(o.orderDate) + '</td><td>' + (o.status === 'depoda' ? dstr(o.receivedDate) : dstr(o.eta) + (late ? ' <span class="st st-kritik">gecikti</span>' : '')) + '</td><td>' +
      (o.status === 'depoda' ? stPill('normal').replace('Normal', 'Depoda') : '<select data-action="orderStatus" data-id="' + esc(o.id) + '">' + ['taslak', 'verildi', 'uretimde', 'yolda'].map(k => '<option value="' + k + '"' + (o.status === k ? ' selected' : '') + '>' + esc(K.ORDER_STATUS[k]) + '</option>').join('') + '</select>') +
      '</td><td><div class="actions">' + (o.status !== 'depoda' ? btn('receiveOrder', o.id, 'Depoya geldi', 'small') + btn('deleteOrder', o.id, 'Sil', 'danger small') : '') + '</div></td></tr>';
  }).join('');
  $('orderEmpty').classList.toggle('hide', orders.length > 0);
  const moves = db.movements.filter(m => !$('moveFilter').value || m.productId === $('moveFilter').value).slice(-150).reverse();
  $('moveRows').innerHTML = moves.map(m => '<tr><td>' + dstr(m.date) + '</td><td>' + esc(m.name) + '</td><td>' + esc(K.MOVE_TYPES[m.type] || m.type) + '</td><td class="' + (m.qty < 0 ? 'bad' : 'good') + '">' + (m.qty > 0 ? '+' : '') + int(m.qty) + '</td><td>' + int(m.after) + '</td><td>' + esc(m.note || '') + '</td></tr>').join('');
  $('moveEmpty').classList.toggle('hide', moves.length > 0);
  orderPreview();
}
function orderPreview() {
  const p = prod($('oProduct').value);
  if (!p) { $('orderCost').textContent = ''; return; }
  const qty = C.n($('oQty').value), unit = C.n($('oUnit').value) || C.n(p.china), kg = C.n($('oKg').value) || C.n(p.weight) * qty / 1000;
  if (!qty) { $('orderCost').textContent = 'MOQ: ' + (p.moq || '—') + ' · son Çin fiyatı ' + usd(p.china); return; }
  const c = K.orderCost({ qty, unitUsd: unit, totalKg: kg }, S());
  $('orderCost').textContent = 'Tahmini depoya teslim maliyet ' + money(c.total) + ' (' + money(c.unit) + '/adet) · ' + kg.toFixed(2) + ' kg × ' + db.settings.freight + ' $' + (p.moq && qty < p.moq ? ' · Uyarı: MOQ ' + p.moq + ' adet' : '');
}
async function submitMove(e) {
  e.preventDefault();
  const p = prod($('mProduct').value); if (!p) return toast('Ürün seç.');
  const type = $('mType').value, q = Math.trunc(C.n($('mQty').value));
  const date = $('mDate').value ? new Date($('mDate').value).toISOString() : undefined;
  if (type === 'duzeltme') { if (q < 0) return toast('Sayılan adet negatif olamaz.'); K.setStock(db, p, q, uid, $('mNote').value || 'Sayım'); }
  else { if (!(q > 0)) return toast('Adet 0\'dan büyük olmalı.'); K.addMovement(db, p, type, type === 'fire' ? -q : q, { note: $('mNote').value, date }, uid); }
  $('moveForm').reset(); $('mProduct').value = p.id;
  await commit('Stok hareketi kaydedildi.');
}
async function submitOrder(e) {
  e.preventDefault();
  const p = prod($('oProduct').value); if (!p) return toast('Ürün seç.');
  try {
    K.createOrder(db, p, { qty: $('oQty').value, unitUsd: $('oUnit').value, totalKg: $('oKg').value, supplier: $('oSupplier').value.trim(), orderDate: $('oDate').value, eta: $('oEta').value, status: $('oStatus').value, note: $('oNote').value }, db.settings, uid);
    $('orderForm').reset(); $('oStatus').value = 'verildi';
    await commit('Sipariş kaydedildi.');
  } catch (err) { toast(err.message); }
}
async function receiveOrder(id) {
  const o = db.orders.find(x => x.id === id); if (!o) return;
  const p = prod(o.productId);
  const v = await ask('Depoya geldi: ' + o.name, [{ id: 'qty', label: 'Gelen adet', type: 'number', value: o.qty, attrs: 'min="1"' }, { id: 'date', label: 'Geliş tarihi', type: 'date', value: today() }, { id: 'upd', label: 'Ürünün Çin fiyatını ve ağırlığını bu siparişe göre güncelle', type: 'checkbox', value: true }]);
  if (!v) return;
  try { K.receiveOrder(db, o, p, { receivedQty: v.qty, date: v.date, updateProduct: v.upd }, S(), uid); await commit(int(v.qty) + ' adet stoğa girdi.'); } catch (err) { toast(err.message); }
}
function orderFor(id) {
  const p = prod(id); if (!p) return;
  tab('stock'); $('oProduct').value = id; $('oUnit').value = p.china || ''; $('oSupplier').value = p.supplier || '';
  const m = metrics(p); $('oQty').value = m.suggestQty || p.moq || '';
  $('oDate').value = today(); $('oEta').value = new Date(Date.now() + C.n(db.settings.leadTimeDays) * DAY).toISOString().slice(0, 10); $('oStatus').value = 'verildi';
  orderPreview(); $('orderForm').scrollIntoView({ behavior: 'smooth' });
}
function moveFor(id) { tab('stock'); $('mProduct').value = id; $('mDate').value = today(); $('moveForm').scrollIntoView({ behavior: 'smooth' }); $('mQty').focus(); }

// ----- Satışlar -----
function channelPrice(p, ch) { return ch === 'pazaryeri' ? (p.mpPrice || p.price) : ch === 'toptan' ? (p.wholesalePrice || '') : (p.price || p.mpPrice); }
function renderSales(s) {
  const v = $('sProduct').value; $('sProduct').innerHTML = productOptions(v);
  salePreview();
  const t = salesTotals(30);
  $('saleStats').innerHTML = [['30 gün satılan', t.qty + ' adet'], ['30 gün ciro', money(t.revenue)], ['30 gün katkı', money(t.profit)], ['İade oranı', t.sold ? pct(t.returned / t.sold) : '—']].map(x => '<div class="card"><div class="k">' + x[0] + '</div><div class="v">' + esc(x[1]) + '</div></div>').join('');
  $('channelRows').innerHTML = Object.entries(CHANNELS).map(([k, label]) => { const r = salesTotals(30, db.sales.filter(x => x.channel === k)); return '<tr><td>' + esc(label) + '</td><td>' + r.qty + '</td><td>' + money(r.revenue) + '</td><td class="' + (r.profit >= 0 ? 'good' : 'bad') + '">' + money(r.profit) + '</td><td>' + (r.revenue > 0 ? pct(r.profit / r.revenue) : '—') + '</td></tr>'; }).join('');
  const days = C.n($('saleRange').value);
  const rows = salesTotals(days).rows.slice().reverse().slice(0, 300);
  $('saleRows').innerHTML = rows.map(x => {
    const returned = db.sales.filter(y => y.type === 'iade' && y.ref === x.id).reduce((a, y) => a - C.n(y.qty), 0);
    return '<tr class="' + (x.type === 'iade' ? 'muted-row' : '') + '"><td>' + dstr(x.date) + '</td><td>' + esc(x.name) + (x.note ? '<div class="mini">' + esc(x.note) + '</div>' : '') + '</td><td>' + esc(x.channelLabel || '') + (x.type === 'iade' ? ' · <span class="neg">iade</span>' : '') + '</td><td>' + int(x.qty) + (returned ? '<div class="mini">' + returned + ' iade</div>' : '') + '</td><td>' + money(x.price) + '</td><td>' + money(x.revenue) + '</td><td class="' + (C.n(x.profit) >= 0 ? 'good' : 'bad') + '">' + money(x.profit) + '</td><td><div class="actions">' +
      (x.type !== 'iade' && returned < C.n(x.qty) ? btn('returnSale', x.id, 'İade') : '') + btn('deleteSale', x.id, 'Sil', 'danger small') + '</div></td></tr>';
  }).join('');
  $('saleEmpty').classList.toggle('hide', rows.length > 0);
}
function salePreview() {
  const p = prod($('sProduct').value); if (!p) { $('salePreview').textContent = ''; return; }
  const ch = $('sChannel').value;
  if (!$('sPrice').value || $('sPrice').dataset.auto === '1') { $('sPrice').value = channelPrice(p, ch) || ''; $('sPrice').dataset.auto = '1'; }
  const price = C.n($('sPrice').value), q = C.n($('sQty').value) || 1;
  if (!price) { $('salePreview').textContent = 'Stok: ' + int(p.stock) + ' adet. Satış fiyatı gir.'; return; }
  const c = C.channels({ ...p, price, mpPrice: price, wholesalePrice: price }, S()).find(x => x.key === ch);
  const unit = price - c.cost - c.fixed - price * c.pct;
  $('salePreview').innerHTML = 'Stok: ' + int(p.stock) + ' adet · adet başı katkı <b class="' + (unit >= 0 ? 'good' : 'bad') + '">' + money(unit) + '</b> · toplam ' + money(unit * q);
}
async function submitSale(e) {
  e.preventDefault();
  const p = prod($('sProduct').value); if (!p) return toast('Ürün seç.');
  try {
    K.recordSale(db, p, { channelKey: $('sChannel').value, qty: $('sQty').value, price: $('sPrice').value, date: $('sDate').value ? new Date($('sDate').value).toISOString() : undefined, note: $('sNote').value }, S(), uid);
    $('sQty').value = 1; $('sNote').value = ''; $('sPrice').dataset.auto = '1'; $('sPrice').value = '';
    await commit('Satış kaydedildi.');
  } catch (err) { toast(err.message); }
}
async function returnSale(id) {
  const sale = db.sales.find(x => x.id === id); if (!sale) return;
  const v = await ask('İade: ' + sale.name, [{ id: 'qty', label: 'İade adedi', type: 'number', value: 1, attrs: 'min="1"' }, { id: 'refund', label: 'İade edilen tutar (₺, boşsa satış fiyatı × adet)', type: 'number', value: '' }, { id: 'extra', label: 'İade kargo / ek maliyet (₺)', type: 'number', value: '' }, { id: 'restock', label: 'Ürün satılabilir, stoğa geri koy', type: 'checkbox', value: true }]);
  if (!v) return;
  try { K.recordReturn(db, sale, prod(sale.productId), { qty: v.qty, refund: v.refund, extraCost: v.extra, restock: v.restock }, uid); await commit('İade kaydedildi.'); } catch (err) { toast(err.message); }
}
async function deleteSale(id) {
  const x = db.sales.find(y => y.id === id); if (!x) return;
  if (db.sales.some(y => y.ref === id)) return toast('Bu satışın iadesi var; önce iade kaydını sil.');
  if (!confirm('Bu kayıt silinsin mi? Stok etkisi geri alınır.')) return;
  const p = prod(x.productId);
  const stockEffect = x.type === 'iade' ? (x.restock ? -Math.abs(x.qty) : 0) : Math.abs(x.qty);
  if (p && stockEffect) K.addMovement(db, p, 'duzeltme', stockEffect, { note: 'Kayıt silindi: ' + (x.type === 'iade' ? 'iade' : 'satış') }, uid);
  db.sales = db.sales.filter(y => y.id !== id);
  await commit('Kayıt silindi.');
}
function saleFor(id) { tab('sales'); $('sProduct').value = id; $('sPrice').dataset.auto = '1'; $('sPrice').value = ''; $('sDate').value = today(); salePreview(); $('saleForm').scrollIntoView({ behavior: 'smooth' }); }

// ----- Tedarikçiler -----
function renderSuppliers() {
  const q = Q.norm($('supplierQuery').value);
  const list = db.suppliers.filter(s => !q || Q.norm([s.name, s.cat, s.address, s.platform, s.notes].join(' ')).includes(q));
  $('supplierRows').innerHTML = list.map(s => '<tr><td><b>' + esc(s.name) + '</b>' + (s.verified ? ' <span class="pill">doğrulandı</span>' : '') + '</td><td>' + esc(STYPES[s.type] || '—') + '</td><td>' + esc(s.cat || '') + '</td><td>' + esc([s.address, s.platform].filter(Boolean).join(' · ')) + '</td><td>' + (s.phone ? '<a href="tel:' + esc(String(s.phone).replace(/[^\d+]/g, '')) + '">' + esc(s.phone) + '</a>' : '—') +
    '</td><td><select data-action="supplierStatus" data-id="' + esc(s.id) + '">' + STATUSES.map(v => '<option' + (s.status === v ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select></td><td>' + btn('editSupplier', s.id, 'Düzenle') + '</td></tr>').join('');
}
const SUP = { sname: 'name', stype: 'type', scat: 'cat', saddress: 'address', splatform: 'platform', sphone: 'phone', sweb: 'web', smoq: 'moq', sstatus: 'status', snotes: 'notes' };
function editSupplier(id) {
  const s = db.suppliers.find(x => x.id === id); if (!s) return;
  $('sid').value = id;
  for (const [a, b] of Object.entries(SUP)) $(a).value = s[b] || (a === 'stype' ? 'belirsiz' : a === 'sstatus' ? STATUSES[0] : '');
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
  $('supplierForm').reset(); $('sid').value = '';
  await commit('Tedarikçi kaydedildi.');
}

// ----- Ayarlar -----
const SET_FIELDS = ['leadTimeDays', 'safetyDays', 'overstockDays'];
const DEF_FIELDS = { dPaymentFee: 'paymentFee', dCac: 'cac', dShip: 'ship', dPack: 'pack', dMpCommission: 'mpCommission', dMpShip: 'mpShip', dReturnRate: 'returnRate' };
function renderSettings() {
  $('rateSource').textContent = 'Kur kaynağı: ' + (fx.source || 'kayıtlı/manuel') + ' · Güncelleme: ' + (fx.updated || 'bilinmiyor');
  $('freight').value = db.settings.freight; $('manualRate').value = db.settings.rate || ''; $('rateMode').value = db.settings.mode;
  for (const k of SET_FIELDS) $(k).value = db.settings[k];
  for (const [id, k] of Object.entries(DEF_FIELDS)) $(id).value = db.settings.saleDefaults[k];
}
async function saveSettings() {
  db.settings.freight = C.n($('freight').value) || 16;
  db.settings.rate = C.n($('manualRate').value);
  db.settings.mode = $('rateMode').value;
  for (const k of SET_FIELDS) db.settings[k] = C.n($(k).value);
  for (const [id, k] of Object.entries(DEF_FIELDS)) db.settings.saleDefaults[k] = C.n($(id).value);
  await commit('Ayarlar kaydedildi.');
}

// ---------------- Ürün kartı ----------------
const NUM_FIELDS = ['china', 'weight', 'price', 'paymentFee', 'cac', 'ship', 'mpPrice', 'mpCommission', 'mpShip', 'wholesalePrice', 'pack', 'returnRate', 'moq', 'supplierCount', 'trPriceLow', 'trPriceHigh', 'localWholesale', 'competitors', 'reviews', 'variants', 'minStock'];
const TEXT_FIELDS = ['sku', 'origin', 'source', 'researchDate', 'kwEn', 'kwZh', 'supplier', 'sampleStatus', 'compliance', 'location', 'decision', 'decisionNote', 'notes', 'photoPath'];

function buildForm() {
  $('pcat').innerHTML = C.CATEGORIES.map(c => '<option>' + esc(c) + '</option>').join('');
  $('ratingInputs').innerHTML = C.CRITERIA.map(c => '<label for="r_' + c.key + '">' + esc(c.label) + ' <span class="mini">(' + c.weight + ' puan)</span></label>' +
    (c.auto ? '<span class="auto" id="r_' + c.key + '">–</span>' : '<select id="r_' + c.key + '"><option value="">–</option>' + [0, 1, 2, 3, 4, 5].map(v => '<option>' + v + '</option>').join('') + '</select>')).join('');
}
function readForm() {
  const p = { id: $('pid').value || uid(), name: $('pname').value.trim(), cat: $('pcat').value, stage: C.n($('stage').value) || 1 };
  for (const k of NUM_FIELDS) { const v = $(k).value; if (v !== '') p[k] = C.n(v); }
  for (const k of TEXT_FIELDS) { const v = $(k).value.trim(); if (v !== '') p[k] = v; }
  p.supplierVerified = $('supplierVerified').checked;
  p.ratings = {};
  for (const c of C.CRITERIA) if (!c.auto && $('r_' + c.key).value !== '') p.ratings[c.key] = C.n($('r_' + c.key).value);
  p.decisionManual = !!p.decision;
  return p;
}
function clearForm() {
  $('productForm').reset(); $('pid').value = ''; $('photoPath').value = '';
  $('photoState').textContent = 'Fotoğraf yok.'; $('formTitle').textContent = 'Yeni ürün';
  $('researchDate').value = today(); $('stock').value = 0; $('productHistory').innerHTML = '';
  evaluate();
}
function newProduct() { tab('add'); clearForm(); fillDefaults(); }
function fillDefaults() {
  const d = db.settings.saleDefaults;
  for (const k of Object.keys(d)) if ($(k) && $(k).value === '') $(k).value = d[k];
  evaluate();
}
function editProduct(id) {
  const p = prod(id); if (!p) return;
  tab('add'); clearForm();
  $('pid').value = id; $('formTitle').textContent = 'Ürünü düzenle';
  $('pname').value = p.name || '';
  if (p.cat && !C.CATEGORIES.includes(p.cat)) $('pcat').insertAdjacentHTML('beforeend', '<option>' + esc(p.cat) + '</option>');
  $('pcat').value = p.cat || 'Diğer'; $('stage').value = String(p.stage || 1);
  for (const k of [...NUM_FIELDS, ...TEXT_FIELDS]) $(k).value = p[k] ?? '';
  $('stock').value = int(p.stock);
  $('supplierVerified').checked = !!p.supplierVerified;
  for (const c of C.CRITERIA) if (!c.auto) $('r_' + c.key).value = p.ratings?.[c.key] ?? '';
  $('photoState').innerHTML = p.photoPath ? '<img class="thumb" alt="" src="' + esc(photoUrl(p.photoPath)) + '"> Kayıtlı fotoğraf' : 'Fotoğraf yok.';
  if (p.importedScore) $('photoState').insertAdjacentHTML('beforeend', '<br>Araştırma raporundaki puan: ' + esc(p.importedScore));
  evaluate(); showHistory(p);
}
function showHistory(p) {
  const s = S(), m = metrics(p);
  const moves = db.movements.filter(x => x.productId === p.id).slice(-8).reverse();
  const orders = db.orders.filter(x => x.productId === p.id).slice(-5).reverse();
  const sales = salesTotals(0, db.sales.filter(x => x.productId === p.id));
  $('productHistory').innerHTML = '<h3 class="section" style="font-size:13px;margin-top:14px">Stok ve satış geçmişi</h3><p class="sub">' + stPill(m.state) + ' Stok ' + int(p.stock) + ' · yolda ' + m.incoming + ' · 30 günde ' + m.sold30 + ' satış · toplam ' + sales.qty + ' adet, ' + money(sales.revenue) + ' ciro, ' + money(sales.profit) + ' katkı' + (p.lastLandedUnit ? ' · son gerçek gelmiş maliyet ' + money(p.lastLandedUnit) + '/adet (tahmini ' + money(C.landed(p, s)) + ')' : '') + '</p>' +
    (moves.length ? '<div class="tablewrap"><table class="evtable"><tbody>' + moves.map(x => '<tr><td>' + dstr(x.date) + '</td><td>' + esc(K.MOVE_TYPES[x.type] || x.type) + '</td><td class="' + (x.qty < 0 ? 'bad' : 'good') + '">' + (x.qty > 0 ? '+' : '') + int(x.qty) + '</td><td>' + esc(x.note || '') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
    (orders.length ? '<p class="sub">Siparişler: ' + orders.map(o => int(o.qty) + ' adet · ' + esc(K.ORDER_STATUS[o.status]) + ' · ' + dstr(o.status === 'depoda' ? o.receivedDate : o.eta)).join(' | ') + '</p>' : '') +
    '<div class="actions">' + btn('orderFor', p.id, 'Sipariş ver') + btn('moveFor', p.id, 'Stok hareketi') + btn('saleFor', p.id, 'Satış kaydet') + '</div>';
}
function evaluate() {
  const p = readForm(), s = S();
  const r = C.ratings(p, s);
  for (const c of C.CRITERIA) if (c.auto) $('r_' + c.key).textContent = r[c.key] + '/5';
  if (!s.rate) { $('evaluation').textContent = 'Önce kuru güncelle veya Ayarlar\'dan manuel gir.'; return; }
  if (!(p.china >= 0 && p.weight > 0) || !(p.price > 0 || p.mpPrice > 0 || p.wholesalePrice > 0)) { $('evaluation').innerHTML = '<div class="empty">Çin fiyatı, ağırlık ve en az bir satış fiyatı gir.</div>'; return; }
  const sc = C.score(p, s), sug = C.suggest(p, s), table = C.scenarioTable(p, s);
  const cost = C.landed(p, s), kgShare = C.freightShare(p, s);
  const keys = table[1].channels.map(c => c.key);
  const head = '<tr><th>Kanal</th>' + table.map(t => '<th>' + esc(t.label) + '</th>').join('') + '<th>Başabaş</th></tr>';
  const rows = keys.map(k => {
    const cells = table.map(t => { const c = t.channels.find(x => x.key === k); return '<td class="' + (c.contrib >= 0 ? 'good' : 'bad') + '">' + money(c.contrib) + '<div class="mini">' + pct(c.margin) + '</div></td>'; }).join('');
    const nn = table[1].channels.find(x => x.key === k);
    return '<tr><td>' + esc(nn.label) + '<div class="mini">' + money(nn.price) + '</div></td>' + cells + '<td>' + money(nn.breakEven) + '</td></tr>';
  }).join('');
  const parts = sc.parts.map(x => '<tr><td>' + esc(x.label) + '</td><td>' + x.rating + '/5</td><td>' + x.points.toFixed(1) + '</td></tr>').join('');
  const cmp = [];
  if (p.trPriceLow || p.trPriceHigh) cmp.push('Türkiye rakip fiyatı: ' + money(p.trPriceLow) + ' – ' + money(p.trPriceHigh));
  if (p.localWholesale) cmp.push('Türkiye toptancı fiyatı ' + money(p.localWholesale) + (p.localWholesale <= cost ? ' · yerelden almak Çin\'den ucuz veya eşit' : ' · Çin ' + money(p.localWholesale - cost) + ' daha ucuz'));
  if (p.moq) cmp.push('MOQ ' + int(p.moq) + ' adet → ilk sipariş yaklaşık ' + money(cost * p.moq));
  const chosen = p.decision ? '<p class="sub">Senin kararın: <b>' + esc(p.decision) + '</b>' + (p.decision !== sug.decision ? ' (panel önerisi farklı)' : '') + '</p>' : '';
  $('evaluation').innerHTML = '<div class="producthero" style="grid-template-columns:1fr auto"><div><div class="k">Panelin önerisi</div><div class="v">' + esc(sug.decision) + '</div><ul class="reasons">' + sug.reasons.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' + chosen + '</div><div style="text-align:right"><div class="score">' + sc.total + '</div><div class="mini">/100</div></div></div><div class="bar"><i style="width:' + sc.total + '%"></i></div>' +
    '<p class="sub">Gelmiş maliyet <b>' + money(cost) + '</b>/adet · kilo payı ' + pct(kgShare) + ' · (' + usd(p.china) + ' + ' + (p.weight / 1000).toFixed(3) + ' kg × ' + s.freight + ' $) × ' + s.rate.toFixed(2) + '</p>' +
    (cmp.length ? '<p class="sub">' + cmp.map(esc).join('<br>') + '</p>' : '') +
    '<div class="tablewrap"><table class="evtable"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
    '<h3 class="section" style="font-size:13px;margin-top:12px">Puan dağılımı</h3><div class="tablewrap"><table class="evtable"><thead><tr><th>Kriter</th><th>Puan</th><th>Katkı</th></tr></thead><tbody>' + parts + '</tbody></table></div>';
}
async function submitProduct(e) {
  e.preventDefault();
  const p = readForm();
  if (!p.name) return toast('Ürün adı gerekli.');
  const newStock = Math.max(0, Math.trunc(C.n($('stock').value)));
  p.updatedAt = new Date().toISOString();
  const i = db.products.findIndex(x => x.id === p.id);
  let target;
  if (i >= 0) {
    const old = db.products[i];
    target = { ...old, ...p };
    for (const k of [...NUM_FIELDS, ...TEXT_FIELDS]) if (!(k in p)) delete target[k];
    target.stock = old.stock;
    db.products[i] = target;
    const fresh = !C.n(old.stock) && !db.movements.some(m => m.productId === target.id);
    if (fresh && newStock) K.addMovement(db, target, 'giris', newStock, { note: 'Açılış stoğu' }, uid);
    else K.setStock(db, target, newStock, uid);
  } else {
    target = { ...p, stock: 0 };
    db.products.push(target);
    if (newStock) K.addMovement(db, target, 'giris', newStock, { note: 'Açılış stoğu' }, uid);
  }
  await saveDB();
  toast('"' + target.name + '" kaydedildi.');
  editProduct(target.id);
}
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
function moveStage(id, d) { const p = prod(id); if (!p) return; p.stage = Math.max(1, Math.min(4, C.n(p.stage) + d)); p.updatedAt = new Date().toISOString(); commit(); }
async function deleteProduct(id) {
  const p = prod(id);
  if (!p || !confirm('"' + p.name + '" silinsin mi? Geçmiş satışlar, hareketler ve siparişler kayıtlarda kalır.')) return;
  db.products = db.products.filter(x => x.id !== id);
  await commit('Ürün silindi.');
}

// ---------------- İçe aktarma, yedek, CSV ----------------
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
  await commit(msg);
  $('importPreview').textContent = msg;
}
function cancelImport() { pendingImport = null; $('importFile').value = ''; $('importPreview').textContent = ''; $('importApply').classList.add('hide'); $('importCancel').classList.add('hide'); }
function download(name, type, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const csvCell = v => '"' + String(v ?? '').replace(/"/g, '""').replace(/^[=+\-@\t\r]/, "'$&") + '"';
function backup() { download('urun-ticaret-yedegi-' + today() + '.json', 'application/json', JSON.stringify(db, null, 2)); }
async function restore() {
  const f = $('restoreFile').files[0]; if (!f) return;
  try {
    const j = JSON.parse(await readText(f));
    if (!Array.isArray(j.products) || !Array.isArray(j.suppliers) || !Array.isArray(j.sales)) throw Error('Dosya formatı geçersiz');
    if (confirm('Mevcut verilerin üzerine yedek yüklensin mi? (' + j.products.length + ' ürün, ' + j.suppliers.length + ' tedarikçi, ' + j.sales.length + ' satış)')) { db = C.migrateDB(j); ensureIds(); await commit('Yedek yüklendi.'); }
  } catch (e) { toast(e.message); }
  $('restoreFile').value = '';
}
function exportCSV() {
  const s = S();
  const cols = [['name', 'Ürün'], ['sku', 'SKU'], ['cat', 'Kategori'], ['stage', 'Aşama'], ['decision', 'Karar'], ['china', 'Çin USD'], ['weight', 'Gram'], ['price', 'Site fiyatı'], ['mpPrice', 'Pazaryeri fiyatı'], ['mpCommission', 'Komisyon %'], ['wholesalePrice', 'Toptan fiyat'], ['stock', 'Stok'], ['supplier', 'Tedarikçi'], ['source', 'Kaynak'], ['researchDate', 'Tarih'], ['notes', 'Notlar']];
  const rows = [[...cols.map(c => c[1]), 'Gelmiş maliyet', 'Puan', 'Panel önerisi'].map(csvCell).join(';'), ...db.products.map(p => [...cols.map(c => p[c[0]]), Math.round(C.landed(p, s)), C.score(p, s).total, C.suggest(p, s).decision].map(csvCell).join(';'))];
  download('urun-katalogu-' + today() + '.csv', 'text/csv;charset=utf-8', '\ufeff' + rows.join('\n'));
}
function exportSales() {
  const rows = [['Tarih', 'Tür', 'Ürün', 'Kanal', 'Adet', 'Birim fiyat', 'Ciro', 'Katkı', 'Not'].map(csvCell).join(';'), ...db.sales.map(x => [x.date?.slice(0, 10), x.type, x.name, x.channelLabel, x.qty, x.price, Math.round(x.revenue), Math.round(x.profit), x.note].map(csvCell).join(';'))];
  download('satislar-' + today() + '.csv', 'text/csv;charset=utf-8', '\ufeff' + rows.join('\n'));
}

// ---------------- Gezinme ve olaylar ----------------
function tab(t) {
  current = t;
  document.querySelectorAll('nav [data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('main > section').forEach(x => x.classList.toggle('hide', x.id !== t));
  render();
  if (t === 'add') evaluate();
  window.scrollTo({ top: 0 });
}
const actions = {
  refreshRate, exportCSV, exportSales, backup, saveSettings, applyImport, cancelImport, addFromSearch, saveSearch, newProduct, clearForm, forceSave,
  applySaleDefaults: fillDefaults,
  newSupplier: () => { $('supplierForm').reset(); $('sid').value = ''; $('sname').focus(); $('supplierForm').scrollIntoView({ behavior: 'smooth' }); },
  toggleFilters: el => { const open = $('filterPanel').classList.toggle('hide') === false; el.setAttribute('aria-expanded', String(open)); },
  clearFilters: () => { for (const id of ['fCat', 'fStage', 'fDecision', 'fStock', 'fScore', 'fMargin', 'fContrib', 'fLanded', 'fWeight', 'fSample']) $(id).value = ''; $('fVerified').checked = false; $('fSort').value = 'score'; $('fDir').value = 'desc'; renderSearch(S()); },
  searchThis: () => { const name = $('pname').value.trim(); if (!name) return toast('Önce ürün adını yaz.'); tab('search'); setMarket(name, $('kwEn').value, $('kwZh').value); $('hChina').value = $('china').value; $('hWeight').value = $('weight').value; $('hPrice').value = $('price').value; $('hMp').value = $('mpPrice').value; renderMarket(); },
  editProduct: el => editProduct(el.dataset.id), deleteProduct: el => deleteProduct(el.dataset.id), searchProduct: el => searchProduct(el.dataset.id),
  stageUp: el => moveStage(el.dataset.id, 1), stageDown: el => moveStage(el.dataset.id, -1),
  orderFor: el => orderFor(el.dataset.id), moveFor: el => moveFor(el.dataset.id), saleFor: el => saleFor(el.dataset.id),
  receiveOrder: el => receiveOrder(el.dataset.id),
  deleteOrder: async el => { const o = db.orders.find(x => x.id === el.dataset.id); if (o && confirm('Sipariş silinsin mi?')) { db.orders = db.orders.filter(x => x.id !== o.id); await commit('Sipariş silindi.'); } },
  returnSale: el => returnSale(el.dataset.id), deleteSale: el => deleteSale(el.dataset.id),
  loadSearch: el => loadSearch(el.dataset.id),
  deleteSearch: async el => { db.searches = db.searches.filter(x => x.id !== el.dataset.id); await commit(); },
  editSupplier: el => editSupplier(el.dataset.id),
  reloadCloud: async () => { conflict = false; await loadCloud(); render(); },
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
  if (el.matches('select[data-action="orderStatus"]')) { const o = db.orders.find(x => x.id === el.dataset.id); if (o) { o.status = el.value; commit('Sipariş durumu güncellendi.'); } }
});
const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
on('productForm', 'submit', submitProduct); on('productForm', 'input', evaluate); on('productForm', 'change', evaluate);
on('supplierForm', 'submit', submitSupplier); on('moveForm', 'submit', submitMove); on('orderForm', 'submit', submitOrder); on('saleForm', 'submit', submitSale);
on('photo', 'change', uploadPhoto); on('importFile', 'change', previewImport); on('restoreFile', 'change', restore);
on('qCatalog', 'input', () => renderSearch(S())); on('filterPanel', 'input', () => renderSearch(S())); on('filterPanel', 'change', () => renderSearch(S()));
on('qTr', 'input', () => { const t = Q.translate($('qTr').value); if (!$('qEn').dataset.manual) $('qEn').value = t.en; if (!$('qZh').dataset.manual) $('qZh').value = t.zh; $('qUnknown').textContent = t.unknown.length && !$('qZh').dataset.manual ? 'Çince karşılığı bulunamayan kelimeler: ' + t.unknown.join(', ') + '. Çince alanını elle düzeltebilirsin.' : ''; renderMarket(); });
for (const id of ['qEn', 'qZh']) on(id, 'input', () => { $(id).dataset.manual = $(id).value ? '1' : ''; renderMarket(); });
for (const id of ['qMin', 'qMax', 'hChina', 'hWeight', 'hPrice', 'hMp']) on(id, 'input', renderMarket);
on('stockFilter', 'change', () => renderStock(S())); on('stockQuery', 'input', () => renderStock(S())); on('moveFilter', 'change', () => renderStock(S()));
on('mType', 'change', () => { document.querySelector('label[for="mQty"]').textContent = $('mType').value === 'duzeltme' ? 'Sayılan adet (yeni stok)' : 'Adet'; });
for (const id of ['oProduct', 'oQty', 'oUnit', 'oKg']) on(id, 'input', orderPreview);
on('oProduct', 'change', () => { const p = prod($('oProduct').value); if (p) { $('oUnit').value = p.china || ''; $('oSupplier').value = p.supplier || ''; } orderPreview(); });
on('sProduct', 'change', () => { $('sPrice').dataset.auto = '1'; $('sPrice').value = ''; salePreview(); });
on('sChannel', 'change', () => { if ($('sPrice').dataset.auto === '1') $('sPrice').value = ''; salePreview(); });
on('sPrice', 'input', () => { $('sPrice').dataset.auto = ''; salePreview(); }); on('sQty', 'input', salePreview);
on('saleRange', 'change', () => renderSales(S())); on('supplierQuery', 'input', renderSuppliers);

buildForm();
clearForm();
for (const id of ['mDate', 'oDate', 'sDate']) $(id).value = today();
$('sPrice').dataset.auto = '1';
(async () => { render(); await loadCloud(); render(); refreshRate(); })();
