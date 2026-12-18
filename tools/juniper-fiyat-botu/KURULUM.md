# Juniper Fiyat Botu – Kurulum ve Kullanım

*Made by Tolunay Turan*

Excel'deki kontrat fiyatlarını Juniper Extranet'teki **Quick Rates Upload** penceresine işleyen Chrome eklentisi.
Girişi siz yaparsınız; bot sadece açık olan pencereyi doldurur. Juniper şifrenizi istemez ve Juniper verinizi
hiçbir yere göndermez. Yalnızca lisans doğrulaması için (aşağıya bakın) bir cihaz kodu ve yazdığınız otel adı
lisans sunucusuna gönderilir.

## İzin / lisans
Eklenti ilk açıldığında panelde **"Bu cihaz için izin iste"** çıkar. Otel/firma adını yazıp **İzin iste**'ye basın.
İstek yöneticiye düşer; yönetici **onayladıktan** sonra eklenti çalışır. Onaylanana kadar **Yeniden kontrol et**'e
basarak durumu tazeleyebilirsiniz.

- Her bilgisayar ayrı onaylanır. Dosyalar başka bir bilgisayara kopyalanırsa o cihaz yeniden izin istemek zorundadır.
- Yöneticinin cihazınızı tanıması için paneldeki **Cihaz kodu**'nu (6 hane) söyleyin.
- İnternet gereklidir; eklenti açılışta ve iş başlarken izni kontrol eder (kısa süreli internet kesintisine toleranslıdır).

## Kurulum (bir kerelik)
1. `juniper-fiyat-botu.zip` dosyasını bir klasöre çıkarın (ör. `Belgeler\juniper-fiyat-botu`). Klasörü silmeyin.
2. Chrome'da adres çubuğuna `chrome://extensions` yazın.
3. Sağ üstten **Geliştirici modu**nu açın.
4. **Paketlenmemiş öğe yükle**'ye basın ve çıkardığınız klasörü seçin (içinde `manifest.json` olan klasör).
5. Listede "Juniper Fiyat Botu" görünür. Bu kadar.

Güncelleme gelirse: klasördeki dosyaları yenileriyle değiştirip `chrome://extensions` sayfasında eklentinin ↻ düğmesine basın.

## Otomatik mod (önerilen)
Takvim sayfasında (Accommodation search) sağ üstte **Juniper Otomatik Mod** paneli çıkar.

1. Oteli ve kontratı seçip **Search** yapın. Takvim kontrat başlangıç ayından başlamalı.
2. Panelde **Excel**'i seçin. Başka bir şey yapmanız gerekmez.
   Bot Excel'i analiz eder ve 5 saniye sonra kendiliğinden başlar. Bu sürede **İptal**'e basabilir ya da **Yıl**'ı değiştirebilirsiniz.
3. Bot şu sırayla çalışır:
   1. **Fiyatlar:** her dönem için Quick Rates Upload'u açar, doldurur ve Save changes'e basar.
   2. **Min Stay:** Restrictions penceresini açar, doldurur ve Add and close'a basar.
   3. **Release:** Release penceresini açar, doldurur ve Add and close'a basar.
   4. **Confirm:** her 3 işlemde bir ve en sonda Confirm'e basar. Sayıyı panelden değiştirebilirsiniz (0 = sadece en sonda).
   - **Donarsa:** Juniper bir adımda yanıt vermezse bot sayfayı kendisi yeniler (F5). Takvim yüklenince bekleyen
     işlemleri onaylar ve son Confirm'den sonraki adımları tekrar yaparak devam eder; sizin bir şey yapmanız gerekmez.
     Aynı yerde art arda iki kez takılırsa durur ve sebebini yazar.
   5. **Kontrol:** en sonda takvimdeki fiyat hücrelerini gün gün kontrol eder.
      Boş kalan dönem varsa o dönemi tekrar girip onaylar (en fazla 2 deneme). Hâlâ boş gün kalırsa tarihleri listeler.
4. **Durdur** ile istediğiniz an durdurabilirsiniz. Bir hata olursa bot durur ve nedenini yazar.
   Sorunu giderip **Kaldığı yerden devam**'a basın.

Bot her adımdan sonra işlemin "Actions pending to confirm" listesine eklendiğini kontrol eder. Eklenmediyse durur.
İlk dönemde durup kontrol ettirmek isterseniz paneldeki "İlk dönemi kaydetmeden önce durup kontrol ettir" kutusunu işaretleyin.
Oda eşleştirmesi Quick Rates penceresindeki **Juniper Fiyat Botu** panelinden düzeltilir; düzeltme hatırlanır.

## Elle kullanım (tek dönem)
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
Fiyat panelinin altındaki **4. Release / Min Stay** bölümündedir.
Bot Excel'deki "Release" ve "Min Stay" (varsa "Max Stay") satırlarını okur.
Değeri aynı olan art arda dönemleri tek tarih aralığında birleştirir; örneğin Release 5-5-5-10-10… ise iki satır çıkar.

1. Quick Rates Upload penceresi açıkken satırdaki **Doldur**'a basın.
2. Bot takvimde kontratın ilk gününe tıklayıp Release ya da Restrictions penceresini açar. Ardından tarih aralığını, tüm günleri, tüm odaları (All) ve gece sayısını yazar. Min Stay için "Minimum stay restriction" seçilir.
3. Açılan pencerede kontrol edip **Add and close**'a basın. Fiyat penceresine geri dönersiniz.
4. Sıradaki satır için tekrarlayın. En sonda ana sayfada **Confirm**'e basın.

Pencere açılmazsa, örneğin kontratın ilk gününde allotment yoksa ya da o ay takvimde görünmüyorsa, bot bunu yazar.
O zaman takvimde allotment olan bir güne kendiniz tıklayıp pencereyi açın ve **Doldur**'a tekrar basın. Açık pencere varsa bot onu kullanır.

## Desteklenen Excel formatları
1. **Sütun formatı**: Tarihler üst satırlarda, altında her oda için doluluk satırları (ör. "2 Adult", "2 AD + 1 CHD (2-11,99)").
2. **Tablo formatı**: Her satırda bir oda ve bir dönem bulunur. Sütunlar şunlardır: Room type, From, Till ve doluluk kodları
   (DBL, SNG, TRP, DBL+1CHD 0-2 ...). Hücrelerde "84,84" gibi metin ve "01.04.27" gibi tarihler olabilir.
   Tablonun altındaki indirim (EB) tabloları dikkate alınmaz. **Release**, **Min Stay** (ya da **Nights**) ve **Max Stay**
   sütunları doluysa bot bunları dönem dönem okur ("??" boş sayılır). "3-99" gibi değerde 3 = Min Stay; "5-14" gibi
   değerde 14 Max Stay olarak da girilir. "Min 3", "3 gece" gibi yazımlar da okunur. Başlık adları: Release / Release Days /
   Cut Off, Min Stay / Min Night / MLOS / Nights, Max Stay.
   Fiyat tablosundan ayrı bir kısıt tablosu da olabilir (ör. Room | Date From | Date To | Min Stay | Release); bot onu
   kendi tarihleriyle girer.

**Excel'de Release / Min Stay yoksa:** Otomatik mod panelinde "Excel'de yok →" satırına gece/gün sayısını yazın
(ör. Min Stay 3, Release 7). Bu değer Excel'deki tüm dönemlere girilir. Böyle bir Excel seçildiğinde bot 5 yerine
15 saniye bekler; kutuya tıkladığınızda geri sayım durur. Değerleri yazdıktan sonra **Başlat**'a basın.

Bot formatı kendisi tanır. **Yeni bir Excel seçildiğinde** eski plan ve eski ilerleme silinir; aynı adlı dosyayı
düzeltip tekrar seçseniz de yeni dosya okunur. Excel okunamazsa eski plan kullanılmaz, hata gösterilir.

## Excel'den Juniper'e hesaplama
Bot her dönemin **toplam oda fiyatlarını** okur (dönemin ilk sütunu) ve Juniper'e yazılacak farkları kendisi hesaplar.
Excel'de fark sütunu olması gerekmez.

| Juniper kutusu | Çift kişilik oda | SINGLE oda | Oda bazlı (aile) oda |
|---|---|---|---|
| unit | – | – | 2 yetişkin toplamı (yoksa ilk satır) |
| adu | Double ÷ 2 | Single | boş (turuncu) |
| 3adu | Triple − Double (Triple satırı yoksa "TRPL + 1 CHD" − Double: 3+0 ve 3+1 aynı fiyat) | – | 3 Adult − 2 Adult |
| chA1 / chB1 | (Double + 1 çocuk) − Double | (Single + 1 çocuk) − Single | (2 AD + 1 çocuk) − 2 AD |
| chA2 / chB2 | (Double + 2 çocuk) − (Double + 1 çocuk) | (Single + 2 çocuk) − (Single + 1 çocuk) | aynı mantık |

**Çocuk yaş aralıkları** Juniper'deki kontrattan okunur (ör. A: 0-6, B: 7-11). Excel'deki satırın yaş aralığı
etikette "(2-11,99)" ya da yanındaki hücrelerde "0-06,99" olarak yazabilir. "0-11,99" gibi iki aralığı da kapsayan
yaş, ikisine de uyar. Juniper bandına birden fazla Excel aralığı düşerse (ör. Excel 0-2 ve 3-6, Juniper A: 2-6), bandı en çok kapsayan aralık kullanılır.

Renkler: yeşil = yazıldı, turuncu = Excel'de o doluluğun satırı yok (boş bırakıldı), kırmızı = çocuk fiyatı yetişkin
kişi başı fiyattan yüksek çıktı (Excel formülünü kontrol edin).

Odalar sıraya göre değil **isim benzerliğine** göre eşleşir (ör. "ASKA LARA RESORT & SPA MAIN BUILDING ECO ROOM" →
"MAIN BUILDING ECONOMY ROOM" ve "SINGLE MAIN BUILDING ECONOMY ROOM"). Panelin altındaki **Oda eşleştirme** listesinden
yanlış eşleşmeyi düzeltebilirsiniz. Seçiminiz o kontrat için hatırlanır.
