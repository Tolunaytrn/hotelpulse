# Juniper Fiyat Botu – Kurulum ve Kullanım

*Made by Tolunay Turan*

Excel'deki kontrat fiyatlarını Juniper Extranet'teki **Quick Rates Upload** penceresine işleyen Chrome eklentisi.
Girişi siz yaparsınız; bot sadece açık olan pencereyi doldurur. Şifre istemez, hiçbir yere veri göndermez.

## Kurulum (bir kerelik)
1. `juniper-fiyat-botu.zip` dosyasını bir klasöre çıkarın (ör. `Belgeler\juniper-fiyat-botu`). Klasörü silmeyin.
2. Chrome'da adres çubuğuna `chrome://extensions` yazın.
3. Sağ üstten **Geliştirici modu**nu açın.
4. **Paketlenmemiş öğe yükle**'ye basın ve çıkardığınız klasörü seçin (içinde `manifest.json` olan klasör).
5. Listede "Juniper Fiyat Botu" görünür. Bu kadar.

Güncelleme gelirse: klasördeki dosyaları yenileriyle değiştirip `chrome://extensions` sayfasında eklentinin ↻ düğmesine basın.

## Kullanım
1. Juniper Extranet'e girin, oteli ve kontratı açın, **Quick Rates Upload**'a basın.
2. Pencerenin sağ üstünde **Juniper Fiyat Botu** paneli çıkar.
3. **Excel dosyası**: fiyat Excel'ini seçin (ilk seferde; sonra hatırlanır).
4. **Yıl**: boş bırakırsanız Excel'deki tarihler kullanılır. Test oteli için `2027` yazın.
5. **Dönem**: bot sıradaki doldurulmamış dönemi seçili getirir.
6. **Bu dönemi doldur**'a basın. Bot:
   - tarih aralığını ekler,
   - her odanın kutularını Excel'den doldurur (yeşil çerçeve),
   - Excel'de karşılığı olmayan kutuları boş bırakır (turuncu çerçeve).
   Kutunun üzerine gelince değerin Excel'in hangi satırından alındığı yazar.
7. Kontrol edin → **Save changes** → ana sayfada **Confirm**.
8. Sonraki dönem için Quick Rates Upload'u tekrar açıp 6. adımdan devam edin.

## Release ve Min Stay
Takvim sayfasının (Accommodation search) sağ altında **Release / Min Stay** paneli çıkar.
Excel'deki "Release" ve "Min Stay" satırları okunur. Değeri aynı olan art arda dönemler tek tarih aralığında birleştirilir.
Örneğin Release 5-5-5-10-10… ise iki satır çıkar.

1. Excel'i seçin (fiyat panelinde seçtiyseniz burada da görünür) ve **Yıl**'ı kontrol edin.
2. Takvimde kontratın **ilk günündeki** "Release/cut-off" hücresine tıklayın.
   Av. allotment'ı boş olan günlerde pencere açılmaz.
3. Panelde ilk satırın **Doldur** düğmesine basın. Bot başlangıç/bitiş tarihini, tüm günleri, tüm odaları ve gece sayısını yazar.
4. Kontrol edin ve **Add and close**'a basın. Diğer satırlar için 2–4'ü tekrarlayın. En sonda **Confirm**'e basın.
5. Min Stay / Max Stay değerleri listede görünür ama şimdilik elle girilir:
   Restrictions → All → Minimum stay restriction → From/To → Add → Add and close.

## Excel'den Juniper'e hesaplama
Bot her dönemin **toplam oda fiyatlarını** okur (dönemin ilk sütunu) ve Juniper'e yazılacak farkları kendisi hesaplar.
Excel'de fark sütunu olması gerekmez.

| Juniper kutusu | Çift kişilik oda | SINGLE oda | Oda bazlı (aile) oda |
|---|---|---|---|
| unit | – | – | 2 yetişkin toplamı (yoksa ilk satır) |
| adu | Double ÷ 2 | Single | boş (turuncu) |
| 3adu | Triple − Double | – | 3 Adult − 2 Adult |
| chA1 / chB1 | (Double + 1 çocuk) − Double | (Single + 1 çocuk) − Single | (2 AD + 1 çocuk) − 2 AD |
| chA2 / chB2 | (Double + 2 çocuk) − (Double + 1 çocuk) | (Single + 2 çocuk) − (Single + 1 çocuk) | aynı mantık |

**Çocuk yaş aralıkları** Juniper'deki kontrattan okunur (ör. A: 0-6, B: 7-11). Excel'deki satırın yaş aralığı
etikette "(2-11,99)" ya da yanındaki hücrelerde "0-06,99" olarak yazabilir. "0-11,99" gibi iki aralığı da kapsayan
yaş, ikisine de uyar.

Renkler: yeşil = yazıldı, turuncu = Excel'de o doluluğun satırı yok (boş bırakıldı), kırmızı = çocuk fiyatı yetişkin
kişi başı fiyattan yüksek çıktı (Excel formülünü kontrol edin).

Odalar sıraya göre değil **isim benzerliğine** göre eşleşir (ör. "ASKA LARA RESORT & SPA MAIN BUILDING ECO ROOM" →
"MAIN BUILDING ECONOMY ROOM" ve "SINGLE MAIN BUILDING ECONOMY ROOM"). Panelin altındaki **Oda eşleştirme** listesinden
yanlış eşleşmeyi düzeltebilirsiniz. Seçiminiz o kontrat için hatırlanır.
