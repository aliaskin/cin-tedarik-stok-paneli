import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../assets/calc.js';

const S = { freight: 16, rate: 50, mode: 'manual' };

test('gelmiş maliyet = (Çin alış + kg × 16) × kur, vergi ayrıca eklenmez', () => {
  // 4 USD + 0,3 kg × 16 = 8,80 USD → 440 TL
  assert.ok(Math.abs(C.landed({ china: 4, weight: 300 }, S) - 440) < 1e-9);
  assert.equal(C.landed({ china: 0, weight: 1000 }, S), 800);
});

test('kanal katkısı ve başabaş fiyatı', () => {
  const p = { china: 4, weight: 300, price: 1000, paymentFee: 3, cac: 100, ship: 60, pack: 10, returnRate: 2,
    wholesalePrice: 600 };
  const ch = Object.fromEntries(C.channels(p, S).map(c => [c.key, c]));
  // site: 1000 − 440 − 170 − 1000 × 5% = 340
  assert.equal(Math.round(ch.site.contrib), 340);
  assert.equal(ch.pazaryeri, undefined); // Trendyol/pazaryeri satış kanalı yok
  assert.equal(Math.round(ch.toptan.contrib), 150);
  // başabaşta katkı sıfır olmalı
  const be = ch.site.breakEven;
  const at = C.channels({ ...p, price: be }, S).find(c => c.key === 'site');
  assert.ok(Math.abs(at.contrib) < 1e-6);
});

test('kötümser senaryo normalden kötü, iyimser iyi', () => {
  const p = { china: 4, weight: 300, price: 1000, cac: 100, returnRate: 5 };
  const t = C.scenarioTable(p, S);
  const site = k => t.find(x => x.key === k).channels[0].contrib;
  assert.ok(site('kotumser') < site('normal'));
  assert.ok(site('iyimser') > site('normal'));
});

test('ağırlıklar toplamı 100', () => {
  assert.equal(C.CRITERIA.reduce((a, c) => a + c.weight, 0), 100);
});

test('talep kanıtı zayıf ürün yüksek puanla SATIN AL olamaz', () => {
  const p = { china: 2, weight: 50, price: 1000, ratings: { demand: 1, competition: 5, supplier: 5, turnover: 5, b2b: 5, risk: 5, marketing: 5 },
    supplierVerified: true, sampleStatus: 'uygun' };
  const r = C.suggest(p, S);
  assert.notEqual(r.decision, 'SATIN AL');
});

test('tüm koşullar sağlanınca SATIN AL, numune yoksa NUMUNE AL', () => {
  const base = { china: 2, weight: 50, price: 1000, ratings: { demand: 5, competition: 4, supplier: 4, turnover: 4, b2b: 4, risk: 4, marketing: 4 } };
  assert.equal(C.suggest({ ...base, supplierVerified: true, sampleStatus: 'uygun' }, S).decision, 'SATIN AL');
  assert.equal(C.suggest({ ...base, sampleStatus: 'yok' }, S).decision, 'NUMUNE AL');
});

test('zarar eden ürün ELE, eksik veri BEKLET', () => {
  assert.equal(C.suggest({ china: 20, weight: 2000, price: 500, ratings: { demand: 5 } }, S).decision, 'ELE');
  assert.equal(C.suggest({ china: 2, price: 500 }, S).decision, 'BEKLET');
});

test('eski kayıt taşınır: pcat, evidence, importExtra', () => {
  const m = C.migrateProduct({ id: 'a', name: 'x', pcat: 'Makyaj', evidence: 2, importExtra: 25 });
  assert.equal(m.cat, 'Makyaj');
  assert.equal(m.ratings.demand, 3);
  assert.equal(m.importExtra, undefined);
  assert.match(m.notes, /25/);
  assert.equal(m.stage, 1);
});

test('CSV ayrıştırma (; ve tırnak)', () => {
  const rows = C.parseCSV('\ufeffurun;agirlik_kg;not\n"A; B";0,2;"x ""y"""\n');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].urun, 'A; B');
  assert.equal(C.mapRow(rows[0]).weight, 200);
});

test('fiyat aralığı metni', () => {
  assert.deepEqual(C.parsePriceRange('460-640 TL (Trendyol)'), { lo: 460, hi: 640, mid: 550 });
  assert.equal(C.parsePriceRange('1.450-1.800 TL').hi, 1800);
  assert.equal(C.parsePriceRange('yok'), null);
});

test('araştırma JSON dosyası içe aktarılır ve aşamalar birleşir', () => {
  const file = '/mnt/project-files/cin-arastirma/urun-arastirmasi-2026-12-18.json';
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : JSON.stringify({
    meta: { tarih: '2026-12-18', kaynak_rapor: 'x' },
    asama1: [{ no: 1, aday: 'Palazzo pantolon', kategori: 'Kadın giyim', agirlik_kg: 0.4, satis_fiyati: '460-640 TL', sonuc: 'asama2' }],
    asama2_ve_final: [{ id: 'palazzo', urun: 'Palazzo pantolon', agirlik_kg: 0.4, cin_alis_usd_tahmin: 5.5, satis_fiyati_tl: 550, asama: 'asama2', karar: 'ELE' }]
  });
  const { rows, meta } = C.extractRows(text, 'a.json');
  const mapped = rows.map(r => C.mapRow(r, meta)).filter(Boolean);
  let i = 0;
  const plan = C.planImport([], mapped, () => 'id' + i++);
  assert.ok(plan.added > 0);
  const pal = plan.products.find(p => /palazzo/i.test(p.name));
  assert.ok(pal);
  assert.equal(pal.weight, 400);
  assert.ok(pal.china > 0);
  assert.ok(pal.stage >= 2);
  assert.equal(pal.researchDate, '2026-12-18');
  // ikinci içe aktarma yeni kayıt açmaz
  const again = C.planImport(plan.products, mapped, () => 'id' + i++);
  assert.equal(again.added, 0);
  assert.equal(again.products.length, plan.products.length);
});

test('elle verilen karar içe aktarmada korunur', () => {
  const cur = [{ id: '1', name: 'Ürün X', decision: 'NUMUNE AL', decisionManual: true, stage: 3 }];
  const plan = C.planImport(cur, [{ name: 'Ürün X', decision: 'ELE', stage: 2 }], () => 'n');
  assert.equal(plan.products[0].decision, 'NUMUNE AL');
  assert.equal(plan.products[0].stage, 3);
});

test('stok devir süresi', () => {
  assert.equal(C.stockDays(30, 30), 30);
  assert.equal(C.stockDays(10, 0), null);
});

test('puanlanmamış ama kârlı ürün ELE değil BEKLET', () => {
  assert.equal(C.suggest({ china: 2, weight: 100, price: 800 }, S).decision, 'BEKLET');
});

test('eski pazaryeri fiyatı örnek fiyata dönüşür, kanal hesaba girmez', () => {
  const m = C.migrateProduct({ id: 'x', name: 'y', mpPrice: 450, mpCommission: 21, mpShip: 80 });
  assert.equal(m.mpPrice, undefined);
  assert.equal(m.trPriceLow, 450);
  assert.equal(m.price, 450);
  assert.deepEqual(C.channels({ ...m, china: 2, weight: 100 }, S).map(c => c.key), ['site']);
  const d = C.migrateDB({ settings: { saleDefaults: { mpCommission: 20, mpShip: 80, cac: 100 } } });
  assert.equal(d.settings.saleDefaults.mpCommission, undefined);
  assert.equal(d.settings.saleDefaults.cac, 100);
});
