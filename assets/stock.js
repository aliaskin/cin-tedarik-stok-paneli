// Stok, satış, iade ve Çin siparişi işlemleri. db nesnesini değiştiren saf yardımcılar (test edilir).
import * as C from './calc.js';

export const MOVE_TYPES = { giris: 'Stok girişi', satis: 'Satış', iade: 'İade (stoğa döndü)', fire: 'Fire / kayıp', duzeltme: 'Sayım düzeltmesi' };
export const ORDER_STATUS = { taslak: 'Taslak', verildi: 'Sipariş verildi', uretimde: 'Üretimde', yolda: 'Yolda', depoda: 'Depoda' };
const OPEN = ['taslak', 'verildi', 'uretimde', 'yolda'];
const DAY = 864e5;

export const DEFAULT_STOCK_SETTINGS = { leadTimeDays: 10, safetyDays: 7, overstockDays: 90 };

function ensure(db) {
  for (const k of ['movements', 'orders', 'sales']) if (!Array.isArray(db[k])) db[k] = [];
  return db;
}

export function addMovement(db, p, type, qty, opts = {}, uid) {
  ensure(db);
  const q = Math.trunc(C.n(qty));
  if (!q) return null;
  const m = { id: uid(), productId: p.id, name: p.name, type, qty: q, date: opts.date || new Date().toISOString(), note: String(opts.note || '').slice(0, 300) };
  if (opts.ref) m.ref = opts.ref;
  p.stock = C.n(p.stock) + q;
  m.after = p.stock;
  db.movements.push(m);
  return m;
}

/** Stok alanı elle değiştirildiğinde farkı düzeltme hareketi olarak yazar. */
export function setStock(db, p, newStock, uid, note = 'Ürün kartından düzeltme') {
  const delta = Math.trunc(C.n(newStock)) - Math.trunc(C.n(p.stock));
  return delta ? addMovement(db, p, 'duzeltme', delta, { note }, uid) : null;
}

/** Satış kaydı: kanal maliyetiyle birim katkı; stoktan düşer. */
export function recordSale(db, p, { channelKey, qty, price, date, note }, s, uid) {
  ensure(db);
  const q = Math.trunc(C.n(qty));
  if (q < 1) throw Error('Adet en az 1 olmalı');
  if (q > C.n(p.stock)) throw Error('Stokta ' + C.n(p.stock) + ' adet var');
  const ch = C.channels({ ...p, price: p.price || price, mpPrice: p.mpPrice || price, wholesalePrice: p.wholesalePrice || price }, s).find(c => c.key === channelKey);
  if (!ch) throw Error('Kanal bulunamadı');
  const unitPrice = C.n(price) || ch.price;
  const unitProfit = unitPrice - ch.cost - ch.fixed - unitPrice * ch.pct;
  const sale = { id: uid(), type: 'satis', productId: p.id, name: p.name, channel: ch.key, channelLabel: ch.label, qty: q, price: unitPrice,
    unitCost: ch.cost, revenue: q * unitPrice, profit: q * unitProfit, date: date || new Date().toISOString(), note: String(note || '').slice(0, 300) };
  db.sales.push(sale);
  addMovement(db, p, 'satis', -q, { date: sale.date, ref: sale.id, note: ch.label }, uid);
  return sale;
}

/** İade: iade edilen tutar ciro ve kârdan düşer; ürün stoğa dönüyorsa gelmiş maliyeti geri kazanılır; iade kargosu kâr kaybıdır. */
export function recordReturn(db, sale, p, { qty, refund, restock = true, extraCost = 0, date, note }, uid) {
  ensure(db);
  const q = Math.trunc(C.n(qty));
  const already = db.sales.filter(x => x.type === 'iade' && x.ref === sale.id).reduce((a, x) => a - C.n(x.qty), 0);
  if (q < 1 || q > C.n(sale.qty) - already) throw Error('İade adedi satılan adedi aşamaz');
  const ref = C.n(refund) || q * C.n(sale.price);
  const unitCost = C.n(sale.unitCost);
  const profit = -ref + (restock && p ? unitCost * q : 0) - C.n(extraCost);
  const r = { id: uid(), type: 'iade', ref: sale.id, productId: sale.productId, name: sale.name, channel: sale.channel, channelLabel: sale.channelLabel,
    qty: -q, price: sale.price, revenue: -ref, profit, restock: !!restock, extraCost: C.n(extraCost), date: date || new Date().toISOString(), note: String(note || '').slice(0, 300) };
  db.sales.push(r);
  if (restock && p) addMovement(db, p, 'iade', q, { date: r.date, ref: r.id, note: 'İade' }, uid);
  return r;
}

/** Sipariş maliyeti: (adet × birim USD + toplam kg × navlun) × kur. */
export function orderCost(o, s) {
  const total = (C.n(o.qty) * C.n(o.unitUsd) + C.n(o.totalKg) * C.n(s.freight)) * C.n(s.rate);
  return { total, unit: C.n(o.qty) ? total / C.n(o.qty) : 0 };
}

export function createOrder(db, p, o, settings, uid) {
  ensure(db);
  const qty = Math.trunc(C.n(o.qty));
  if (qty < 1) throw Error('Adet en az 1 olmalı');
  const orderDate = o.orderDate || new Date().toISOString().slice(0, 10);
  const lead = C.n(settings.leadTimeDays) || DEFAULT_STOCK_SETTINGS.leadTimeDays;
  const eta = o.eta || new Date(new Date(orderDate).getTime() + lead * DAY).toISOString().slice(0, 10);
  const order = { id: uid(), productId: p.id, name: p.name, supplier: o.supplier || p.supplier || '', qty, unitUsd: C.n(o.unitUsd) || C.n(p.china),
    totalKg: C.n(o.totalKg) || +(C.n(p.weight) * qty / 1000).toFixed(2), orderDate, eta, status: o.status || 'verildi', note: String(o.note || '').slice(0, 500) };
  db.orders.push(order);
  return order;
}

/** Sipariş depoya geldi: stok girişi, gerçek birim maliyet kaydı, istenirse ürünün Çin fiyatı ve ağırlığı güncellenir. */
export function receiveOrder(db, order, p, { receivedQty, date, updateProduct = true }, s, uid) {
  if (order.status === 'depoda') throw Error('Bu sipariş zaten depoya alındı');
  const q = Math.trunc(C.n(receivedQty ?? order.qty));
  if (q < 1) throw Error('Gelen adet en az 1 olmalı');
  order.status = 'depoda';
  order.receivedQty = q;
  order.receivedDate = date || new Date().toISOString().slice(0, 10);
  const cost = orderCost({ ...order, qty: q }, s);
  order.landedTotal = cost.total; order.landedUnit = cost.unit; order.rateAtReceive = C.n(s.rate);
  if (p) {
    addMovement(db, p, 'giris', q, { date: new Date(order.receivedDate).toISOString(), ref: order.id, note: 'Çin siparişi' + (order.supplier ? ' · ' + order.supplier : '') }, uid);
    if (updateProduct) {
      p.china = C.n(order.unitUsd);
      if (C.n(order.totalKg) > 0) p.weight = Math.round(C.n(order.totalKg) * 1000 / q);
    }
    p.lastLandedUnit = cost.unit;
  }
  return order;
}

export function incoming(db, productId) {
  return (db.orders || []).filter(o => o.productId === productId && OPEN.includes(o.status)).reduce((a, o) => a + C.n(o.qty), 0);
}

export function soldInDays(db, productId, days, now = Date.now()) {
  return (db.sales || []).filter(x => x.productId === productId && now - new Date(x.date).getTime() <= days * DAY).reduce((a, x) => a + C.n(x.qty), 0);
}

/**
 * Stok durumu: günlük satış hızı (30 gün), kalan gün, yeniden sipariş noktası
 * = günlük hız × (tedarik süresi + emniyet günü). Gelen siparişler kritik eşikte hesaba katılır.
 */
export function stockMetrics(db, p, settings, now = Date.now()) {
  const st = { ...DEFAULT_STOCK_SETTINGS, ...(settings || {}) };
  const s30 = soldInDays(db, p.id, 30, now);
  const daily = s30 / 30;
  const stock = C.n(p.stock), inc = incoming(db, p.id);
  const daysLeft = daily > 0 ? Math.floor(stock / daily) : null;
  const reorderPoint = Math.ceil(daily * (C.n(st.leadTimeDays) + C.n(st.safetyDays)));
  const minStock = C.n(p.minStock);
  const threshold = Math.max(reorderPoint, minStock);
  let state = 'normal';
  if (stock <= 0) state = 'tukendi';
  else if (threshold > 0 && stock + inc <= threshold) state = 'kritik';
  else if (daysLeft !== null && daysLeft > C.n(st.overstockDays)) state = 'fazla';
  else if (daily === 0 && stock > 0) state = 'hareketsiz';
  const suggestQty = state === 'kritik' || state === 'tukendi'
    ? Math.max(C.n(p.moq), Math.ceil(daily * (C.n(st.leadTimeDays) + C.n(st.safetyDays) + 30)) - stock - inc, 0)
    : 0;
  return { sold30: s30, daily, daysLeft, reorderPoint, threshold, incoming: inc, state, suggestQty };
}

export const STATE_LABEL = { tukendi: 'Tükendi', kritik: 'Kritik', normal: 'Normal', fazla: 'Fazla stok', hareketsiz: 'Hareketsiz' };
