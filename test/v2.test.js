import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../assets/calc.js';
import * as Q from '../assets/search.js';
import * as K from '../assets/stock.js';

const S = { freight: 16, rate: 50 };
let i = 0; const uid = () => 'id' + (++i);

test('Türkçe → İngilizce/Çince anahtar kelime', () => {
  const t = Q.translate('Saten pijama takımı');
  assert.equal(t.en, 'satin pajama set');
  assert.equal(t.zh, '缎面睡衣套装');
  const u = Q.translate('dut ipeği yastık kılıfı');
  assert.equal(u.en, 'mulberry silk pillowcase');
  assert.equal(u.zh, '桑蚕丝枕套');
  assert.deepEqual(Q.translate('xyz pantolon').unknown, ['xyz']);
});

test('arama bağlantıları kodlanır ve gruplanır', () => {
  const g = Q.searchLinks({ tr: 'saten pijama', en: 'satin pajama', zh: '缎面睡衣', min: 200, max: 800 });
  const all = g.flatMap(x => x.links);
  const ty = all.find(l => l[0] === 'Trendyol')[1];
  assert.match(ty, /q=saten\+pijama/);
  assert.match(ty, /sst=BEST_SELLER/);
  assert.match(ty, /prc=200-800/);
  const a1688 = all.find(l => l[0].startsWith('1688'))[1];
  assert.match(a1688, /charset=utf8/);
  assert.ok(a1688.includes(encodeURIComponent('缎面睡衣')));
  for (const [, url] of all) assert.match(url, /^https:\/\//);
  assert.equal(Q.searchLinks({}).length, 0);
});

test('katalog araması: kelime, hariç tutma, filtre, sıralama', () => {
  const P = [
    { id: 'a', name: 'Saten pijama takımı', cat: 'Pijama ve ev giyimi', stage: 2, china: 6, weight: 400, price: 1000, ratings: { demand: 3 } },
    { id: 'b', name: 'Pamuklu pijama', cat: 'Pijama ve ev giyimi', stage: 1, china: 5, weight: 500, price: 500 },
    { id: 'c', name: 'İpek yastık kılıfı', cat: 'Ev tekstili', stage: 3, china: 10, weight: 200, price: 1700, stock: 5 }
  ];
  assert.deepEqual(Q.searchCatalog(P, 'pijama', {}, S).map(r => r.p.id).sort(), ['a', 'b']);
  assert.deepEqual(Q.searchCatalog(P, 'pijama -pamuklu', {}, S).map(r => r.p.id), ['a']);
  assert.deepEqual(Q.searchCatalog(P, 'ipek', {}, S).map(r => r.p.id), ['c']); // İ/ı normalize
  assert.deepEqual(Q.searchCatalog(P, '', { stages: ['3'] }, S).map(r => r.p.id), ['c']);
  assert.deepEqual(Q.searchCatalog(P, '', { stock: 'var' }, S).map(r => r.p.id), ['c']);
  assert.deepEqual(Q.searchCatalog(P, '', { sort: 'weight', dir: 'asc' }, S).map(r => r.p.id), ['c', 'a', 'b']);
  assert.deepEqual(Q.searchCatalog(P, '', { contribMin: 0 }, S).map(r => r.p.id).sort(), ['a', 'c']);
});

test('satış stoktan düşer, iade geri ekler ve kârı düzeltir', () => {
  const db = { products: [], sales: [], movements: [], orders: [] };
  const p = { id: 'p1', name: 'X', china: 4, weight: 300, price: 1000, paymentFee: 0, cac: 100, ship: 0, pack: 0, stock: 0 };
  db.products.push(p);
  K.addMovement(db, p, 'giris', 10, {}, uid);
  assert.equal(p.stock, 10);
  const sale = K.recordSale(db, p, { channelKey: 'site', qty: 3, price: 1000 }, S, uid);
  assert.equal(p.stock, 7);
  assert.equal(Math.round(sale.profit), 3 * (1000 - 440 - 100));
  assert.throws(() => K.recordSale(db, p, { channelKey: 'site', qty: 50, price: 1000 }, S, uid));
  const r = K.recordReturn(db, sale, p, { qty: 1, restock: true, extraCost: 40 }, uid);
  assert.equal(p.stock, 8);
  assert.equal(Math.round(r.profit), -1000 + 440 - 40);
  assert.throws(() => K.recordReturn(db, sale, p, { qty: 3 }, uid));
  assert.equal(K.soldInDays(db, 'p1', 30), 2);
  assert.deepEqual(db.movements.map(m => m.type), ['giris', 'satis', 'iade']);
});

test('Çin siparişi: maliyet, depoya giriş, ürün güncelleme', () => {
  const db = { products: [], sales: [], movements: [], orders: [] };
  const p = { id: 'p2', name: 'Y', china: 3, weight: 200, stock: 0 };
  const o = K.createOrder(db, p, { qty: 100, unitUsd: 2.5, orderDate: '2026-12-18' }, { leadTimeDays: 10 }, uid);
  assert.equal(o.totalKg, 20);
  assert.equal(o.eta, '2026-12-28');
  assert.equal(K.incoming(db, 'p2'), 100);
  // (100 × 2,5 + 20 × 16) × 50 = 28.500
  assert.equal(K.orderCost(o, S).total, 28500);
  K.receiveOrder(db, o, p, { receivedQty: 98 }, S, uid);
  assert.equal(p.stock, 98);
  assert.equal(p.china, 2.5);
  assert.equal(o.status, 'depoda');
  assert.equal(K.incoming(db, 'p2'), 0);
  assert.throws(() => K.receiveOrder(db, o, p, {}, S, uid));
});

test('stok durumu: kritik eşik, kalan gün, sipariş önerisi', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const db = { sales: [], orders: [] };
  for (let d = 0; d < 30; d++) db.sales.push({ productId: 'z', qty: 2, date: new Date(now - d * 864e5).toISOString() });
  const p = { id: 'z', stock: 20, moq: 50 };
  const m = K.stockMetrics(db, p, { leadTimeDays: 10, safetyDays: 7 }, now);
  assert.equal(m.daily, 2);
  assert.equal(m.daysLeft, 10);
  assert.equal(m.reorderPoint, 34);
  assert.equal(m.state, 'kritik');
  assert.equal(m.suggestQty, 74); // 2 × (10+7+30) − 20 = 74 ≥ MOQ 50
  assert.equal(K.stockMetrics(db, { id: 'z', stock: 0 }, {}, now).state, 'tukendi');
  assert.equal(K.stockMetrics({ sales: [], orders: [] }, { id: 'q', stock: 5 }, {}, now).state, 'hareketsiz');
});

test('eski veri v3 şemasına taşınır', () => {
  const d = C.migrateDB({ products: [], suppliers: [], sales: [{ qty: 1 }], settings: { freight: 16, target: 100 } });
  assert.equal(d.sales[0].type, 'satis');
  assert.deepEqual(d.movements, []);
  assert.equal(d.settings.leadTimeDays, 10);
  assert.equal(d.settings.saleDefaults.paymentFee, 3.5);
  assert.equal(d.version, 3);
});

test('kısmen puanlanmış ürün ELE değil BEKLET ve eksikleri sayar', () => {
  const r = C.suggest({ china: 2, weight: 100, price: 800, ratings: { demand: 4 } }, S);
  assert.equal(r.decision, 'BEKLET');
  assert.match(r.reasons[0], /Rekabet/);
});
