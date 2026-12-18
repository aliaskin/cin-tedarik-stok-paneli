# Ürün Ticaret Merkezi (Çin tedarik stok paneli)

Çin'den Türkiye'ye ürün tedarik projesinin araştırma, karar ve stok paneli. Vercel'de statik sayfa + iki/üç sunucu fonksiyonu olarak çalışır; veriler Vercel Blob özel deposunda (`private/app-data.json`) tutulur.

## Hesap varsayımları
- **Gelmiş maliyet** = (Çin alış USD + ambalajlı ağırlık kg × 16 USD/kg) × USD/TRY. 16 USD/kg Çin'den depoya teslimdir; gümrük, ilave vergi ve KDV içindedir. Ayarlar'dan değiştirilebilir.
- Kendi depo var: depo kirası / fulfillment gideri yok.
- Satış tarafı kanal bazında düşülür: kendi site (ödeme komisyonu, reklam, kargo, paket, iade payı), pazaryeri (komisyon, kargo+hizmet, paket, iade payı), B2B toptan (paket).
- Üç senaryo: kötümser (alış +%10, kur +%5, satış −%10, reklam +%30, iade ×1,5), normal, iyimser (alış −%8, satış +%5, reklam −%20, iade ×0,7).
- **100 puan**: talep 25, kârlılık 20 (otomatik), rekabet 10, tedarikçi 10, stok dönüşü 10, lojistik 10 (otomatik), B2B 5, iade/kalite riski 5, pazarlanabilirlik 5.
- **Karar önerisi** (SATIN AL / NUMUNE AL / BEKLET / ELE): talep kanıtı zayıfsa SATIN AL çıkmaz; SATIN AL için puan ≥70, kötümser senaryoda kâr, talep ≥3/5, doğrulanmış tedarikçi ve onaylı numune gerekir. Kullanıcının elle verdiği karar her zaman önceliklidir.

## Ekranlar
- **Ürün ara:** katalogda kelime + filtre (kategori, aşama, karar, stok durumu, en az puan/marj/katkı, en çok maliyet/ağırlık, numune, doğrulanmış tedarikçi) ve sıralama; `-kelime` hariç tutar. Pazarda ara: Türkçe ürün adından İngilizce (Alibaba) ve Çince (1688) anahtar kelime önerisi; Trendyol, Hepsiburada, n11 (çok satan sıralı), Amazon TR, Google Trends, TikTok, Instagram, Şikayetvar, Merter/Laleli/İSTOÇ toptan ve Çin tedarik bağlantıları. Hızlı fırsat hesabı, huniye ekleme, kayıtlı aramalar.
- **Huni / Ürünler / Ürün kartı:** aşamalar, 100 puan, karar önerisi, kanal ve senaryo tablosu, ürün bazında stok-satış geçmişi.
- **Stok ve sipariş:** stok defteri (giriş, satış, iade, fire, sayım düzeltmesi), Çin siparişleri (taslak → verildi → üretimde → yolda → depoda; depoya gelince stok girişi ve gerçek birim maliyet), kritik stok ve yeniden sipariş noktası = günlük satış × (tedarik süresi + emniyet günü), sipariş önerisi (MOQ dikkate alınır).
- **Satışlar:** kanal bazında satış kaydı, iade (iade tutarı, iade kargosu, stoğa dönüş), 30 günlük kanal performansı, CSV.

## Araştırma verisini içe aktarma
"İçe aktar" sekmesi `cin-arastirma/` klasöründeki CSV/JSON dosyalarını (ör. `urun-arastirmasi-*.json`, `birim-ekonomi-*.csv`) okur. Tanınan sütunlar: `urun/aday`, `kategori`, `agirlik_kg`, `cin_alis_usd_tahmin`, `satis_fiyati_tl`, `satis_fiyati` (aralık metni), `trendyol_komisyon`, `asama`, `sonuc`, `karar`, `neden`, `puan_100`, `id/no`. Aynı ürün (kod veya isim) güncellenir; elle verilen kararlar ve stok korunur.

## Güvenlik
- Vercel Authentication (Deployment Protection) paneli korur.
- İsteğe bağlı ikinci katman: Vercel'de `PANEL_TOKEN` ortam değişkeni tanımlanırsa API her istekte `X-Panel-Token` ister (Ayarlar → Panel anahtarı).
- Yazma isteklerinde başka siteden gelen `Origin` reddedilir; veri şeması ve boyutu sunucuda doğrulanır.
- Sıkı CSP (`script-src 'self'`), `X-Frame-Options: DENY`, `nosniff` başlıkları `vercel.json` içinde. Arayüzde satır içi `onclick` yok; tüm kullanıcı verisi HTML'e kaçışlı yazılır.
- Fotoğraflar tarayıcıda 1600 px JPEG'e küçültülür, sunucuda tür imzası kontrol edilir, özel blob'dan `/api/photo` ile gösterilir.

## Geliştirme
```
npm test
```
`assets/calc.js` (maliyet, puan, karar, içe aktarma), `assets/search.js` (arama, çeviri sözlüğü, bağlantılar) ve `assets/stock.js` (stok, satış, iade, sipariş) tarayıcıdan bağımsız test edilir.
