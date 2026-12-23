# HotelPulse – yapılacaklar listesi

## Rafta (sonra ele alınacak)

### 1. Gelen Mesajlar: WhatsApp hattı
Hazır olan: beta ekranı (özellik anahtarı `inbox`), sunucu fonksiyonu `hp-inbox`, tablolar.
Kalan:
- Meta'da (developers.facebook.com) uygulama aç, WhatsApp ürününü ekle, yeni numarayı doğrula
  (numara başka bir WhatsApp'ta kayıtlı olmamalı; Meta işletme doğrulaması isteyebilir).
- Webhook: `https://zyzdbnaekyovbtsoqtcy.supabase.co/functions/v1/hp-inbox`, `messages` alanına abone ol.
- Supabase Edge Function secrets: `WA_VERIFY_TOKEN`, `META_APP_SECRET`.
- Phone Number ID'yi otele bağla (yönetici → Gelen Mesajlar → Bağlı hesaplar).

### 2. Gelen Mesajlar: Outlook e-postaları
Kalan:
- portal.azure.com → App registrations → New registration
  (hesap türü: "Any Entra ID tenant + personal Microsoft accounts").
- Redirect URI (Web): `https://zyzdbnaekyovbtsoqtcy.supabase.co/functions/v1/hp-inbox/outlook-callback`
- Client secret oluştur → Supabase secrets: `MS_CLIENT_ID`, `MS_CLIENT_SECRET`.
- GM her adres için "Outlook hesabı bağla" (kurumsal M365'te BT yöneticisi onayı gerekebilir).

### 3. Gelen Mesajlar: canlıya alma
- WhatsApp/Outlook gerçek mesajla denendikten sonra `cp beta/index.html index.html`.
- Birim şefi sadece kendi biriminin mesajını görsün kuralını veritabanı (RLS) seviyesine de taşı.
- İsteğe bağlı: HotelPulse içinden mesajlara cevap verme.

### 4. Altyapı
- Supabase Pro'ya geç (ilk ödeme ya da 2. otel gelince) ve projeyi Frankfurt'a (eu-central-1) taşı.
  Şu an Tokyo'da; Türkiye'den gecikme yüksek.
- Alan adı al (ör. hotelpulse.com.tr) ve siteyi bağla.
- Lisans projesini (`ext_` tabloları) HotelPulse'tan ayrı tut.

### 5. LAREN
- Sunum için doldurulan demo verilerini temizle (yorumlar kalacak). Geri dönüş: `hotel_data_backups` id=1.

## Tamamlananlar (Aralık 2026)
- Mobilde yorum tarihi, yorumların yazıldığı tarihe göre sıralama, "Yeni" etiketi, canlı yorum akışı
- Beni hatırla (mobilde sürekli şifre istemiyor)
- İş emirlerinin anlık senkronu ve ilgili birime anında düşmesi
- Telefon ana ekranına uygulama simgesi
- Günlük yedek (Supabase içi) + gece dış yedek (`hotelpulse-backups` özel depo)
- Apify Starter paketi (aylık limit 19 $)
