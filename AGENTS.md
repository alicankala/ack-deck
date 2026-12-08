# ACKDeck — Agent Guidance

## 1. Proje Kimliği & Temel İlkeler

ACKDeck; tek kişilik, yerel öncelikli (local-first), gizlilik odaklı Windows masaüstü uygulaması ve eşlikçi mobil PWA'dır:
- **Masaüstü:** Tauri 2 + React 19 + TypeScript + Vite + Rust (`src/`, `src-tauri/`) — ID: `com.alican.ackdeck`
- **Mobil PWA:** React 19 + TypeScript + Vite (`mobile/`) | **Bulut / Senkronizasyon:** Cloudflare Workers + D1 + KV (`cloud/`)
- **Aktif Dizin & Oturum Senkronu:** Yalnızca `C:\Users\Alican\Desktop\Projeler\ack-deck\` içinde çalış. Her oturum başında `git fetch origin` çalıştır; çalışma ağacı temizse ve `origin/main` gerisindeyse `git merge --ff-only origin/main` yap (uncommitted değişiklik varsa önce raporla). Worktree içinde `node_modules` ve `src-tauri/target` için mevcut junction'ları yeniden kullan, boş kalan eski worktree'leri `git worktree prune` ile temizle.
- **Ürün & Tasarım İlkeleri:** Ürün adı her yerde **ACKDeck** olarak korunur. SaaS şişkinliği, hesap sistemi, analitik, telemetri veya reklam yok. Tüm kullanıcı metinleri, hata mesajları ve bildirimler **Türkçe** olmalıdır. Masaüstünde sakin koyu antrasit tonlar, hafif mavi vurgular ve odaklanmaya uygun sade düzen korunur.

---

## 2. Canlıya Alma ve Rutinler

> [!IMPORTANT]
> 1. **Gereksiz Test Tekrarı Yasağı:** Kodda yeni değişiklik yapılmadıysa ve ilgili testler az önce başarıyla geçtiyse deploy/release sırasında testleri ikinci kez koşma.
> 2. Kullanıcı açıkça **"rutinleri yap"** dediyse tüm adımları sırayla uygula:
>    - **Testler:** Değişen katmanların testlerini koş (`tests/`, `mobile/tests/`, `cloud/tests/`, Rust değiştiyse `cargo test`).
>    - **Sürüm Eşitlemesi:** 5 dosyayı birden güncelle: `package.json`, `mobile/package.json`, `cloud/package.json`, `src-tauri/tauri.conf.json`, **`src-tauri/Cargo.toml`**. Ondalık tek basamaklı ilerle: `X.Y.9` → `X.(Y+1).0`, `X.9.9` → `(X+1).0.0` (asla `.10` kullanma).
>    - **Windows Installer & Release:** `$env:TAURI_SIGNING_PRIVATE_KEY = Join-Path $env:USERPROFILE '.tauri/ack-deck-updater.key'` ve `$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''` ayarla → `npm run tauri build` → `node scripts/prepare-update.mjs` → `node scripts/verify-release.mjs`.
>    - **Git (Release'den ÖNCE):** Anlamlı mesajla `git commit` + `git push origin main`.
>    - **GitHub Release:** `gh release create v<sürüm>` ile `.exe`, `.exe.sig`, `.msi` ve `latest.json` dosyalarını yükle.
>    - **Cloudflare Worker:** `mobile/`, `cloud/` veya `shared/` değiştiyse `npm --prefix mobile run build` sonrası `cloud/` içinde `npx wrangler deploy` çalıştır (yalnızca masaüstü değiştiyse atla).
>    - **Yayın Sonrası Özet:** `**Masaüstü**` ve `**Mobil**` başlıkları altında tek kısa liste ver; dosya adı olmadan en fazla 1 satır: `- [ ] **Başlık:** <kısa ne değişti> → <kısa neye bak>`.
> 3. Kullanıcı açıkça **"mobili canlıya al"** dediyse: Yalnızca mobil/bulut testleri (henüz koşulmadıysa) + Cloudflare `wrangler deploy`. Masaüstü release veya git push yapma.
> 4. Kullanıcı açıkça istemedikçe **asla** commit, push, deploy veya release yapma; kodu hazırla, doğrula ve talimat bekle.

---

## 3. Kod Kalitesi, CSS & Dürüstlük Disiplini

> [!WARNING]
> - **Dosya Satır Tavanları:** `.ts`/`.tsx` **~600**, `.css` **~700** (tek dosya = tek özellik/ekran), `.rs` **~800** (testler dahil). Saf statik veri ve test dosyaları hariçtir. Tavana yaklaşan dosyaya yeni özellik yığmadan önce modüllere böl.
> - **CSS & `!important` Disiplini:** Yeni UI/buton eklerken sıfırdan stil yazmak yerine mevcut ortak sınıfları ve CSS değişkenlerini (`var(--app-*)`) kullan; iOS `16px` zoom kuralı dışında yeni `!important` ekleme.
> - **Ortak Kod (`shared/`):** Masaüstü ve mobilde ortak çalışacak yeni iş mantığı, form veya stil doğrudan `shared/` altında yazılır; iki tarafa kopyalanmaz.
> - **Test & Disk Hijyeni:** Testlerde büyük dosya/fikstür/blob oluşturma; saf bellek içi mock kullan, zorunlu geçici dosyaları anında sil, stres/kota testlerini onay almadan çalıştırma (detay: `TESTING_HYGIENE.md`).

> [!IMPORTANT]
> - **Onaysız Koda Dalma Yasağı:** Soru, fikir veya öneri istendiğinde açıkça "yap/uygula/başla" denmeden kod veya dosya düzenleme.
> - **Uydurma / Varsayım Yasağı:** Dosya içeriğini, alan adlarını veya kullanıcı niyetini tahmin etme; önce oku/ara, belirsizse sor.
> - **Yarıda Bırakma Yasağı:** İşi uçtan uca tamamla ve gerçek derleme/test çıktısıyla doğrula.
> - **Canlı Görsel & Etkileşimli Doğrulama:**
  - **Veri Kaydeden Formlar (`e2e-check.mjs`):** Veri kaydeden veya `validMutation` / şema üreten yeni bir form/özellik eklendiğinde `scripts/e2e-check.mjs` içine o akışın gerçek kaydetme testi eklenmeden iş "tamam" sayılmaz (ikon/rehber/sekme için test şişirilmez; yalnızca veri kaydeden formlar test edilir). Her değişiklikten sonra `node scripts/e2e-check.mjs --only=<desktop|mobile|all>` çalıştırılır.
  - **Görsel / Düzen Kontrolü (`visual-check.mjs`):** Yalnızca gerçek CSS, bileşen yerleşimi, tema veya modal düzeni değiştiğinde çalıştırılır (iş mantığı, veri, test veya kural değiştirmeyen saf dosya bölmelerinde **0 PNG**). Varsayılan Ana Sayfa/tüm ekranlar yerine **her zaman yalnızca değişen platform ve değişen sayfa** hedeflenir (`--only=<desktop|mobile> --desktop-pages=<sayfa>` / `--mobile-pages=<sayfa>`); renk/tema değişmediyse `--themes=dark` ile tek PNG, tema değiştiyse `--themes=dark,light` ile 2 PNG alınır. Önce JSON çıktısındaki `overflowPx`/`consoleErrors` kontrol edilir, hata yoksa final PNG `read_file` ile incelenip `--clean` ile temizlenir. `browser` subagent yalnızca scriptin açamadığı özel modal/etkileşimler için kullanılır.
  - **Geliştirme Vitrin Verisi (`?preview=1`):** Masaüstü (`src/devPreview.ts`) ve mobil (`mobile/src/devPreview.ts`) görsel önizlemeleri tek ortak kaynaktan (`shared/devFixtures.ts`) beslenir; `visual-check.mjs` varsayılan olarak `?preview=1` ile dolu ekran görüntüsü alır (`--empty=true` ile boş açılabilir). Yalnızca `import.meta.env.DEV && ?preview=1` durumunda tamamen **bellek-içi** çalışır, production build'e girmez ve gerçek kullanıcı `localStorage`/IndexedDB verilerine asla dokunmaz. Yeni bir ekran, kart veya uç durum eklendiğinde vitrin kaydı yalnızca `shared/devFixtures.ts` içine eklenir.
> - **Dürüst Raporlama:** Başarısız, doğrulanmamış veya belirsiz adımları açıkça bildir.

---

## 4. Powerful Model ("Güçlü Model") & Study Program — DO NOT BREAK

`src-tauri/src/gemini.rs`, `src-tauri/src/gemini_tools.rs`, `src/components/AckAi.tsx`, `src/ackActions.ts` ve `src/ackIntegration.ts` dosyalarında şu kurallar **asla bozulamaz**:
1. **`sendGeminiMessage` asla `withAiTimeout` ile sarılmaz (`AckAi.tsx`):** Rust `gemini_chat` model bütçesini zaten yönetir (`Powerful` 120s, `Fast` 45s); frontend'de sarmalamak Güçlü Modeli erken keser.
2. **Otomatik Hızlı Model Fallback (`gemini.rs`):** `gemini-3.8-flash` HTTP 5xx, timeout, boş candidate veya geçersiz araç çağrısıyla düşerse kullanıcıya hata dönmeden önce `FAST_MODEL` (`gemini-3.5-flash-lite`) ile tamamla.
3. **Düşünmeyen Modelde `thinkingConfig` Temizliği:** `thinking_settings` yalnızca `gemini-3.*` flash modellerinde ayarlanır; `FAST_MODEL` geçişinde `thinkingConfig` payload'dan kaldırılır (yoksa 400 döner).
4. **`maxOutputTokens: 8192` & Rol Birleştirme (`chat_payload`):** Düşünce token'larının araç çağrısını kesmemesi için `8192` korunur; ardışık aynı rol mesajları tek `contents` elemanında birleştirilir.
5. **Ders Programı Araçları (`gemini_tools.rs`):** `create_study_program`, `update_study_program`, `delete_study_program` ve sınırları (`1..=60` seans, `10..=240` dk) korunur.
6. **API Anahtarı Güvenliği:** Yalnızca Windows Credential Manager'da saklanır; asla hardcode edilmez, commit edilmez, `localStorage`'a konmaz, loglanmaz veya frontend'e dönülmez.

---

## 5. Veri Güvenliği & Kalıcılık

- Kullanıcı verileri (Görevler, Notlar, Ders Programları, Namaz, Koleksiyon, Abonelikler) her şeyden önemlidir; kestirme olarak `localStorage` veya DB sıfırlanmaz (`clear()`).
- Şema değişiklikleri geriye dönük uyumlu (additive) yapılır; başarısız geri yüklemede kurtarma kaydı (journal) silinmez ve üzerine yazılmaz.

---

## 6. Mobil PWA & Senkronizasyon Standartları

1. **Hedef Cihaz Ölçüleri & iPhone 11 (`414×896 @2x`, kart içi ~350px usable):** Masaüstü ana monitör **2560×1440 @ %125** (`2048×1152` CSS px, `1.25x`), ikinci monitör **2560×1600 @ %110** (`2327×1455` CSS px, `1.1x`), mobil **iPhone 11** (`414×896` CSS px, `2x`). Kart içinde başlık, sayaç ve butonlar tek satıra sıkıştırılmaz (2 satırlı yapı). iOS otomatik zoom'u önlemek için tüm mobil form elemanlarında `font-size: 16px !important` kullanılır; alt sayfalarda `autoFocus` kullanılmaz.
2. **Başlık & Hava Durumu:** Mobil üst şeritte solda karşılama ("İyi günler, Alican"), sağda hava durumu butonu bulunur; araya ekstra buton konmaz.
3. **Tek Seferlik Face ID:** Biyometrik kilit açıkken açılışta yalnızca 1 kez sorulur; çift prompt veya zorlayıcı tekrar düğmesi eklenmez.
4. **Altınkalem Yemek Menüsü 2-Kademeli Önbellek:** 1. Kademe Worker KV `dorm-menu:cache` (3 saat TTL), 2. Kademe istemci `isDormMenuFresh()` (2.5 saat).
