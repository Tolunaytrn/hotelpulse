# HotelPulse – çalışma düzeni

Uygulama tek dosya: `index.html` (GitHub Pages, `main` dalından yayınlanır).

## İki site
- Canlı (müşteriler): `https://tolunaytrn.github.io/hotelpulse/` → `index.html`
- Deneme (beta): `https://tolunaytrn.github.io/hotelpulse/beta/` → `beta/index.html`

Kod aynıdır; beta olduğunu URL'den anlar (`IS_BETA_SITE`). Beta'da mor uyarı şeridi çıkar
ve sadece yönetici ile "Test oteli" (`features.beta`) işaretli oteller giriş yapabilir.

## Akış
1. Yeni özellikler sadece `beta/index.html` dosyasında geliştirilir ve `main`'e gönderilir.
2. Kullanıcı beta'da onaylayınca: `cp beta/index.html index.html` ile canlıya taşınır.
3. Küçük acil düzeltmeler her iki dosyaya da uygulanır.

## Özellik anahtarları
- `hotels.features` (jsonb). Sadece yönetici değiştirebilir (trigger `hotels_guard_features`).
- Kayıt listesi: `FEATURES` dizisi. Kodda `hasFeature('anahtar')` ile kontrol edilir.
- Yönetici paneli → otel → Düzenle → "Özellikler & Deneme Erişimi".

## Veritabanı
Beta ve canlı aynı Supabase projesini kullanır. Şema değişiklikleri sadece ekleme
şeklinde yapılır (yeni kolon/tablo); canlı sürümün kullandığı hiçbir şey silinmez.
