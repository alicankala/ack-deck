# ACKDeck özellik haritası

İlgili satırdan başla. Bir simgenin gerçek çağıranlarını bulmak için örneğin `git grep -n mediaView -- shared src mobile/src` çalıştır.
Tablodaki klasörler sütun başlığındaki dizine göredir. Dosya uzantıları arama kolaylığı için kısaltıldı.

| Özellik | Ortak kurallar (shared/) | Masaüstü (src/) | Mobil (mobile/src/) | Bulut (cloud/src/) |
| --- | --- | --- | --- | --- |
| Uygulama ve gezinme | ActionMenu | App, navigation, events, useDesktop, components/TitleBar, components/FooterTicker, desktopRefresh | MobileApp, MobileNav, useMobileAppController, MobileSyncContext | index |
| Görev ve tekrar | phone, recurrence, taskReminders, taskFilters, TaskGroupedLists | taskStore, taskActions, components/DashboardTasksCard, components/TaskEditorDialog | mobileAppHelpers, useMobileEditor, MobileTasksCard, MobileFormModal | sync, reminders |
| Aylık plan ve sınav | PlanCalendar, ExamDialog, weeklyPlan | components/WeeklyPlan | ProductViews, MobilePlanView | sync |
| Ders ve katılım | studyPrograms, StudyProgramPanel, studyAttendance | studyProgramStore, studyReminderStore | attendanceSync, studyReminderSync | routes/syncRoutes, reminders |
| Not ve sıralama | phone, noteOrder, reorder | notesStore, components/Notes, noteOrderStore | NoteEditor, useMobileEditor, noteOrderSync | sync |
| Koleksiyon | media, mediaGrouping, mediaIdentity, mediaForm, MediaPoster | mediaStore, components/MediaTracker, components/MediaCollectionView, components/MediaFormModal | MobileMediaTracker, MobileMediaCards, MobileMediaModals | mediaReleases |
| Film serileri | movieNames, movieSeries, useMovieGroups, MovieSeriesDialog | components/MediaTracker | MobileMediaTracker | movieSeries, routes/publicRoutes |
| Abonelik | subscriptions | subscriptionStore, components/Subscriptions | MobilePlanView | reminders |
| Namaz | prayerTimes, PrayerGuideModal, PrayerMonthModal | prayerStore, components/PrayerWidget | MobilePrayerCard | reminders |
| Pomodoro | pomodoroHistory, pomodoroState, pomodoroStore, PomodoroHistoryModal, PomodoroIcon | pomodoroStore, components/PomodoroTimer | mobilePomodoroStore, useMobilePomodoroSync, MobilePomodoroCard | sync |
| Maç ve yemek | matches, matchDetails, dormMenu, mealCalories, CardIcons | useMatchReminder, dormMenuDesktop, components/DormMenuCard, components/MatchWidget | MobileMatchCard, MobileDormMenuCard | matches, mackolikFixtures, matchDetails, dormMenuCache, dormCalories |
| Hava durumu | weather, WeatherHourlyChart, WeatherIcon | footerInfo, components/WeatherWidget | MobileWeatherModal, MobileShellParts | routes/publicRoutes |
| ACK AI | aiReadToolDefs.json, aiReadTools, aiReadToolsExtra, aiSystem.json | components/AckAi, desktopAiTools, geminiClient | MobileAiChat, mobileAiClient | mobileAi, mobileAiTools |
| Yaz Dostum | ScratchPanel, scratchPhotos, phone | components/DesktopScratch, scratchStore, phoneSync | MobileTasksCard, useMobileEditor, store | routes/syncRoutes, sync |
| Evren | phone | usePhoneCompanion | MobileEvrenView, MobileMediaTracker, MobileAiChat | routes/syncRoutes, routes/attachmentRoutes |
| Telefon ve çakışma | phone, reminderSync, notificationPreferences | phoneSync, usePhoneCompanion, phoneClient | useMobileSync, store, mobileWrites, mobileDiagnostics, MobileSettings | routes/syncRoutes, sync |
| Yedek ve geri alma | privacy | backupStore, unlimitedStorage, conversationStore, safeExit, trashCapture, trashRestore | — | — |
| Geliştirme verisi | devFixtures | devPreview | devPreview | — |

Mobil servis çalışanı `mobile/public/sw.js` dosyasındadır. Pomodoro düğmeleri `shared/pomodoroControls.css`, ortak modal/sheet/KPI iskeletleri `shared/modals.css`, Bul Bakam ortak stilleri `shared/bulBakam.css`, ACK AI ortak sohbet stilleri `shared/aiShared.css` ve genel tema `shared/tokens.css` üzerinden yönetilir.

## Kritik yollar

- Masaüstü bileşenleri `src/components/` altında. Ortak kod ve mobil, masaüstünden içe aktarma yapmaz.
- Yeni eşitlenen alanı kullanıcı girişinden başlayarak kayıt, doğrulama, kuyruk, Worker ve karşı cihaz okumasına kadar izle. D1 tabloları `cloud/migrations/` altında.
- Geri yükleme sırasında kurtarma kaydını koru. Eşitleme tekrar açılınca önce bulut kayıtları okunur. Eski silme kuyruğu yeniden gönderilmez.
- Yerel komutlarda `src-tauri/src/lib.rs`, `src-tauri/build.rs` ve `src-tauri/permissions/desktop.toml` birlikte kontrol edilir. Yeni izin için ihtiyaç ve pencere kapsamını doğrula.
- Rust tarafında yedekler `backup.rs` ve `portable_backup.rs`, çıkış `desktop.rs`, telefon `phone.rs`, model `gemini.rs` üzerinden yürür.

## Test seçimi

- Veri kaybı için `tests/backupSafety.test.mjs`, `tests/storageReliability.test.mjs` ve `tests/trash.test.mjs`.
- Koleksiyon için `tests/media*.test.mjs`, ACK AI için `tests/aiRecordQuery.test.mjs`, katman ve izinler için `tests/architecture.test.mjs`.
- Mobil için `mobile/tests/`, bulut için `cloud/tests/edgeCases.test.mjs`, `cloud/tests/worker.test.mjs` ve `cloud/tests/cronBudget.test.mjs`.
- Platform testleri, görsel kontroller, kayıt akışları ve yayın kuralları için [AGENTS.md](AGENTS.md) geçerlidir.
