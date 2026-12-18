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

## Otomatik mod (önerilen)
Takvim sayfasında (Accommodation search) sağ üstte **Juniper Otomatik Mod** paneli çıkar.

1. Oteli ve kontratı seçip **Search** yapın. Takvim kontrat başlangıç ayından başlamalı.
2. Panelde **Excel**'i seçin. Bot dönemleri, Min Stay ve Release değerlerini analiz edip özetini gösterir.
3. **Yıl**'ı kontrol edin; test oteli için `2027` yazın.
4. Yapılacakları işaretleyin ve **Başlat**'a basın. Bot şu sırayla çalışır:
   1. **Fiyatlar:** her dönem için Quick Rates Upload'u açar, doldurur ve Save changes'e basar.
   2. **Min Stay:** Restrictions penceresini açar, doldurur ve Add and close'a basar.
   3. **Release:** Release penceresini açar, doldurur ve Add and close'a basar.
   4. **Confirm:** varsayılan olarak her 3 işlemde bir ve en sonda Confirm'e basar. Bekleyen liste büyüyünce Juniper yavaşladığı için böyle.
      Sayıyı panelden değiştirebilirsiniz (0 = sadece en sonda). Juniper "çok fazla bekleyen değişiklik" uyarısı verirse de araya Confirm girer.
5. "İlk dönemi kaydetmeden önce durup kontrol ettir" işaretliyse (varsayılan), bot ilk dönemi doldurup durur.
   Quick Rates penceresindeki kutuları ve oda eşleştirmesini kontrol edin, sonra **Devam et**'e basın. Kalan her şeyi bot yapar.
6. **Durdur** ile istediğiniz an durdurabilirsiniz. Bir hata olursa bot durur ve nedenini yazar.
   Sorunu giderip **Kaldığı yerden devam**'a basın.

Bot her adımdan sonra işlemin "Actions pending to confirm" listesine eklendiğini kontrol eder. Eklenmediyse durur.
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
