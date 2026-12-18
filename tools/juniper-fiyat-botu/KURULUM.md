# Juniper Fiyat Botu – Kurulum ve Kullanım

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

## Excel'den Juniper'e eşleştirme
Her dönemin iki sütunu vardır; bot kişi başı fiyatlar için **2. sütunu** kullanır.

| Juniper kutusu | Çift kişilik oda | SINGLE oda | Oda bazlı (aile) oda |
|---|---|---|---|
| unit | – | – | Double satırı, 1. sütun (yoksa ilk satır) |
| adu | Double | Single | boş (turuncu) |
| 3adu | Triple / 3 Adult | – | 3 Adult |
| chA1 | 2 Adult + 1 CHD | Single + 1 CHD | 2 Adult + 1 CHD |
| chA2 | 2 Adult + 2 CHD | Single + 2 CHD | 2 Adult + 2 CHD |

Excel'de 0 yazan hücre kutuya 0 olarak yazılır. Boş hücre kutuyu boş bırakır.

Odalar sıraya göre değil **isim benzerliğine** göre eşleşir (ör. "ASKA LARA RESORT & SPA MAIN BUILDING ECO ROOM" →
"MAIN BUILDING ECONOMY ROOM" ve "SINGLE MAIN BUILDING ECONOMY ROOM"). Panelin altındaki **Oda eşleştirme** listesinden
yanlış eşleşmeyi düzeltebilirsiniz. Seçiminiz o kontrat için hatırlanır.
