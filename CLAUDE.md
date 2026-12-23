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

## Yapılacaklar
Rafa kaldırılan ve sıradaki işler: `ROADMAP.md`.

## Yedekler
- Her gece 03:30 (TR) `hp_backup.take_snapshot('daily')` (pg_cron `hp-daily-backup`) tüm otel verilerini
  `hp_backup.snapshots` tablosuna JSON olarak alır. Saklama: günlük 14 gün, Pazar yedekleri 12 hafta, elle alınanlar 90 gün.
- `hp_backup` şeması API'ye kapalıdır (anon/authenticated erişemez). Geri yükleme SQL ile yapılır,
  ör. `jsonb_populate_recordset(null::public.reviews, payload->'reviews')`.
- Dış kopya: özel depo `Tolunaytrn/hotelpulse-backups`, GitHub görevi her gece 04:15 (TR) en son yedeği
  `public.hp_backup_export(p_key)` (anahtar: vault `backup_export_key` = GitHub secret `HP_BACKUP_KEY`) ile çekip
  `daily/YYYY-MM-DD.json.gz` olarak kaydeder.
