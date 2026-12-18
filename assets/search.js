// Ürün arama: katalog içi gelişmiş arama + pazar/tedarik araştırma bağlantıları. Saf fonksiyonlar.
import * as C from './calc.js';

export const norm = s => String(s ?? '').toLocaleLowerCase('tr-TR').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9%\u4e00-\u9fff]+/g, ' ').trim();

// Türkçe → İngilizce / Çince anahtar kelime sözlüğü (Alibaba / 1688 araması için). Uzun ifadeler önce eşleşir.
export const DICT = [
  ['dut ipegi', 'mulberry silk', '桑蚕丝'], ['ipek', 'silk', '真丝'], ['saten', 'satin', '缎面'], ['kadife', 'velvet', '丝绒'],
  ['pamuklu', 'cotton', '纯棉'], ['pamuk', 'cotton', '棉'], ['keten', 'linen', '亚麻'], ['viskon', 'viscose', '粘胶'], ['polar', 'fleece', '摇粒绒'],
  ['triko', 'knitted', '针织'], ['dikissiz', 'seamless', '无痕'], ['buzgulu', 'ribbed', '罗纹'], ['yuksek bel', 'high waist', '高腰'],
  ['palazzo pantolon', 'wide leg pants', '阔腿裤'], ['bol paca', 'wide leg', '阔腿'], ['pantolon', 'pants', '裤子'], ['bluz', 'blouse', '衬衫'], ['gomlek', 'shirt', '衬衫'],
  ['elbise', 'dress', '连衣裙'], ['etek', 'skirt', '半身裙'], ['takim', 'set', '套装'], ['esofman', 'tracksuit', '运动套装'], ['tayt', 'leggings', '打底裤'],
  ['pijama takimi', 'pajama set', '睡衣套装'], ['pijama', 'pajamas', '睡衣'], ['sabahlik', 'robe', '睡袍'], ['gecelik', 'nightgown', '睡裙'], ['ev giyimi', 'loungewear', '家居服'],
  ['ic giyim', 'underwear', '内衣'], ['kulot', 'panties', '内裤'], ['bralet', 'bralette', '文胸'], ['sutyen', 'bra', '文胸'], ['korse', 'shapewear', '塑身衣'], ['body', 'bodysuit', '连体衣'],
  ['corap', 'socks', '袜子'], ['kulotlu corap', 'tights', '连裤袜'], ['sal', 'scarf', '围巾'], ['esarp', 'scarf', '丝巾'], ['bone', 'bonnet', '睡帽'], ['goz bandi', 'eye mask', '眼罩'],
  ['yastik kilifi', 'pillowcase', '枕套'], ['yastik', 'pillow', '枕头'], ['nevresim takimi', 'bedding set', '床上用品四件套'], ['nevresim', 'duvet cover', '被套'], ['carsaf', 'bed sheet', '床单'],
  ['havlu', 'towel', '毛巾'], ['bornoz', 'bathrobe', '浴袍'], ['kirlent', 'cushion cover', '抱枕套'], ['masa ortusu', 'tablecloth', '桌布'], ['perde', 'curtain', '窗帘'],
  ['vakumlu poset', 'vacuum storage bag', '真空压缩袋'], ['vakumlu', 'vacuum', '真空'], ['duzenleyici', 'organizer', '收纳盒'], ['hurc', 'storage bag', '收纳袋'], ['cekmece', 'drawer', '抽屉'],
  ['makyaj cantasi', 'cosmetic bag', '化妆包'], ['canta', 'bag', '包'], ['cuzdan', 'wallet', '钱包'], ['kartlik', 'card holder', '卡包'], ['magsafe', 'magsafe', 'magsafe'],
  ['telefon kilifi', 'phone case', '手机壳'], ['kilif', 'case', '壳'], ['saat kordonu', 'watch band', '表带'], ['kordon', 'strap', '表带'],
  ['pence toka', 'claw clip', '抓夹'], ['toka', 'hair clip', '发夹'], ['sac bandi', 'headband', '发箍'], ['scrunchie', 'scrunchie', '发圈'], ['kolye', 'necklace', '项链'], ['kupe', 'earrings', '耳环'],
  ['bileklik', 'bracelet', '手链'], ['yuzuk', 'ring', '戒指'], ['celik', 'stainless steel', '不锈钢'], ['asetat', 'acetate', '醋酸'], ['silikon', 'silicone', '硅胶'],
  ['makyaj fircasi', 'makeup brush', '化妆刷'], ['makyaj sungeri', 'makeup sponge', '美妆蛋'], ['tirnak', 'nail', '美甲'], ['mutfak', 'kitchen', '厨房'],
  ['kadin', 'women', '女'], ['erkek', 'men', '男'], ['cocuk', 'kids', '儿童'], ['bebek', 'baby', '婴儿'], ["2'li", '2 pack', '2件装'], ["3'lu", '3 pack', '3件装'], ['set', 'set', '套装']
].map(([tr, en, zh]) => ({ tr: norm(tr), en, zh }));

/** Türkçe aramadan İngilizce ve Çince öneri üretir. Bilinmeyen kelimeler İngilizcede aynen kalır, Çincede atlanır. */
export function translate(query) {
  const words = norm(query).split(' ').filter(Boolean);
  const en = [], zh = [], unknown = [];
  for (let i = 0; i < words.length;) {
    let hit = null, len = 0;
    for (let L = Math.min(3, words.length - i); L >= 1 && !hit; L--) {
      const phrase = words.slice(i, i + L).join(' ');
      hit = DICT.find(d => d.tr === phrase); if (hit) len = L;
    }
    if (hit) { en.push(hit.en); if (hit.zh && !zh.includes(hit.zh)) zh.push(hit.zh); i += len; }
    else { en.push(words[i]); if (/^\d/.test(words[i])) zh.push(words[i]); else unknown.push(words[i]); i++; }
  }
  return { en: en.join(' '), zh: zh.join(''), unknown };
}

const enc = encodeURIComponent;
const plus = s => enc(s).replace(/%20/g, '+');

/** Pazar araştırma bağlantıları, gruplu. Fiyat aralığı yalnızca desteklenen sitelere eklenir. */
export function searchLinks({ tr = '', en = '', zh = '', min = 0, max = 0 } = {}) {
  const q = tr.trim(), qe = (en || tr).trim(), qz = (zh || '').trim();
  if (!q && !qe && !qz) return [];
  const price = min > 0 || max > 0 ? `${Math.round(min) || 0}-${Math.round(max) || '*'}` : '';
  const groups = [];
  if (q) {
    groups.push({ title: 'Türkiye pazaryerleri (çok satan sıralı)', links: [
      ['Trendyol', `https://www.trendyol.com/sr?q=${plus(q)}&sst=BEST_SELLER${price ? '&prc=' + price.replace('*', '') : ''}`],
      ['Hepsiburada', `https://www.hepsiburada.com/ara?q=${plus(q)}&siralama=coksatan`],
      ['Amazon Türkiye', `https://www.amazon.com.tr/s?k=${plus(q)}`],
      ['n11', `https://www.n11.com/arama?q=${plus(q)}&srt=SALES_VOLUME`],
      ['Çiçeksepeti', `https://www.ciceksepeti.com/arama?query=${plus(q)}`],
      ['Google Alışveriş', `https://www.google.com/search?tbm=shop&gl=tr&hl=tr&q=${plus(q)}`]
    ] });
    const tag = norm(q).replace(/ /g, '');
    groups.push({ title: 'Talep sinyalleri', links: [
      ['Google Trends (TR, 12 ay)', `https://trends.google.com/trends/explore?geo=TR&date=today%2012-m&q=${enc(q)}`],
      ['Google (yorum ve şikâyet)', `https://www.google.com/search?hl=tr&q=${plus(q + ' yorum şikayet')}`],
      ['Şikayetvar', `https://www.sikayetvar.com/arama?q=${plus(q)}`],
      ['TikTok', `https://www.tiktok.com/search?q=${enc(q)}`],
      ['Instagram etiketi', `https://www.instagram.com/explore/tags/${enc(tag)}/`],
      ['YouTube', `https://www.youtube.com/results?search_query=${plus(q)}`]
    ] });
    groups.push({ title: 'Türkiye toptan karşılaştırma', links: [
      ['Merter / Laleli toptan', `https://www.google.com/search?hl=tr&q=${plus(q + ' toptan merter laleli')}`],
      ['İSTOÇ toptan', `https://www.google.com/search?hl=tr&q=${plus(q + ' toptan istoç')}`],
      ['Toptan fiyat (genel)', `https://www.google.com/search?hl=tr&q=${plus(q + ' toptan fiyat')}`]
    ] });
  }
  const china = [];
  if (qz) china.push(['1688 (Çince)', `https://s.1688.com/selloffer/offer_search.htm?charset=utf8&keywords=${enc(qz)}`]);
  if (qe) china.push(
    ['Alibaba', `https://www.alibaba.com/trade/search?SearchText=${plus(qe)}`],
    ['AliExpress (perakende fiyat sinyali)', `https://www.aliexpress.com/wholesale?SearchText=${plus(qe)}`],
    ['Made-in-China', `https://www.google.com/search?q=${plus('site:made-in-china.com ' + qe)}`],
    ['Global Sources', `https://www.google.com/search?q=${plus('site:globalsources.com ' + qe)}`]
  );
  if (china.length) groups.push({ title: 'Çin tedarik', links: china });
  return groups;
}

/**
 * Katalog araması. q: kelimeler (hepsi geçmeli), "-kelime" hariç tutar, "kategori:ev" gibi önek desteklenmez — filtrelerle yapılır.
 * f: { cats:[], stages:[], decisions:[], scoreMin, marginMin, contribMin, landedMax, weightMax, stock:'var'|'yok'|'kritik', sample, verified }
 */
export function searchCatalog(products, q, f = {}, s, ctx = {}) {
  const raw = String(q ?? '').trim().split(/\s+/).filter(Boolean);
  const inc = raw.filter(t => !t.startsWith('-')).map(norm).filter(Boolean);
  const exc = raw.filter(t => t.startsWith('-') && t.length > 1).map(t => norm(t.slice(1))).filter(Boolean);
  const decisionOf = ctx.decisionOf || (p => p.decision || C.suggest(p, s).decision);
  const out = [];
  for (const p of products) {
    const hay = norm([p.name, p.cat, p.supplier, p.notes, p.source, p.origin, p.decisionNote, p.compliance, p.extId, p.kwEn, p.kwZh, p.priceNote].join(' '));
    if (inc.some(t => !hay.includes(t)) || exc.some(t => hay.includes(t))) continue;
    if (f.cats?.length && !f.cats.includes(p.cat)) continue;
    if (f.stages?.length && !f.stages.map(Number).includes(C.n(p.stage))) continue;
    const dec = decisionOf(p);
    if (f.decisions?.length && !f.decisions.includes(dec)) continue;
    const sc = C.score(p, s).total;
    const b = C.best(C.channels(p, s));
    const landed = C.landed(p, s);
    if (C.n(f.scoreMin) && sc < C.n(f.scoreMin)) continue;
    if (f.marginMin !== undefined && f.marginMin !== '' && (!b || b.margin * 100 < C.n(f.marginMin))) continue;
    if (f.contribMin !== undefined && f.contribMin !== '' && (!b || b.contrib < C.n(f.contribMin))) continue;
    if (C.n(f.landedMax) && landed > C.n(f.landedMax)) continue;
    if (C.n(f.weightMax) && C.n(p.weight) > C.n(f.weightMax)) continue;
    const stockState = ctx.stockState ? ctx.stockState(p) : (C.n(p.stock) > 0 ? 'normal' : 'tukendi');
    if (f.stock === 'var' && !(C.n(p.stock) > 0)) continue;
    if (f.stock === 'yok' && C.n(p.stock) > 0) continue;
    if (f.stock === 'kritik' && !['kritik', 'tukendi'].includes(stockState)) continue;
    if (f.sample && (p.sampleStatus || 'yok') !== f.sample) continue;
    if (f.verified && !p.supplierVerified) continue;
    out.push({ p, score: sc, best: b, landed, decision: dec, stockState });
  }
  const key = {
    score: r => r.score, contrib: r => (r.best ? r.best.contrib : -Infinity), margin: r => (r.best ? r.best.margin : -Infinity),
    landed: r => r.landed, weight: r => C.n(r.p.weight), stock: r => C.n(r.p.stock), stage: r => C.n(r.p.stage),
    name: r => norm(r.p.name), updated: r => String(r.p.updatedAt || r.p.researchDate || '')
  }[f.sort || 'score'] || (r => r.score);
  const dir = f.dir === 'asc' ? 1 : -1;
  out.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  return out;
}

/** Hızlı fırsat hesabı: katalog dışı bir fikir için kanal katkıları. defaults: ayarlardaki satış giderleri. */
export function quick({ china, weight, price, mpPrice }, defaults, s) {
  const p = { china, weight, price, mpPrice: mpPrice || price, ...defaults };
  return { landed: C.landed(p, s), channels: C.channels(p, s), worst: C.best(C.channels(p, s, C.SCENARIOS.kotumser)) };
}
