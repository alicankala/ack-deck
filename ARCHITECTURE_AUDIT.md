# ACKDeck Mimari Denetim Raporu

**Denetim Tarihi:** 18 Aralık 2026  
**Kapsam:** Masaüstü (`src/`), Mobil (`mobile/src/`), Ortak Katman (`shared/`), Rust (`src-tauri/`), Cloudflare Worker (`cloud/`), Testler ve Doğrulama Scriptleri  
**Yöntem:** Salt-okunur kaynak kod incelemesi — hiçbir uygulama kodu değiştirilmemiştir.

---

## 1. Yönetici Özeti ve Kod Tabanı Envanteri

ACKDeck'in temel mühendislik omurgası (üç katmanlı masaüstü depolama, günlük tabanlı geri yükleme, salt-okunur ACK AI güvenlik katmanı, CSS `!important` disiplini, sıfır bağımlılıklı CDP E2E altyapısı) **sağlamdır**. Ancak proje ~97,5 bin satıra ulaşırken iki temel gerilim belirginleşmiştir:

1. **Çift UI Karar Sızıntısı ve Senkronizasyon Asimetrisi:** Veri doğrulama kurallarının çoğu `shared/` altında birleşmiş olsa da, UI karar kuralları (filtreleme, sayaç, aksiyon görünürlüğü, form varsayılanları) ve bazı ayar senkronizasyonları Masaüstü, Mobil ve Bulut arasında parça parça ayrışmıştır.
2. **Merkezi Hub Şişmesi ve Test Kör Noktaları:** Yeni bir senkronize alan veya kart davranışı eklemek hâlâ 8–13 dosyayı (ve 30+ importlu merkezi kabukları) etkilemektedir. Bazı üretim yolları (`/api/media-releases`, Dosya Çevirici, `.exe` başlatıcı) test kapsamasından kaçtığı için canlıda kırık veya sessizce başarısız durumdadır.

### Katman Metrikleri (`ReadAllLines` kesin sayımı)

| Katman | Dosya | Satır | En Büyük / Sınır Üstü Dosyalar |
| :--- | ---: | ---: | :--- |
| Masaüstü (`src/`) | 173 | 33.354 | `src/styles/media-tracker.css` (698), `PrayerGuideModal.tsx` (622) |
| Mobil (`mobile/src/`) | 80 | 21.116 | `mobile-media-filters.css` (742), `mobileAppHelpers.ts` (611), `MobileSettings.tsx` (601) |
| Ortak (`shared/`) | 86 | 20.163 | `prayerGuide.css` (1.144), `prayerGuideData.ts` (971, veri), `StudyProgramPanel.tsx` (780), `studyPrograms.css` (759) |
| Rust (`src-tauri/src/`) | 24 | 7.002 | `gemini.rs` (817), `reminders.rs` (606), `portable_backup.rs` (596) |
| Cloudflare (`cloud/src/`) | 23 | 5.465 | `matches.ts` (559), `reminders.ts` (524), `syncRoutes.ts` (512) |
| Testler (`tests/`, `mobile/tests/`, `cloud/tests/`) | 25 | 9.226 | `tests/core.test.mjs` (2.636), `mobile.test.mjs` (1.466), `worker.test.mjs` (1.179) |
| Scriptler (`scripts/`) | 7 | 1.251 | `scripts/e2e-check.mjs` (717), `scripts/visual-check.mjs` (267) |
| **Toplam** | **418** | **97.577** | **Satır tavanı aşan aktif kod/CSS: 7 dosya** (`prayerGuideData.ts` statik veri hariç) |

### Bulgu Özeti

| Öncelik | Doğrulanmış Hata / Tutarsızlık | Potansiyel Risk / Mimari Borç |
| :--- | :---: | :---: |
| **P0** (Canlıda bozuk kritik özellik) | **1** | 0 |
| **P1** (Veri kaybı / sessiz ezme / kritik tutarsızlık) | **17** | **2** |
| **P2** (Orta düzey hata / parite kayması / mimari borç) | **11** | **8** |
| **P3** (Küçük hata / temizlik / hijyen) | **4** | **4** |

---

## 2. Doğrulanmış Hatalar, Veri Riskleri ve Platform Tutarsızlıkları

> Bu bölüm yalnızca kaynak kodda satır satır doğrulanmış, mevcut durumda gerçekleşen hataları, veri risklerini ve platform tutarsızlıklarını içerir.

### P0 — Kritik (Üretimde Tamamen Çalışmayan Özellik)

#### [P0-1] Yaklaşan Dizi Bölümleri ve Dizi Push Bildirimleri Var Olmayan `records.kind='media'` Tablosunu Sorguluyor
- **Dosyalar & Satırlar:** `cloud/src/mediaReleases.ts:104-106`, `cloud/migrations/0001_phone.sql:5`, `cloud/migrations/0008_media_and_attendance.sql:2`, `cloud/src/sync.ts:12,46`, `cloud/src/reminders.ts:459-504`, `mobile/src/MobileMediaTracker.tsx:90-101,442-471`
- **Somut Kanıt:** `collectUpcomingMediaReleases` şu sorguyu çalıştırıyor: `SELECT id, data FROM records WHERE kind='media' AND deleted=0 ORDER BY updated_at DESC LIMIT 60`. Oysa `records` tablosu yalnızca `CHECK(kind IN ('tasks','notes'))` tutar; Koleksiyon kayıtları `media_items` tablosunda `kind='mediaItems'` olarak saklanır. Fonksiyon ayrıca `ensureSyncTables(env)` çağrısı yapmaz.
- **Kullanıcı Etkisi:** `GET /api/media-releases` üretimde **her zaman `[]` döner**. Mobildeki "Yaklaşan Yeni Bölümler" şeridi ve günlük 10:00–10:20 TRT yeni bölüm push bildirimleri tamamen ölüdür.
- **Önerilen Kademeli Çözüm:** `await ensureSyncTables(env)` çağırıp sorguyu `SELECT id, data FROM media_items WHERE kind='mediaItems' AND deleted=0 ORDER BY updated_at DESC LIMIT 60` olarak düzelt; `cloud/tests/worker.test.mjs` içine gerçek D1 testi ekle.
- **Değişiklik Riski:** Düşük.

---

### P1 — Yüksek (Veri Kaybı / Sessiz Ezme / Kritik Davranış ve Güvenlik Kırıkları)

#### [P1-1] Yedek Geri Yükleme Sonrası Telefon Eşitleme Açıldığında Yeni Bulut/Mobil Kayıtlar Sessizce Silinebiliyor
- **Dosyalar & Satırlar:** `src/usePhoneCompanion.ts:187`, `src/phoneSync.ts:166-170`, `src/components/Settings.tsx:136-139`, `src/components/PhoneSettings.tsx:130-133`
- **Somut Kanıt:** `ack-data-restored` olayında `usePhoneCompanion.ts:187` eşitlemeyi durdurup `phone-restore-review.v1` bayrağını yazar ancak `ack-deck.phone-sync.v1` (`base`, `cursor`, `queue`, `conflicts`) verisini sıfırlamaz. Kullanıcı sonradan eşitlemeyi yeniden açtığında `phoneSync.ts:168-169`, geri yüklenen eski yerel kayıtları **geri yükleme öncesi `state.base`** ile karşılaştırır. Yedekten sonra mobil/bulutta oluşturulan kayıtlar `state.base` içinde olup yerelde olmadığı için `{ deleted: true, baseVersion: baseline.version }` olarak kuyruğa alınır; `baseVersion` sunucuyla eşleştiği için çakışma çıkmadan bulut/mobil kayıtları silinir.
- **Kullanıcı Etkisi:** Eski bir yedeği geri yükleyip Telefon Eşitleme'yi açmak, yedek tarihinden sonra mobilde eklenen veya güncellenen kayıtları uyarı vermeden silebilir ya da eskiye döndürebilir.
- **Önerilen Kademeli Çözüm:** Başarılı geri yükleme tamamlandığında `ack-deck.phone-sync.v1` durumunu sıfırla (`cursor: 0, base: {}, queue: [], conflicts: []`), böylece farklar sessiz silme yerine çakışma/birleştirme olarak yüzeye çıksın.
- **Değişiklik Riski:** Düşük–Orta (`phoneSync` birim testleriyle doğrulanmalı).

#### [P1-2] Masaüstü Çıkışında Doğrudan `app.exit(0)` Çağrısı Asenkron IndexedDB/Disk Yazımlarını Kesiyor
- **Dosyalar & Satırlar:** `src-tauri/src/desktop.rs:211-213, 280-281, 424-425`, `src/unlimitedStorage.ts:254-301, 311-315`, `src/conversationStore.ts:172-176`
- **Somut Kanıt:** Tepsi "Çıkış", `CloseRequested` (tepsiye küçültme kapalıyken) ve `window_close` yollarının tamamı `send_offline_beacon` ardından anında `app.exit(0)` çağırır. `unlimitedStorage.ts` büyük yazımları bellek içi `Map`'ten IndexedDB ve `save_unlimited_store` disk dosyasına asenkron aktarır (`pagehide`/`beforeunload` async `await` bekleyemez; 5 MB üstü kayıtlarda `PENDING_KEY` `QuotaExceededError` sessizce yutulur). `conversationStore.ts` de asenkron kuyruk kullanır.
- **Kullanıcı Etkisi:** Büyük bir kayıt veya AI sohbeti kaydedildikten hemen sonra uygulamadan çıkıldığında son yazım sessizce kaybolabilir.
- **Önerilen Kademeli Çözüm:** Rust çıkışta `"ack-before-exit"` olayı yayınlayıp WebView'dan `Promise.allSettled([flushStorage(...), flushConversationWrites()])` sonrası `confirm_app_exit` onayı beklesin; uygulama asılı kalmasın diye Rust tarafında ~1,5 sn kesin zaman aşımı ile `app.exit(0)` garantilensin.
- **Değişiklik Riski:** Düşük–Orta (kapanış zaman aşımı güvenliği zorunlu).

#### [P1-3] Masaüstü Heartbeat, Mobilde Değiştirilen `studyReminders` ve `match-preferences` Ayarlarını Sessizce Eziyor
- **Dosyalar & Satırlar:** `cloud/src/routes/syncRoutes.ts:360-401, 418-424, 427-438, 490-509`, `src/phoneSync.ts:255-259`, `src/usePhoneCompanion.ts:72-104`, `mobile/src/useMobileSync.ts:147-166`
- **Somut Kanıt:** Mobil, ders hatırlatma sürelerini `POST /api/study-reminders` ve maç bildirim tercihlerini `POST /api/match-preferences` ile `desktop_state` tablosuna yazar. Ancak `syncRoutes.ts:360-401` masaüstünden gelen `studyReminders` ve `notificationPreferences` verilerini zaman damgası (`updatedAt`) karşılaştırmadan koşulsuz üzerine yazar (aynı dosyadaki `prayerConfig` L350-357 ve `noteOrder` L328-347'nin aksine) ve heartbeat yanıtında (`:418-424`) bunları masaüstüne geri dönmez.
- **Kullanıcı Etkisi:** iPhone'da yapılan ders hatırlatma veya maç bildirimi değişiklikleri en geç 30 sn içinde (veya masaüstü açıldığında) eski PC ayarlarına geri döner.
- **Önerilen Kademeli Çözüm:** `prayerConfig` ve `noteOrder` için zaten kanıtlanmış olan `{ ..., updatedAt }` LWW desenini `studyReminders` ve `notificationPreferences` için de uygula; kazanan değerleri `/api/heartbeat` yanıtıyla masaüstüne döndür.
- **Değişiklik Riski:** Düşük–Orta (eski bare-array formatı için geriye dönük uyumlu okuma korunmalı).

#### [P1-4] Bulut Hatırlatma Cron'unda `LIMIT 5` Kuyruk Açlığı (Starvation) Aktif Kanalı Kalıcı Kilitliyor
- **Dosyalar & Satırlar:** `cloud/src/reminders.ts:88-99`
- **Somut Kanıt:** SQL sorgusu tüm aktif `tasks` ve `subscriptions` hatırlatmalarını `ORDER BY r.due_at LIMIT 5` ile çektikten **sonra** JS döngüsünde `mobileTasks`/`mobileSubs` tercihlerini ve `task.completed` / `status !== "active"` durumunu kontrol edip `continue` yapar. Atlanan satırlar `reminder_deliveries` tablosuna yazılmadığı ve `r.active=1` kaldığı için her cron döngüsünde aynı 5 satır tekrar gelir.
- **Kullanıcı Etkisi:** Kullanıcı örneğin mobil görev bildirimini kapatıp abonelik bildirimini açık bırakırsa ve 5'ten fazla zamanı geçmiş görev hatırlatması varsa (veya 5 adet tamamlanmış/pasif satır birikirse), abonelik push bildirimleri **sonsuza kadar** hiç gönderilmez.
- **Önerilen Kademeli Çözüm:** `mobileTasks`/`mobileSubs` filtrelerini doğrudan SQL `WHERE r.kind IN (...)` koşuluna taşı; `completed=true` veya `status!=="active"` tespit edilen satırlarda `UPDATE reminders SET active=0` çalıştır.
- **Değişiklik Riski:** Düşük.

#### [P1-5] Tek Bir `preserved` Bozuk Kayıt veya Eski `mediaItem` Tüm Manuel ve Otomatik Yedekleri Kırıyor
- **Dosyalar & Satırlar:** `src/backupStore.ts:160-170`, `src/mediaStore.ts:13-41, 62`, `src/taskStore.ts:38-45` (ve diğer `preserved` tutan store'lar)
- **Somut Kanıt:** Dayanıklı store'lar okunamayan satırları veri kaybı olmasın diye `localStorage` içinde `preserved` olarak saklar; `mediaStore.ts:13-22` ise `createdAt`/`updatedAt` eksik eski kayıtları yalnızca bellekte okurken düzeltir. Buna karşın `createBackup()` (`backupStore.ts:162-169`) `localStorage`'ı ham `JSON.parse` ile okuyup sıkı `parseBackup() -> validData()` doğrulamasına sokar; tek bir kayıt doğrulamadan kalırsa tüm yedekleme fırlatarak iptal olur.
- **Kullanıcı Etkisi:** Koleksiyonda hiç tekrar kaydedilmemiş tek bir eski kayıt veya herhangi bir store'da tek bir bozuk satır varsa, hem manuel yedek hem 4 saatlik otomatik yedek süresiz olarak hata verir ve hiç yeni yedek alınamaz.
- **Önerilen Kademeli Çözüm:** `createBackup()` içinde `mediaItems` için `coerceLegacyMedia` çalıştır; geçersiz `preserved` satırları yedeklemeyi çökertmek yerine ayrı uyarı/karantina alanına ayır (`parseBackup` geri yükleme sıkılığını bozmadan).
- **Değişiklik Riski:** Düşük.

#### [P1-6] Yedekleme Kapsam Eksikleri (`noteOrder`, `trash`) ve Geri Yüklemede İki Zaman Çizgisinin Karışması
- **Dosyalar & Satırlar:** `src/backupStore.ts:31-53, 167, 217, 239`, `src/noteOrderStore.ts:10`, `src/trashStore.ts:13`
- **Somut Kanıt:**
  1. `ack-deck.note-order.v1` (bulut/mobille senkronize edilen özel not sırası) ve `ack-deck.trash.v1` yedek anahtar listesinde (`HUB_BACKUP_KEYS`) yoktur.
  2. `createBackup` (`:167`) `null` olan `HUB_BACKUP_KEYS` anahtarlarını yedeğe koymaz; `restoreBackup` (`:217,239`) yalnızca yedekte bulunan anahtarları yazar. Eski bir yedeği geri yüklerken o tarihte henüz boş olan store'lar (`mediaItems`, `studyPrograms`, `pomodoroLogs`, `subscriptions`, `scratches`) silinmeyip güncel hâliyle kalır.
- **Kullanıcı Etkisi:** Yedekten dönüldüğünde özel not sıralaması kaybolur; eski yedeğe dönüldüğünde yedek tarihinden sonra eklenmiş diğer modül kayıtları eski verilerle karışır.
- **Önerilen Kademeli Çözüm:** `noteOrder: "ack-deck.note-order.v1"` anahtarını (geriye dönük opsiyonel) `HUB_BACKUP_KEYS` ve `validData`'ya ekle; v2 tam yedeklerde boş olan `HUB_BACKUP_KEYS` anahtarlarını açıkça kaydet veya geri yüklemede temizle (v1 yedek uyumluluğunu koruyarak).
- **Değişiklik Riski:** Düşük–Orta.

#### [P1-7] Kayıtlı `.exe` Uygulama Kısayolları Windows'ta `\\?\` Öneki Uyuşmazlığı Yüzünden Her Zaman Hata Veriyor
- **Dosyalar & Satırlar:** `src-tauri/src/launch_targets.rs:130, 150, 196-200` (karşılaştır: `registered_path` `:262-270`)
- **Somut Kanıt:** `choose_launch_target`, `fs::canonicalize` sonucundaki `\\?\` önekini `clean_display_path` (`:150`) ile temizleyip `C:\...` olarak kaydeder. Açılışta `open_saved_target` (`:198`) şunu kontrol eder: `fs::canonicalize(path).ok().as_deref() != Some(path)`. Windows'ta `canonicalize` her zaman `\\?\C:\...` döndüğü için `Some(r"\\?\C:\...") != Some(r"C:\...")` her `.exe` kısayolunda `true` olur.
- **Kullanıcı Etkisi:** Dosya seçiciyle kaydedilen her Windows uygulama (`.exe`) kısayolu açılırken `"Kayıtlı uygulama bulunamadı veya konumu değişmiş."` hatası verir.
- **Önerilen Kademeli Çözüm:** Satır 198'de iki tarafı da `normalized_path(...)` (ve `\\?\UNC\` desteği) üzerinden karşılaştır; geçici `.exe` yoluyla Rust birim testi ekle.
- **Değişiklik Riski:** Düşük.

#### [P1-8] Bulut/Mobil ACK AI, 00:00–02:59 TRT Arasında İstanbul Yerine UTC Tarihini Kullanıyor
- **Dosyalar & Satırlar:** `shared/aiReadTools.ts:158-161, 259-261`, `shared/media.ts:212-217`, `shared/aiReadToolsExtra.ts:44-50, 192, 251`
- **Somut Kanıt:** `executeReadTool`, `const today = localMediaDate(now)` (`:160`) kullanır; `localMediaDate` çalışma ortamının yerel saat dilimini (Cloudflare Worker'da UTC) okur. Hemen bir satır altında ise `const istNow = formatIstanbulNow(nowMs)` (`:161`) hesaplanır. Gece 00:00–02:59 TRT arasında `today` dün olurken `weekday`, `time` ve sistem istemi bugünü gösterir.
- **Kullanıcı Etkisi:** Gece yarısından sonraki ilk 3 saatte Mobil ACK AI'da bugünün görevleri, gecikmiş görev hesabı, ders programı, namaz kaydı ve pomodoro özeti yanlış güne kayar.
- **Önerilen Kademeli Çözüm:** `shared/aiReadTools.ts:160`'da `const today = istNow.date` kullan; `aiReadToolsExtra.ts` içindeki tarih karşılaştırmalarını İstanbul tarihine sabitle ve UTC saat diliminde birim testi ekle.
- **Değişiklik Riski:** Düşük.

#### [P1-9] Bulut/Mobil ACK AI `get_live_info`: İlk 11/Kadro Sorgusunu Yok Sayıyor, Soğuk KV'de Boş Dönüyor ve 24 Saat Bayat Maç Gösterebiliyor
- **Dosyalar & Satırlar:** `cloud/src/mobileAiTools.ts:140-190` (karşılaştır: `src/ackIntegration.ts:169-244`, `shared/aiReadToolDefs.json:172-175`, `cloud/src/matches.ts:550`)
- **Somut Kanıt:**
  1. `live = async (kind: LiveInfoKind)` (`:140`) `query` parametresini almıyor; Masaüstü `"ilk 11"`/`"kadro"` sorgusunda kadro çekerken Bulut/Mobil hiç çekmiyor.
  2. `standings` (`:172-179`) ve `dorm_menu` (`:181-189`) yalnızca ham KV okuyor; önbellek soğuksa canlı kaynak yerine `null` dönüyor.
  3. `matches` (`:156-161`) 24 saat `expirationTtl` ile yazılan `matches:cache` kaydını 3 saatlik `MATCHES_KV_TTL_MS` tazelik kontrolü yapmadan doğrudan döndürüyor.
- **Kullanıcı Etkisi:** Mobil AI maç kadrolarını bilmiyor, KV boşken puan durumu veya yurt menüsünü "bulunamadı" diyor ve 24 saate kadar eski fikstür gösterebiliyor.
- **Önerilen Kademeli Çözüm:** `live(kind, query = "")` imzasını tamamla; `getMatchesWithCache`, `getStandingsWithCache`, ortak `getDormMenuWithCache` ve `isLineupWindowOpen` içinde `getMatchLineupWithCache` çağır.
- **Değişiklik Riski:** Düşük–Orta (outbound fetch'ler `AbortSignal.timeout` ile sınırlandırılmalı).

#### [P1-10] Masaüstü Not Düzenleyicisi Kirli Taslakta Uzak Değişikliği 3-Yollu Birleştirmeyi Atlayarak Sessizce Eziyor
- **Dosyalar & Satırlar:** `src/components/Notes.tsx:96-101, 174-183`, `src/phoneSync.ts:246-248` (karşılaştır: `mobile/src/useMobileEditor.ts:100-104`)
- **Somut Kanıt:** Masaüstünde not açık ve düzenlenmişken (`isDirtyRef.current === true`) telefondan gelen değişiklik `localStorage`'a yazılır ve `state.base` uzak sürüme ilerler (`phoneSync.ts:246-248`); `Notes.tsx:96-101` ise kullanıcıya hiçbir uyarı göstermeden yenilemeyi atlar. Kullanıcı kaydettiğinde `saveDraft()` (`:174-183`) yalnızca not ID'sinin varlığına bakar, diskteki kaydın değişip değişmediğini kontrol etmez. Sonraki senkronizasyon bunu güncel `state.base` üzerine temiz yazım sanır ve `tryMergeNoteRecords` hiç devreye girmez.
- **Kullanıcı Etkisi:** Aynı notu hem mobilde hem masaüstünde düzenlerken masaüstü kaydettiğinde mobil değişiklikler uyarı olmadan silinir.
- **Önerilen Kademeli Çözüm:** Not açıldığında `openedNoteRef` anlık görüntüsü tut; `saveDraft()` sırasında diskteki kayıt `openedNoteRef`'ten farklıysa `tryMergeNoteRecords(opened, draft, onDisk)` çalıştır veya çakışma uyarısı göster.
- **Değişiklik Riski:** Düşük.

#### [P1-11] Masaüstü Notlarda Boş Başlık ve 20k–30k Gövde İzni Telefon Senkronizasyonu + `commands`/`inbox` Döngüsünü Kırıyor
- **Dosyalar & Satırlar:** `src/components/Notes.tsx:155, 180, 491, 502`, `shared/phone.ts:46`, `shared/textMerge.ts:169`, `mobile/src/NoteEditor.tsx:16-18`, `src/phoneSync.ts:171-175, 261-265`, `src/usePhoneCompanion.ts:114-124`
- **Somut Kanıt:** Masaüstü `Notes.tsx:502` `maxLength={30000}` verir ve mevcut notu kaydederken (`:180`) boş `draftTitle` değerine izin verir (`notesStore.ts:39` kabul eder). Oysa `shared/phone.ts:46` (`validNote`) boş olmayan başlık (`<=200`) ve `content <= 20000` zorunlu kılar. İhlal eden tek bir not, `phoneSync.ts:264`'ün hata fırlatmasına yol açar; `usePhoneCompanion.ts:114` bunu `commands` (`:115`) ve `inbox` (`:117`) çağrılarından **önce** yakalar.
- **Kullanıcı Etkisi:** Masaüstünde 20.000 karakteri aşan veya başlığı silinen tek bir not; senkronizasyonun sürekli hata vermesine ve telefondan gelen uzak komutların (`commands`) sessizce durmasına yol açar.
- **Önerilen Kademeli Çözüm:** Masaüstü/Mobil/Cloud not başlık (200) ve gövde (20.000 veya ortak 30.000) sınırlarını tek sabitte birleştir, mevcut not kaydında boş başlık için `"Başlıksız Not"` uygula; `usePhoneCompanion.ts` içinde atlanan geçersiz kayıt uyarısının `commands`/`inbox` döngüsünü kesmesini engelle.
- **Değişiklik Riski:** Düşük.

#### [P1-12] Mobil Görev Düzenleme `priority: "important"` Değerini Sıfırlıyor, Bayat `occurrenceAt` Bırakıyor
- **Dosyalar & Satırlar:** `mobile/src/mobileAppHelpers.ts:97-131`, `mobile/src/useMobileEditor.ts:80-81` (karşılaştır: `src/taskActions.ts:64, 102-109`)
- **Somut Kanıt:**
  1. `mobileAppHelpers.ts:131`: `priority: "normal"` sabit yazılmış (`previous?.priority ?? "normal"` yerine).
  2. `mobileAppHelpers.ts:128`: `occurrenceAt: first?.at ?? previous?.occurrenceAt ?? dueAt` tekrar kapatıldığında (`recurrence = null`) eski `occurrenceAt` değerini silmiyor.
  3. `mobileAppHelpers.ts:99-100`: `date !== previous?.dueDate` karşılaştırması `""` ile `null`'ı farklı gördüğü için tarihsiz görevlerde `changed` daima `true` çıkıyor.
- **Kullanıcı Etkisi:** Masaüstünde "Önemli" işaretlenen bir görev mobilde açılıp kaydedildiğinde sessizce normal önceliğe düşer; tekrarı kaldırılan görevde artık tarih metaverisi kalır.
- **Önerilen Kademeli Çözüm:** `buildTaskMutationData` içinde `previous?.priority ?? "normal"` koru, `(date || null)`/`(time || null)` normalleştirerek `changed` hesapla ve `rule` yoksa `occurrenceAt: null` ata.
- **Değişiklik Riski:** Düşük.

#### [P1-13] `PlanCalendar` Sınav Ekleme ve Masaüstü Ders Programı Tıklamaları Her İki Platformda Ulaşılamaz
- **Dosyalar & Satırlar:** `shared/PlanCalendar.tsx:107-130, 180-188, 241-248`, `src/components/WeeklyPlan.tsx:34-42`, `mobile/src/ProductViews.tsx:31-70`
- **Somut Kanıt:** `PlanCalendar` araç çubuğu (`🎓 Sınav Ekle`, `📚 Ders Programı`) yalnızca `!mobile && (onSaveExam || onSaveProgram)` koşulunda çiziliyor. Masaüstü `WeeklyPlan.tsx:34-42` bu callback'lerin hiçbirini geçirmediği için takvimdeki ders bloklarına tıklamak sessiz no-op'tur. Mobil `ProductViews.tsx:39-64` ise `onSaveExam` geçiriyor ama `mobile={true}` verdiği için buton yine çizilmiyor.
- **Kullanıcı Etkisi:** Masaüstü Aylık Plan sayfasında sınav eklenemiyor ve ders bloklarına tıklayınca program açılamıyor; mobil `ProductViews` içindeki `onSaveExam` kodu tamamen ölü.
- **Önerilen Kademeli Çözüm:** `WeeklyPlan.tsx` içinde `onSaveExam`, `onSaveProgram`, `onDeleteProgram`, `onProgram` ve hatırlatma prop'larını bağla; mobildeki ölü prop'u ya aç ya temizle.
- **Değişiklik Riski:** Düşük.

#### [P1-14] Koleksiyon: Yönetmen Araması Çalışmıyor, Masaüstü Kayıt/AI Hataları Sessizce Yutuluyor, Sıralama Ayrışıyor
- **Dosyalar & Satırlar:** `src/components/MediaTracker.tsx:38-40, 56-63, 186-193, 217-224, 246-255, 319`, `src/components/MediaAiAssistant.tsx:58-85`, `mobile/src/MobileMediaTracker.tsx:76-79, 276-283`, `src/phoneSync.ts:72-75`, `shared/mediaGrouping.ts:245-251`
- **Somut Kanıt:**
  1. Arama kutusu `"Film, dizi, kitap, oyun veya yönetmen ara…"` diyor (`:319`), ancak hem Masaüstü (`:218-223`) hem Mobil (`:277-282`) yalnızca `title`, `review`, `progress`, `creator` (oyuncu) alanlarına bakıyor; `item.director` hiç aranmıyor ve Türkçe `İ/I/ı` katlaması kullanılmıyor.
  2. Masaüstü `MediaTracker.tsx` `commit()` `false` döndüğünde (`validMediaItem` reddi, kota veya kilitli store) hiçbir hata bildirimi göstermiyor; `MediaAiAssistant.tsx:58-85` `useMediaAiAssistant`'a `onNotice`/`onError` vermediği için Bul Bakam hataları yutuluyor (Mobilde ikisi de bağlı).
  3. Mobil tamamlanmamış kartları `createdAt` azalan sıralarken (`:79`), Masaüstü yerel eklemeleri başa (`:246`), mobilden senkronize gelenleri ise `replaceRecord` ile sona ekliyor (`phoneSync.ts:74`) ve `orderedMediaItems` tamamlanmamışları sıralamıyor.
- **Kullanıcı Etkisi:** Yönetmen araması sonuç vermiyor; masaüstünde kayıt hatasında buton tepkisiz kalıyor; mobilde eklenen içerikler masaüstünde listenin en altına (36 kartlık sayfa sınırının dışına) düşüyor.
- **Önerilen Kademeli Çözüm:** Ortak `matchesMediaSearch(item, query)` (Türkçe katlama + `director`) fonksiyonunu `shared/mediaGrouping.ts`'e ekle; `orderedMediaItems` içinde tamamlanmamış sıralamayı iki platformda eşitle; masaüstü `commit()` ve `MediaAiAssistant` içine `pushDesktopToast` bağla.
- **Değişiklik Riski:** Düşük.

#### [P1-15] Masaüstü `App.tsx`, `usePhoneCompanion` ile Paralel ve Koşulsuz `/api/inbox` Yoklaması Yapıyor
- **Dosyalar & Satırlar:** `src/App.tsx:234-258` vs `src/usePhoneCompanion.ts:110-121, 148-165`
- **Somut Kanıt:** `usePhoneCompanion` zaten yalnızca `enabled && configured && !paused && restoreReview === null` iken `/api/inbox` çekip `ack-inbox-updated` yayıyor. Buna paralel olarak `src/App.tsx:234-258`, eşitleme kapalı veya kurulmamış olsa bile açılışta, `t=2000ms`'de ve her 25 sn'de bir koşulsuz `phoneRequest("inbox")` çağırıyor.
- **Kullanıcı Etkisi:** Eşli kullanımda Cloudflare Worker `/api/inbox` isteklerini ikiye katlıyor; eşitleme kapalıyken veya geri yükleme sırasında bile 25 saniyede bir boşa IPC/hata üretiyor.
- **Önerilen Kademeli Çözüm:** `src/App.tsx:234-256` içindeki `refreshInboxNow`, `initialTimer` ve `pollInterval`'ı kaldır; yalnızca `ack-inbox-updated`/`ack-data-changed` dinleyicisini tut.
- **Değişiklik Riski:** Düşük.

#### [P1-16] Katman Sınırı İhlalleri (`shared/ -> src/`, `mobile/ -> src/`) ve Tauri 2 Komut ACL Kayması
- **Dosyalar & Satırlar:**
  - *Sınır ihlalleri:* `shared/ChecklistEditor.tsx:2`, `mobile/src/MobilePlanView.tsx:4`, `mobile/src/MobileTasksCard.tsx:5`, `mobile/src/MobilePrayerCard.tsx:16,18`, `mobile/src/useMobileEditor.ts:2`
  - *Tauri ACL kayması:* `src-tauri/src/lib.rs:64-65, 91, 93-94, 103, 107` vs `src-tauri/build.rs:3-63` vs `src-tauri/permissions/desktop.toml:4`
- **Somut Kanıt:**
  1. Mobil bileşenler doğrudan `../../src/components/ActionMenu`, `PrayerGuideModal`, `PrayerMonthModal` (ki 483 satırlık masaüstü `prayerMonthModal.css`'i mobil pakete çeker) ve `../../src/reorder` import ediyor.
  2. Aktif ve yetkili Tauri komutları (`list_listening_ports`, `kill_port_process`, `auto_backup_exists`, `phone_save_owner_secret`) hem `build.rs` hem `desktop.toml` dosyalarından eksik; `load_unlimited_store`, `save_unlimited_store`, `phone_provision_mobile_ai` `build.rs`'ten eksik; silinmiş `save_qr_png` ise hâlâ ikisinde de duruyor.
- **Kullanıcı Etkisi:** Masaüstü düzenlemeleri mobil paketi sessizce kırabiliyor veya masaüstü CSS'i sızdırabiliyor; Tauri ACL sıkılaştırmasında kritik komutlar (`phone_save_owner_secret`, `auto_backup_exists`, `kill_port_process`) izin hatası riski taşıyor.
- **Önerilen Kademeli Çözüm:** `ActionMenu`, `reorder.ts`, `PrayerGuideModal`, `PrayerMonthModal` dosyalarını `shared/` altına taşıyıp kullanılmayan `ChecklistEditor.tsx`'i sil; `lib.rs`, `build.rs` ve `desktop.toml` listelerini 1:1 eşitleyip `tests/core.test.mjs:2628` koruyucu testini üçlü küme eşitliğine genişlet.
- **Değişiklik Riski:** Düşük–Orta (`cargo check` + `mobile` build ile doğrulanmalı).

#### [P1-17] Dosya Çevirici Testi `npm test` Dışında ve Gerçek Üretim Kodunu Hiç Test Etmiyor
- **Dosyalar & Satırlar:** `tests/test-converter-logic.mjs:1-29`, `package.json:11`, `src/components/fileConverterSafety.ts` (95 satır), `src/components/fileConverterEngine.ts` (588 satır), `src/components/converter/pdfToolsEngine.ts`
- **Somut Kanıt:** `package.json:11` yalnızca `tests/*.test.mjs` çalıştırır; `test-converter-logic.mjs` hiç çalışmaz ve zaten üretim modüllerini import etmez (yalnızca `new jsPDF()` ve 3 satırlık sahte CSV dener).
- **Kullanıcı Etkisi:** DOCX→HTML önizlemesindeki XSS temizleyicisi (`sanitizeDocumentHtml`), RFC-4180 CSV ayrıştırıcısı ve PDF birleştirme/ayırma tamamen testsiz çalışıyor.
- **Önerilen Kademeli Çözüm:** Dosyayı `tests/converter.test.mjs` olarak yenileyip `sanitizeDocumentHtml`, `parseCsv` ve bellek içi `pdf-lib` akışlarını gerçekten test et.
- **Değişiklik Riski:** Düşük.

---

### P2 — Orta (Doğrulanmış Hatalar, Parite Kaymaları ve Sınır İhlalleri)

#### [P2-1] Taşınabilir ZIP Yedeği 100 MB'a Kadar `records.json` Yazıyor Ama 10 MB Üstünü Geri Yüklerken Reddediyor
- **Dosyalar & Satırlar:** `src-tauri/src/backup.rs:3` (`MAX_BACKUP_BYTES = 100 MB`) vs `src-tauri/src/portable_backup.rs:14, 181, 412` (`MAX_RECORDS = 10 MB`)
- **Somut Kanıt:** Yazma aşaması 100 MB üst sınırını doğrular, okuma aşaması (`open_archive` ve `.json` seçimi) 10 MB üstünü reddeder.
- **Kullanıcı Etkisi:** `records.json` 10 MB'ı geçtiğinde alınan tüm `.zip` yedekleri sessizce oluşur ama geri yüklenemez.
- **Önerilen Kademeli Çözüm:** Yazma ve okuma sınırlarını tek sabitte eşitle. **Risk:** Düşük.

#### [P2-2] Masaüstü ve Bulut Hatırlatma/Push Paritesi Sapmaları
- **Dosyalar & Satırlar:** `cloud/src/reminders.ts:86, 92, 230-234, 253-254`, `cloud/src/sync.ts:61`, `cloud/src/routes/syncRoutes.ts:499`, `src/useMatchReminder.ts:44`, `src/notificationStore.ts:14,21`, `src/studyReminderStore.ts:10`, `src-tauri/src/reminders.rs:99,285`
- **Somut Kanıt:**
  1. `matchLeadMinutes` (`15 | 30 | 60`) şemada kabul edilmesine rağmen hem Bulut (`reminders.ts:86`) hem Masaüstü (`useMatchReminder.ts:44`, `notificationStore.ts:14,21`) sabit `30` dk kullanıyor.
  2. Ders hatırlatmaları Masaüstünde opt-in (tercihsiz programı atlar, devamsızlığa bakmaz), Bulutta opt-out (15 dk varsayar, devamsızlık işaretliyse atlar).
  3. Bulut görev/abonelik push sorgusunda (`reminders.ts:92`) alt zaman sınırı (`due_at >= now - 30m`) yok; yeni telefon eşleşince eski geçmiş hatırlatmalar 5'erli fırtına hâlinde gönderilir.
  4. Tekrarsız görevlerde `generation` (`cloud/src/sync.ts:61`) `id + ":" + version` olduğu için, zamanı geçmiş ve bildirimi gitmiş bir görevin metnini düzenlemek sürümü artırıp ikinci kez push gönderir.
- **Kullanıcı Etkisi:** Seçilen maç hatırlatma dakikası çalışmıyor; beklenmedik ders push'ları, düzenlemede mükerrer push veya eşleşmede eski bildirim yağmuru oluşabiliyor.
- **Önerilen Kademeli Çözüm:** `notifPrefs.matchLeadMinutes` oku; ders hatırlatma varsayılanını ortak yardımcıda birleştir; tek seferlik push için bayatlık penceresi koy; `generation` anahtarını `version` yerine `scheduledAt`'a bağla. **Risk:** Düşük–Orta.

#### [P2-3] Çevrimdışı AI Sohbet Silmeleri Yeniden Denenmiyor ve 30 Gün Sonra Geri Geliyor
- **Dosyalar & Satırlar:** `shared/aiThreads.ts:119-206`, `src/aiThreadSync.ts:115-121, 152-175`, `mobile/src/mobileAiClient.ts:102-110, 368-379`
- **Somut Kanıt:** `DELETE /api/ai/threads/:id` hatası `catch {}` ile yutulur ve `mergeAiThreads()` `deleteRemoteIds` dönmez. 30 günlük yerel `deletedMap` süresi dolunca sunucuda kalan sohbet geri gelir.
- **Kullanıcı Etkisi:** Çevrimdışı silinen AI sohbetleri diğer cihazda kalır ve 30 gün sonra silinen cihaza da geri döner.
- **Önerilen Kademeli Çözüm:** `mergeAiThreads` çıktısına `deleteRemoteIds` ekleyip iki istemcide senkron döngüsünde `DELETE` gönder. **Risk:** Düşük.

#### [P2-4] `PUT /api/inbox/:id` İçerik Uzunluğu, Link URL, Gizli Anahtar ve Dosya Uzantısı Doğrulamasını Atlıyor
- **Dosyalar & Satırlar:** `cloud/src/routes/inboxRoutes.ts:156-177` (karşılaştır: `POST /api/inbox` `:132-152`)
- **Somut Kanıt:** Güncelleme ucu yalnızca `title` uzunluğuna bakar; `content` uzunluğunu, `kind === "link"` için `validUrl` kuralını, `AIza` taramasını ve `kind === "file"` için uzantı değişimini kontrol etmez.
- **Kullanıcı Etkisi:** Bozuk URL veya değiştirilmiş uzantılı dosya kaydı (masaüstünde indirmeyi kırarak) kaydedilebilir.
- **Önerilen Kademeli Çözüm:** `POST /api/inbox` doğrulama kurallarını ortak fonksiyona çekip `PUT` içinde de uygula. **Risk:** Düşük.

#### [P2-5] Mobil "Şifremi Unuttum / Kilidi Sıfırla" AI Sohbetlerini ve `localStorage` Verilerini Temizlemiyor
- **Dosyalar & Satırlar:** `mobile/src/MobileLockScreen.tsx:375-404`
- **Somut Kanıt:** Onay metni `"yerel veriler temizlenecektir"` der; ancak `handleReset` yalnızca IndexedDB'yi sıfırlar, `ack-deck.mobile-ai-threads.v1`, `study-attendance`, `study-reminders`, `pomodoro-logs`, `prayer-config` gibi tüm `localStorage` anahtarlarını bırakır.
- **Kullanıcı Etkisi:** Kilidi sıfırlayan biri cihazdaki AI sohbet geçmişini ve rutin kayıtlarını aynen görebilir.
- **Önerilen Kademeli Çözüm:** `handleReset` içinde yenilemeden önce ilgili tüm `ack-deck.*` `localStorage` anahtarlarını sil. **Risk:** Düşük.

#### [P2-6] `OWNER_SECRET` Değiştiğinde Mobil AI Anahtar Onarımı Kendini İyileştiremiyor
- **Dosyalar & Satırlar:** `cloud/src/mobileAi.ts:52-75`, `src/usePhoneCompanion.ts:166-176`
- **Somut Kanıt:** `hasEncryptedGeminiKey()` yalnızca satır varlığına bakar; şifre çözülemese de `{ configured: true }` döner, bu yüzden masaüstü otomatik yeniden sağlama (`provisionMobileAi`) tetiklenmez.
- **Kullanıcı Etkisi:** `OWNER_SECRET` rotasyonundan sonra Mobil AI elle yeniden anahtar girilene kadar çalışmaz.
- **Önerilen Kademeli Çözüm:** `hasEncryptedGeminiKey(env)` içinde `Boolean(await readDecryptedGeminiKey(env))` doğrula. **Risk:** Çok Düşük.

#### [P2-7] ACK AI Masaüstü vs Bulut Fallback/Retry Sapmaları ve Ölü 429 Kota Regex'i
- **Dosyalar & Satırlar:** `src/components/AckAi.tsx:156-163`, `src-tauri/src/gemini.rs:267, 304-332, 505-529`, `cloud/src/mobileAi.ts:111-176, 249-278`
- **Somut Kanıt:**
  1. `AckAi.tsx:157` İngilizce `/429|quota|resource_exhausted|rate\s*limit/i` arıyor, ama Rust (`gemini.rs:267,332`) Türkçe `"Gemini kotası veya istek sınırı doldu..."` dönüyor → detaylı kota rehberi hiç görünmüyor.
  2. Güçlü modelde 429 alınınca Masaüstü Hızlı modele düşüyor, Bulut (`mobileAi.ts:252-262`) düşmeden hata veriyor; geçici 5xx'te Masaüstü 2 kez tekrar deniyor, Bulut Hızlı modelde hiç denemiyor; buna karşın Masaüstü 401/403'te bile gereksiz fallback deniyor.
- **Kullanıcı Etkisi:** Mobilde 20/gün güçlü model kotası dolunca hızlı modele otomatik geçiş yapılmıyor; masaüstünde 429 rehberi gösterilmiyor.
- **Önerilen Kademeli Çözüm:** `AckAi.tsx:157` regex'ine Türkçe ifadeleri ekle; `gemini.rs`'te 401/403'te fallback'i atla; `mobileAi.ts`'te güçlü model 429'unu hızlı modele düşür ve 5xx için 1 kısa tekrar ekle. **Risk:** Düşük–Orta.

#### [P2-8] `PlanCalendar` Çakışma Kontrolü Sadece İlk Haftaya Bakıyor; `weeklyPlan` Hatırlatmaları Eksik Hesaplıyor
- **Dosyalar & Satırlar:** `shared/PlanCalendar.tsx:73-74`, `shared/studyPrograms.ts:60-61`, `shared/weeklyPlan.ts:78-97, 130-138`
- **Somut Kanıt:** `PlanCalendar.tsx:74` `studyConflicts(programs, anchor)` çağrısına ayın `days` dizisini geçmediği için yalnızca 1. hafta kontrol ediliyor. `weeklyPlan.ts` ise abonelik hatırlatmasını ayda en fazla 1 kez alıyor (haftalık abonelikleri kaçırıyor), `time: "09:00"` sabitliyor ve görevlerin `reminderDaily`/`reminderTime` ayarlarını yok sayıyor.
- **Kullanıcı Etkisi:** Ayın 2–5. haftalarındaki ders çakışmaları uyarı vermiyor; takvimdeki sınav/abonelik hatırlatma saat ve sayıları yanlış görünüyor.
- **Önerilen Kademeli Çözüm:** `studyConflicts` fonksiyonuna `days` parametresi ekle; `monthlyPlan`/`weeklyPlan` fonksiyonlarını tek aralık yardımcısında birleştirip `shared/taskReminders.ts` ve `effectiveReminderTime` kullan. **Risk:** Düşük.

#### [P2-9] Koleksiyon ve Canlı Widget'larda Doğrulanmış Ek Hatalar
- **Dosyalar & Satırlar & Somut Kanıt:**
  1. `shared/MediaHistory.tsx:51`: `applyMediaStatusChange` çağrısına `savedItem` verilmediği için, tamamlanmış bir kaydı `in_progress`'e çekip sonra "Geçmişten ekle" açmak hayalet 2. tamamlanma koşusu üretiyor (`CollectionStats` çift sayıyor).
  2. `shared/mediaGrouping.ts:73`: `[II|III|IV|V|VI]+` karakter sınıfı kullanılmış (`IX`/`X` eşleşmiyor, sondaki `"I"` yanlış kırpılıyor).
  3. `mobile/src/MobileMediaTracker.tsx:110-120, 218-226`: `backfillCollection` mount anındaki bayat `records` kapanışını tutuyor ve kaydedilmeyen öğede `false` yerine `undefined` dönerek 1–7 gün erteliyor.
  4. `shared/dormMenu.ts:223-237` + `src-tauri/src/desktop.rs:435`: Masaüstü `nativeDormFetcher` Worker'dan gelen `calories` verisini çöpe atıyor (çift istek) ve `fetch_dorm_menu` `force=true` parametresi almadığı için 3 saatlik KV önbelleğini aşamıyor.
  5. `cloud/src/routes/publicRoutes.ts:324-325` + `mobile/src/mobileAppHelpers.ts:168-190`: İl dışı/ilçe şehirler (ör. Safranbolu) seçilen şehir adıyla sessizce Karabük koordinatlarının havasını gösteriyor; mobilde ağ hatasında `setWeather(null)` önbellekteki hava durumunu siliyor.
  6. `mobile/src/MobileMediaCards.tsx:144-145` + `MobileMediaModals.tsx:161` + `MediaAiAssistant.tsx:263`: Mobil kartlar yönetmeni olmayan film/dizide oyuncu (`creator`) yedeklemesini göstermiyor; ham `<img>` etiketlerinde `MediaPoster` çoklu URL yedekleme zinciri yok.
- **Önerilen Kademeli Çözüm:** Her biri 5–20 satırlık izole düzeltmelerdir; `MediaPoster` bileşenini `shared/` altına çekmek 4 dosyadaki kırık afiş riskini tek seferde çözer. **Risk:** Düşük.

#### [P2-10] Not Sıralama, Pomodoro, Abonelik ve Zaman Çizelgesi Platform Sapmaları
- **Dosyalar & Satırlar & Somut Kanıt:**
  1. `src/components/Notes.tsx:162` vs `mobile/src/NotesList.tsx:16` (`shared/noteOrder.ts:46-53`): Yeni not Masaüstünde başa, `noteOrder` oluşmuşsa Mobilde sona düşüyor; arama aktifken `↑`/`↓` sıralama okları gizli notlarla yer değiştiriyor (`NotesList.tsx:23,49,59`, `useMobileEditor.ts:252`).
  2. `src/pomodoroStore.ts:165-177` vs `mobile/src/mobilePomodoroStore.ts:171-178`: Hedef onayı sonrası Masaüstü sayacı `pomodoro 25:00`'e sıfırlarken Mobil mola modunda bırakıyor.
  3. `mobile/src/MobilePlanView.tsx:89-118`: Mobilde yerel olarak gizlenen abonelikler listeden kalkıyor ama toplam tutar/pay hesabında kalmaya devam ediyor.
  4. `mobile/src/MobileTimelineCard.tsx:232`: Sınav görevinde `cleanTaskTitle()` kullanılmıyor (Masaüstü ve `MobileTasksCard` kullanıyor).
- **Önerilen Kademeli Çözüm:** Arama aktifken not sıralama oklarını kilitle; `noteOrder` dışındaki yeni notları `updatedAt` azalan başa al; Pomodoro hedef onayı ve `cleanTaskTitle` davranışını eşitle. **Risk:** Düşük.

#### [P2-11] `AGENTS.md` Satır Tavanı Aşımları ve 8 Yönlü `trashStore.ts` Döngüsel Bağımlılık Halkası
- **Dosyalar & Satırlar:**
  - *Tavan aşımı (`.ts/.tsx` ~600, `.css` ~700, `.rs` ~800):* `shared/prayerGuide.css` (1.144), `src-tauri/src/gemini.rs` (817), `shared/StudyProgramPanel.tsx` (780), `shared/studyPrograms.css` (759), `mobile/src/styles/mobile-media-filters.css` (742), `src/components/PrayerGuideModal.tsx` (622), `mobile/src/mobileAppHelpers.ts` (611), `mobile/src/MobileSettings.tsx` (601).
  - *8 yönlü döngü:* `src/trashStore.ts:1-8` ↔ `taskStore`, `notesStore`, `archiveStore`, `workHubStore`, `subscriptionStore`, `mediaStore`, `studyProgramStore`, `projectStore`.
- **Kullanıcı Etkisi:** Paketleyici chunk bölmesi değiştiğinde TDZ `ReferenceError` riski; aşırı uzun dosyalar AI ve insan okuma maliyetini artırıyor.
- **Önerilen Kademeli Çözüm:** `trashStore.ts`'i yaprak modül `trashCapture.ts` + yalnızca `TrashSettings` tarafından kullanılan `trashRestore.ts` olarak ikiye ayır; büyük dosyaları yalnızca dokunulduğunda veya Faz D'de böl (en hızlı kazanım: `gemini.rs` testlerini `gemini_tests.rs`'e ayırmak). **Risk:** Düşük.

---

### P3 — Düşük (Doğrulanmış Küçük Hatalar ve Temizlik)

- **[P3-1] Büyük Ölü Modüller, Ölü CSS ve Dinleyicisiz Olaylar:**
  - `src/components/Tasks.tsx` (**559 satır**): Repo genelinde **0 import**; artık aktif olan `DashboardTasksCard`'dan da kopmuş.
  - `src-tauri/src/gemini_tools.rs` (**546 satır**): Yalnızca `#[cfg(test)]` altında derlenen, salt-okunur politikayla çelişen eski 30 yazma aracı.
  - `src/ackIntegration.ts`: Eski ön-araç-çağırma bağlam toplama fonksiyonları üretimde kullanılmıyor (yalnızca `tests/core.test.mjs`).
  - `src/useAutoBackup.ts:98` `"ack-auto-backup-failed"` olayını yayıyor ama **hiçbir UI bileşeni dinlemiyor** (otomatik yedek hataları kullanıcıya sessiz kalıyor). Ayrıca 3 ölü `ack-*` dinleyicisi (`ack-study-programs-changed`, `ack-dorm-menu-refresh`, `ack-ai-question`), 3 kabukta kullanılmayan prop zincirleri ve `mobile-media-filters.css` / `mobile-media-sections.css` / `media-modals.css` içinde ~300+ satır yetim CSS seçicisi mevcut.
  - **Çözüm:** `ack-auto-backup-failed` olayını `BackupSettings`/toast'a bağla; kullanılmayan dosyaları ve ölü CSS'i ayrı temizlik adımında kaldır. **Risk:** Düşük.
- **[P3-2] `reveal_saved_target` Klasörü Seçmek Yerine Açıyor; `RATES_PARTIAL_TTL_MS` Etkisiz:**
  - `src-tauri/src/files.rs:149-153` klasör için `FileAction::Reveal` parametresini yok sayıp `open_project_folder` çağırıyor; `cloud/src/rates.ts:5-6, 285` iki TTL sabitini de 5 dk tanımladığı için eksik yanıt daha erken yenilenmiyor. **Risk:** Çok Düşük.
- **[P3-3] Çapraz Özellik CSS Ödünç Alma (`MobileSettings.tsx:450-560`):** PIN kurulum modalı Namaz Rehberi'nin `.prayer-guide-overlay/.prayer-guide-modal/.prayer-guide-close` sınıflarını ve ~15 inline `style` bloğunu kullanıyor; Namaz Rehberi düzen değişikliği güvenlik modalını bozabilir. **Risk:** Düşük.
- **[P3-4] Küçük Koleksiyon Veri Hijyeni:** `prepareMediaSave` (`shared/media.ts:360-385`) `director` alanını trim'lemiyor; `src/mediaExport.ts:91-101` yeniden açılıp `planned` bırakılan boş `{}` koşusunu `"Tarih yok"` diye dışa aktarıyor; `shared/mediaAiAssistant.ts:455` diğer yerlerde temizlenen `"Başlandı"` metnini yazmaya devam ediyor; `MovieSeriesDialog.archiveAll` (`:161-175`) eklenen filmler için afiş çekimini yeniden tetiklemiyor. **Risk:** Düşük.

---

## 3. Potansiyel Riskler ve Mimari Borçlar

> Bu bölüm henüz doğrulanmış bir hata üretmemiş ancak belirli koşullarda (yoğun kullanım, veri büyümesi, yeni özellik ekleme veya AI müdahalesi) sorun çıkarma olasılığı yüksek olan yapısal borçları ayırır.

### P1 — Yüksek Yapısal Risk

#### [R-P1-1] Bulut ACK AI Çok Turlu + Fallback Toplam Süresinin Mobil İstemci Zaman Aşımını (135s) Aşma Riski
- **Konum:** `mobile/src/mobileAiClient.ts:51-54` (`powerful: 135s`, `fast: 55s`) vs `cloud/src/mobileAi.ts:77-79, 283-334` (`120s` / `45s` *adım başı*, en fazla 3 tur + fallback)
- **Risk:** Her Gemini turu bağımsız zaman aşımı kullandığı için 2 araç turlu güçlü model yanıtı veya `120s` zaman aşımı + `45s` hızlı fallback (165s), mobil istemcinin 135s sınırını aşar; kullanıcı hata görürken Worker arka planda bitirip kotayı düşer.
- **Kademeli Çözüm:** `runCloudMobileAiChat` içinde toplam duvar-saati bütçesi tut (tek turlu 120s güçlü model kuralını koruyarak sonraki turları ve fallback'i kalan bütçeyle sınırla). **Risk:** Orta.

#### [R-P1-2] Tek Bir Senkronize Veri Türü (`Kind`) veya Görev/Koleksiyon Alanı İçin 10–13 Dosyalık Patlama Yarıçapı
- **Konum:** `shared/phone.ts:48,50` (çift 10-kollu üçlü doğrulayıcı), `src/phoneSync.ts`, `src/backupStore.ts`, `src/trashStore.ts`, `cloud/src/{types,sync,routes/syncRoutes,mobileAiTools}.ts`, `mobile/src/store.ts`, `shared/aiReadTools.ts`
- **Risk:** Yeni bir alan veya senkronize tablo eklendiğinde bir dosya unutulduğunda sessiz veri kaybı veya yedek/senkron uyumsuzluğu doğuyor (yukarıdaki P0-1, P1-3, P1-6 bulgularının temel kök sebebi budur).
- **Kademeli Çözüm:** `shared/phone.ts` içinde tek `RECORD_VALIDATORS: Record<Kind, Validator>` haritası kullan; her `Kind` için yedek/senkron/AI kapsamasını doğrulayan tek bir şema-parite birim testi ekle. **Risk:** Orta.

### P2 — Orta Yapısal Risk ve Tekrarlanan Karar Mantığı

- **[R-P2-1] Süresiz Büyüyen D1 Tabloları (`cloud/src/reminders.ts:516-523`):** `rate_limits`, `pairing_codes` ve `remote_commands` temizleniyor ancak `mutations`, `reminder_deliveries`, süresi dolmuş `inbox_items` ve 30 günü geçmiş `ai_threads` mezar taşları hiç budanmıyor. → 15 dakikalık bakım cron'una 30–60 günlük budama sorguları ekle. **Risk:** Düşük.
- **[R-P2-2] Otomatik Taşınabilir Yedekte Tek `.txt` Dosya Yüzünden Süresiz Yedek Durması (`src-tauri/src/portable_backup.rs:304-307`):** `tolerate_missing` (oto-yedek) modunda bile harici bir arşiv/ek dosyasında `password=` veya `Bearer ` benzeri zararsız bir metin geçerse tüm otomatik ZIP yedeği iptal olur (`records.json` redakte edilmesine rağmen). → Yalnızca oto-yedek modunda şüpheli harici dosyayı `skipped_sources` içine alıp uyarı göster, kayıt yedeğini kurtar. **Risk:** Düşük.
- **[R-P2-3] Worker Scraper'larda Eksik Zaman Aşımı ve Önbelleksiz `/api/weather`:** `cloud/src/matches.ts:265,280` ve `cloud/src/routes/publicRoutes.ts:74,327` `AbortSignal.timeout` kullanmıyor; `/api/weather` her mobil açılışta KV önbelleksiz Open-Meteo'ya gidiyor. → 6 sn zaman aşımı + 10–15 dk KV önbellek ekle. **Risk:** Düşük.
- **[R-P2-4] Rust IPC İş Parçacığını Bloklayan Komutlar & Bağlantı Havuzu Eksikliği:** `ip_info.rs:197,212` (`list_listening_ports`/`kill_port_process` senkron `netstat`/`tasklist`/`taskkill` çağırır), `launch_targets.rs:186,212` (`spawn_blocking` içinde `block_on` ile çift iş parçacığı sıçraması), 5 Rust modülünde her çağrıda sıfırdan `reqwest::Client`. → `async + spawn_blocking` ve paylaşımlı `reqwest::Client` (Tauri state). **Risk:** Düşük.
- **[R-P2-5] Çift Platformda Tekrarlanan İş ve UI Karar Mantığı (Bozulma Kök Sebebi):**
  - *Koleksiyon:* Sezon/bölüm/sayfa form sıkıştırması (`MediaFormModal.tsx:197-284` ↔ `MobileMediaModals.tsx:220-320` — ayrıca ondalıklı sayı girilip `completed` seçilirse `prepareMediaSave` yuvarlamadığı için `validMediaItem` reddeder; `changeType` eski alanları silmez), `MediaPoster` (`src/components/MediaPoster.tsx` ↔ `MobileMediaCards.tsx:25-75` birebir kopya), arama/sayaç/filtre bloğu.
  - *Görevler / Sınav:* Sınav görev nesnesi 4 farklı yerde kuruluyor (`DashboardTasksCard`, `Tasks`, `MobileTasksCard`, `ProductViews`) ve `parseExamTask` 2 kez yazılmış.
  - *Pomodoro:* ~120 satırlık hedef eşitleme ve görünüm türetmesi (`PomodoroTimer.tsx:109-174` ↔ `MobilePomodoroCard.tsx:79-170`).
  - *Canlı Araçlar:* Open-Meteo ayrıştırması 4 yerde (`shared/weather.ts`, `publicRoutes.ts`, `mobileAiTools.ts`, `footer_info.rs`), `weatherDescription`/`weatherSymbol` kopya (`src/footerInfo.ts`), `isExcludedNonSeniorMatch` kopya (`cloud/src/matches.ts`), `dateKey()` 7+ yerde, `resolveWorkerUrl` 4+ yerde.
- **[R-P2-6] Mobil Kabukta Aşırı Prop Zinciri:** `useMobileAppController.ts` 80 alanlı düz nesne dönüyor → `MobileApp.tsx` ~65'ini açıyor → `MobileMoreViews.tsx` 44 prop, `MobileFormModal.tsx` 27–31 prop alıyor (`useMobileEditor.ts` görev formu için 11 ayrı `useState` tutuyor). Küçük bir özellik bile 3–4 kabuk dosyasını değiştiriyor. → Dilimlenmiş durum/context ve tek `taskDraft` nesnesine kademeli geçiş.
- **[R-P2-7] `shared/` Düz Yapısı, 37 Tipsiz `ack-*` Olayı ve 42 Dosyaya Dağılmış Açık Tema CSS'i:**
  - `shared/` tek seviyede 86 karışık dosya (`.ts`, `.tsx`, `.css`, `.json`) tutuyor.
  - 37 tipsiz global `window` olayı (özellikle 30 dosyadaki `ack-data-changed`) ilgisiz her yazmada tüm bileşenleri yeniden okutuyor.
  - Aynı 23 `--app-*` tema değişkeni `src/App.css` ve `mobile/src/style.css` içinde birebir kopya; `:root[data-theme="light"]` ezicileri 42 CSS dosyasına yayılmış. → `shared/tokens.css` + küçük `src/events.ts`.
- **[R-P2-8] Monolitik Test Dosyaları ve Kırılgan Regex Testleri:** `tests/core.test.mjs` (2.636 satır), `mobile.test.mjs` (1.466) ve `worker.test.mjs` (1.179) aşırı büyümüş; ilk ikisindeki testlerin ~%30'u çalışma zamanı davranışı yerine `fs.readFileSync` ile kaynak dosya metninde değişken/sınıf adı arıyor. Bu testler güvenli refaktörleri kırarken gerçek davranış hatalarını (P0-1, P1-1..14) kaçırıyor.

### P3 — Düşük Yapısal Risk

- **[R-P3-1] İptal Edilen Cihazın Havadaki `deck_commands` Komutları:** `cloud/src/routes/deckRoutes.ts:109-113` `device_id` tutmadığı için iptal edilen cihazın 60 sn ömürlü `sleep`/`shutdown_now` komutu yine de çalışabilir.
- **[R-P3-2] Geri Alınan Taşınabilir Yedekte Geçici Klasör Sızıntısı (`src/components/BackupSettings.tsx:225,232`):** `catch` bloğunda `keep: true` geçildiği için başarısız geri yükleme sonrası `restored-backups.v1/<token>` diskte kalır.
- **[R-P3-3] Mobil Kilit Ekranının Sınırı:** `mobileSecurity.ts` disk/IndexedDB şifrelemesi değil UI kilidi sağlar (fiziksel gizlilik için uygun; ancak tam şifreleme varsayımıyla karar alınmamalı).
- **[R-P3-4] `phoneSync.ts:208-252` Kuyruk Doluyken Pull + `privacy.rs` Regex Tekrar Derleme:** Masaüstü `phoneSync` kuyrukta öğe varken pull yaparak `cursor` ilerletiyor (veri kaybı yok, gereksiz çakışma turu yaratıyor); `src-tauri/src/privacy.rs` her çağrıda regex derliyor (`OnceLock` ile tek seferlik yapılabilir).

---

## 4. AI Bağlam Maliyeti ve Dosya Dağılımı Analizi

Bir AI oturumunun küçük bir kullanıcı isteği için çok fazla dosya açmak zorunda kalmasının arkasında 3 sıcak bölge var:

| Özellik / Alan | Bugün 1 Değişiklik İçin Okunan/Değişen Dosya | Kök Sebep | Hedef (Kademeli) |
| :--- | :---: | :--- | :---: |
| **Görevler & Sınavlar** | 11–13 dosya | 11 `useState` + 31 prop (`MobileFormModal`), 4 sınav kurucu, masaüstü/mobil ayrı aksiyonlar | 3–5 dosya |
| **Koleksiyon (Medya)** | 8–12 dosya | Ortak hook'lar var ama arama, sıralama, form ilerleme alanları, `MediaPoster` ve hata toast'ı iki tarafta tekrar | 3–4 dosya |
| **Yeni Senkronize Veri / Ayar** | 10–13 dosya | `phone.ts`, `phoneSync.ts`, `backupStore.ts`, `trashStore.ts`, `syncRoutes.ts`, `mobile/store.ts`, `aiReadTools.ts` elle senkron tutuluyor | 4–6 dosya + parite testi |
| **Ders Programı & Hatırlatıcı** | 9–10 dosya | `StudyProgramPanel` (780 satır) + heartbeat LWW eksikliği + `WeeklyPlan` bağlantısızlığı | 3–4 dosya |
| **Merkezi Kabuklar** | 20–47 import | `src/App.tsx` (47), `ackIntegration.ts` (32), `backupStore.ts` (29), `phoneSync.ts` (25), `MobileApp.tsx` (20) | Dilimlenmiş yardımcı/context |

---

## 5. Kritik Akışlar Test ve Doğrulama Kapsam Matrisi

| Özellik / Kritik Akış | Masaüstü Birim | Mobil Birim | Bulut | Rust | E2E (`e2e-check`) | Genel Durum & En Kritik Eksik |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Görevler, Tekrar, Hatırlatma | Güçlü | Güçlü | Güçlü | Güçlü (7) | D + M | **Güçlü** (mobil `priority`/cron `LIMIT 5` senaryosu eksik) |
| Notlar, Sıralama, Ekler | Güçlü | Güçlü | Güçlü | Güçlü | D + M | **İyi** (kirli taslakta 3-yollu birleştirme + 20k sınır testi eksik) |
| Koleksiyon & Seriler | Güçlü | Orta (regex) | Orta | Kısmi | D + M | **Güçlü** — ancak `mediaReleases.ts` (**0 test → P0**), `director` araması ve `MediaHistory` toggle eksik |
| Ders Programı, Sınav, Devamsızlık | Güçlü | Güçlü | Güçlü | Güçlü | D + M | **İyi** — `PlanCalendar` tıklama ve mobil `studyReminders` round-trip testi eksik |
| Abonelikler | Güçlü | Orta | İyi | Güçlü | Sadece D | **Eksik:** Mobil abonelik oluşturma/kaydetme E2E'de yok |
| ACK AI (Salt-okunur, Fallback, Kota) | Güçlü | Orta | Çok Güçlü | Güçlü | D + M (mock) | **Çok Güçlü** — gece 00:00–02:59 UTC testi ve soğuk KV `get_live_info` testi eksik |
| Pomodoro & Odak Geçmişi | Güçlü (12) | **Yok** | Kısmi | — | **Yok** | **Eksik:** `mobilePomodoroStore` / `useMobilePomodoroSync` birim + E2E yok |
| Namaz Vakitleri & Rehber | Güçlü | Regex | İyi | **Yok** | **Yok** | **Zayıf UI/Rust:** `prayer_geo.rs` 0 test, modal E2E yok |
| Hava, Maçlar, Piyasalar, Yurt Menüsü | Kısmi | **Yok** | Orta | **Yok** | **Yok** | **Zayıf:** `shared/weather.ts`, `footer_info.rs` ve `/api/matches` route testi yok |
| Telefon Eşitleme, Gelen Kutusu, Push | Güçlü | Güçlü | Güçlü | Güçlü | Kısmi | **Güçlü** — geri yükleme sonrası yeniden eşitleme (`P1-1`) senaryosu eksik |
| Deck (Uzaktan Kontrol) | **Yok** | **Yok** | 1 test | 3 test | **Yok** | **Zayıf:** `deckClient.ts` ve `MobileDeckView.tsx` testsiz |
| Yedekleme, Geri Yükleme & Çöp | Güçlü | — | — | Güçlü (8) | **Yok** | **Güçlü** — `preserved` satırla yedek alma (`P1-5`) ve >10 MB ZIP testi eksik |
| Mobil Kilit Ekranı (PIN / Face ID) | — | Kısmi | — | — | **Yok** | **Eksik:** Gerçek kilit/sıfırlama temizlik akışı testsiz |
| **Atölye: Dosya Çevirici & PDF** | **0 (kayıtsız)** | — | — | — | **Yok** | **KRİTİK BOŞLUK:** XSS temizleyici (`sanitizeDocumentHtml`), CSV ve PDF araçları 0 gerçek test |
| Uygulama Kısayolları & Güncelleme | Regex | — | — | Kısmi | **Yok** | **Eksik:** `launch_targets.rs` Windows `.exe` testi yok (`P1-7` kaçtı) |

---

## 6. İyi Tasarlanmış ve Kesinlikle Korunması Gereken Yapılar

1. **İki Fazlı Geri Yükleme Günlüğü ve Açılış Kurtarma Kapısı (`src/backupStore.ts`, `src/main.tsx`, `src/conversationStore.ts`):** Geri yükleme öncesi anlık görüntüyü hem IndexedDB hem disk dosyasına `flushStorage` ile kilitleyip açılışta React'ten önce kurtarma çalıştıran tasarım oldukça olgun.
2. **Üç Katmanlı Monotonik Masaüstü Depolama (`src/unlimitedStorage.ts`, `src-tauri/src/backup.rs`):** `localStorage` → IndexedDB → atomik `temp + sync_all + rename` disk aynası ve `STORAGE_REV_KEY` sürüm çözümü eski aynanın yeni veriyi ezmesini önlüyor.
3. **İyimser Eşzamanlılık ve İdempotent Senkronizasyon (`cloud/src/sync.ts`, `mobile/src/store.ts`, `shared/pomodoroHistory.ts`, `shared/textMerge.ts`):** `WHERE version=?` korumalı D1 batch, `mutationId` idempotency, cihaz bazlı CRDT-benzeri Pomodoro birleştirme ve 3-yollu metin birleştirme çok iyi tasarlanmış.
4. **ACK AI Savunma Derinliği (`shared/aiReadToolDefs.json`, `shared/aiSystem.json`, `gemini.rs`, `mobileAi.ts`):** Tek ortak salt-okunur şema, Rust + Cloud + Shared üçlü izin listesi, Gemini 3.x `thoughtSignature` koruması, `FAST_MODEL` geçişinde `thinkingConfig` temizliği, Windows Credential Manager + AES-GCM D1 gizli anahtar saklama.
5. **Koleksiyon Çekirdek Veri ve Gruplama Modülleri (`shared/media.ts`, `shared/mediaIdentity.ts`, `shared/movieSeries.ts`, `shared/useMovieGroups.ts`, `shared/mediaStats.ts`, `cloud/src/imageProxy.ts`):** 63 KiB senkron bütçe koruması, eklemeli tekrar izleme tarihçesi, SSRF korumalı afiş vekili ve 7 günlük istemci katalog önbelleği sağlam.
6. **Sıfır Bağımlılıklı CDP E2E + Vitrin Altyapısı (`scripts/e2e-check.mjs`, `scripts/visual-check.mjs`, `shared/devFixtures.ts`):** Gerçek kullanıcı verisine dokunmayan, şema doğrulamalı (`tests/devFixtures.test.mjs`) hızlı doğrulama hattı.
7. **Sıkı CSS `!important` Disiplini ve Rust Bildirim Güvenliği:** 70 CSS dosyasındaki 16 `!important` kuralının **16/16'sı** yalnızca iOS 16px zoom kuralıdır; `src-tauri/src/reminders.rs` gönderim öncesi talep-kaydı (claim-before-dispatch) ile çifte bildirimi önler.

---

## 7. Mevcut Mimariyi Koruyan Uzun Vadeli Kademeli İyileştirme Planı

> Toplu klasör taşıması veya baştan yazım **önerilmez**. Mevcut `src/`, `mobile/`, `shared/`, `cloud/`, `src-tauri/` yapısı korunarak 4 odaklı fazda ilerlenir; her faz kendi testleriyle bağımsız doğrulanabilir.

### Faz A — Acil Veri Güvenliği ve Doğrulanmış P0/P1 Düzeltmeleri (En Yüksek Etki)
1. **Veri & Senkron Zırhı (P1-1, P1-2, P1-3, P1-4, P1-5, P1-6):** Geri yüklemede `phone-sync` sıfırlama; Rust çıkışta 1,5 sn korumalı `flushStorage` bariyeri; `studyReminders` + `notificationPreferences` için `updatedAt` LWW heartbeat; `reminders.ts` SQL `LIMIT 5` açlığını giderme; `createBackup` eski `mediaItem`/`preserved` dayanıklılığı + `noteOrder` yedeği.
2. **Canlı Kırık Özellikler (P0-1, P1-7, P1-8, P1-9):** `mediaReleases.ts` tablo adı (`media_items` / `mediaItems`); `launch_targets.rs` Windows `\\?\` normalleştirmesi; `aiReadTools.ts` İstanbul tarihi; `mobileAiTools.ts` `get_live_info` paritesi.
3. **Kullanıcı Yüzü P1 Tutarsızlıkları (P1-10..15):** Masaüstü `Notes` 3-yollu birleştirme ve 20k/başlık birleşimi; Mobil görev `priority` + `occurrenceAt` düzeltmesi; `PlanCalendar` callback bağlantısı; Koleksiyon `director` araması + masaüstü hata toast'ı + sıralama birleşimi; `App.tsx` mükerrer `/api/inbox` polling temizliği.
4. **Güvenlik & Test Açıkları (P1-16, P1-17):** Tauri ACL 3 dosya eşitlemesi + test koruması; `tests/converter.test.mjs` gerçek XSS/CSV/PDF testleri.

### Faz B — AI Çalışma Sistemi, Sınır Temizliği ve Regresyon Koruması
1. **Tek Kompakt Proje Haritası (`PROJECT_MAP.md`, ~100–130 satır):** Her özellik için *"iş kuralı nerede, masaüstü/mobil/bulut/Rust dosyaları hangileri, hangi test koşulur"* eşlemesi (bayatlayacak uzun mimari anlatılar yerine).
2. **[AGENTS.md](file:///c:/Users/Alican/Desktop/Projeler/ack-deck/AGENTS.md) İnce Ayarı (3–5 satır):** Şişirmeden yalnızca: belirsizlik/çoklu platform etkisinde kısa etki kontratı, mevcut davranışı varsayılan koruma ve `PROJECT_MAP.md` referansı.
3. **Katman Sınırı Temizliği (`P1-16`):** `ActionMenu`, `reorder.ts`, `PrayerGuideModal`, `PrayerMonthModal` modüllerini `shared/` altına taşı; `mobile/ -> src/` ve `shared/ -> src/` importlarını yasaklayan 15 satırlık birim testi ekle.
4. **Ölü Kod Temizliği (`P3-1`):** Kullanılmayan `src/components/Tasks.tsx` (559 satır), `src-tauri/src/gemini_tools.rs` (546 satır) ve `shared/ChecklistEditor.tsx` dosyalarını kaldır; `ack-auto-backup-failed` olayını UI'a bağla.

### Faz C — Seçici İş/UI Karar Merkezileştirme ve P2 Parite Kapatma
1. **Koleksiyon Ortak Karar Katmanı:** `shared/MediaPoster.tsx`, `matchesMediaSearch`, ortak ilerleme yuvarlama/temizleme ve `P2-9` düzeltmeleri (Masaüstü ve Mobil yalnızca yerleşim/çizim yapsın).
2. **Görevler & Plan Ortak Karar Katmanı:** Tek `buildExamTaskPayload` + `parseExamTask`, tek aralıklı `weeklyPlan` + `studyConflicts(days)`, mobil `useMobileEditor` görev formunun tek `taskDraft` nesnesine indirilmesi.
3. **Senkron/Yedek/Hatırlatma P2 Kapatma:** `PORTABLE_BACKUP` 10 MB/100 MB eşitlemesi, `matchLeadMinutes` ve hatırlatma paritesi (`P2-2`), `aiThreads` çevrimdışı silme senkronu (`P2-3`), `PUT /api/inbox/:id` doğrulaması (`P2-4`), Mobil kilit sıfırlama temizliği (`P2-5`), `hasEncryptedGeminiKey` şifre çözme kontrolü (`P2-6`), AI fallback/429 paritesi (`P2-7`), D1 bakım budaması (`R-P2-1`).
4. **Eksik Kritik Testler:** Mobil abonelik E2E, `mobilePomodoroStore`, `shared/weather.ts`, `shared/phone.ts` tek `RECORD_VALIDATORS` haritası ve `Kind` parite testi.

### Faz D — Uzun Vadeli Büyüme Hijyeni (200K+ Satır Hazırlığı)
1. **Ortak Tasarım ve Olay Altyapısı:** 23 kopya `--app-*` değişkenini `shared/tokens.css` içinde birleştir; 37 `ack-*` olayını küçük bir `src/events.ts` tipli katmanına topla; `MobileSyncContext` ile 44-proplu `MobileMoreViews` zincirini daralt.
2. **Tavan Aşan Dosyaları Kademeli Bölme:** `src-tauri/src/gemini.rs` (testleri `gemini_tests.rs`'e ayır), `shared/prayerGuide.css`, `shared/StudyProgramPanel.tsx`, `mobile/src/mobileAppHelpers.ts`, `src/components/PrayerGuideModal.tsx`, `src/trashStore.ts` (`trashCapture.ts` + `trashRestore.ts` ile 8 yönlü döngüyü kırma).
3. **Monolitik Testleri Özellik Bazlı Ayırma:** `core.test.mjs` ve `mobile.test.mjs` içine yeni test yığmak yerine alan dosyalarına (`tests/<domain>.test.mjs`) yaz ve kırılgan `readFileSync` regex testlerini zamanla davranış testleriyle değiştir.

---

## 8. Denetim Kapsamı ve İncelenmeyen Alanlar

Bu rapordaki her doğrulanmış bulgu, ilgili kaynak dosyaların doğrudan okunmasıyla (P0/P1 bulgularının tamamı çift doğrulamayla) üretilmiştir. Tam şeffaflık adına doğrudan gövdesi okunmayan veya yalnızca özet/arama düzeyinde bakılan alanlar:

- **Tam okunmayan Atölye/Yardımcı UI bileşenleri:** `src/components/FileConverter.tsx`, `src/components/fileConverterEngine.ts`, `src/components/converter/pdfToolsEngine.ts` (yalnızca `fileConverterSafety.ts` ve `test-converter-logic.mjs` okundu), `src/components/SpeedTest.tsx`, `src/components/Files.tsx`, `src/components/PhoneCommands.tsx`, `src/components/UpdateNotice.tsx`, `src/components/UpdateSettings.tsx`, `src/components/AiQuotaMeter.tsx`, `src/components/EditorDialog.tsx`.
- **Tam okunmayan küçük/yardımcı store ve mobil bileşenler:** `src/activityStore.ts`, `src/templateStore.ts`, `src/recentStore.ts`, `src/speedTestStore.ts`, `src/quickCapture.ts`, `src/aiAttachments.ts`, `src/aiPromptHandoff.ts`, `mobile/src/MobileDeckView.tsx`, `mobile/src/MobileAiHistoryDrawer.tsx`, `mobile/src/mobileRefresh.ts`, `mobile/src/mobileSyncEvents.ts`, `mobile/src/attendanceSync.ts`, `mobile/src/useMobileSend.ts`.
- **Tam okunmayan statik veri & eski migrasyonlar:** `shared/prayerCities.ts`, `shared/prayerGuideData.ts`, `shared/MatchDetailsViews.tsx`, `shared/MarketIcon.tsx`, `cloud/migrations/0002..0007, 0011`, `src-tauri/src/bin/phone-owner-setup.rs`, `src-tauri/src/system_check.rs`, `src-tauri/src/portable_backup_tests.rs`.
- **CSS dosyaları:** 70 CSS dosyasının tamamında satır sayısı, `!important`, `:root` değişkenleri ve `:root[data-theme="light"]` otomatik taraması yapılmış; ancak satır içi tam okuma yalnızca ana tema dosyaları ve tavanı aşan/ilgili stil dosyalarıyla sınırlandırılmıştır (`mobile/src/styles/mobile-bul-bakam.css` okunmamıştır).
- **Test yürütmesi:** Bu görev salt-okunur mimari denetim olduğu için `npm test` / `cargo test` / `e2e-check.mjs` çalıştırılmamıştır; test matrisi kaynak kod ve test başlıkları/iddiaları incelenerek çıkarılmıştır.
