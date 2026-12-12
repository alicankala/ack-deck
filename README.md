# ACKDeck

Application ID: `com.alican.ackdeck` · Brand mark: **ACK**

**ACKDeck** is a local-first personal workspace and productivity hub built for Windows desktop (**Tauri 2 + Rust + React + TypeScript**) with an optional companion mobile **PWA** (**Cloudflare Workers + D1 + Web Push**). Updates preserve existing local data and are verified via signed release manifests (`latest.json` + `.sig`).

---

## Key Features

### Desktop Workspace
- **Home (Today):** Daily tasks and study schedule, **Pomodoro Focus Timer & History**, **Match Schedule**, city/district-based **Prayer Times** (with monthly prayer tracking), auto-refreshing **Dormitory Meal Menu**, and live summary cards.
- **Tasks & 3-State Study Tracking:** Tasks with dates, times, priorities, and reminders; inline tracking for scheduled study sessions right in the **Tasks** list via a 3-state toggle (**1st click:** *Completed ✓*, **2nd click:** *Skipped ✕*, **3rd click:** *Pending ○*).
- **Monthly & Weekly Planner:** Unified calendar view for recurring study schedules, tasks, and reminders.
- **Notes & 3-Way Line Merge:** Rich local notes with pinning, file attachments, instant search, and a **3-way line merge** engine that combines non-overlapping offline edits without data loss.
- **Collection (Media Tracker with Auto-Metadata):** Track movies, TV shows, books, and games with automatic catalog lookup for posters, release years, directors/authors/developers, and episode/runtime details — synced **bidirectionally** between desktop and mobile.
- **Unlimited Local Storage Engine:** Hybrid **IndexedDB + atomic local disk store (`unlimited-storage.v1.json`)** architecture that bypasses browser `localStorage` quotas (~5–10 MB) to hold thousands of long notes and collection items at synchronous speed.
- **Subscriptions:** Track monthly/annual recurring payments, due dates, upcoming payment reminders, and an optional summary view.
- **Projects, Workspaces & Built-in Utilities:**
  - Open saved project folders directly in **File Explorer** or **VS Code**.
  - **Workspaces & Shortcuts:** Launch projects, local files/apps (`.exe`), and web URLs together in one click.
  - **Built-in Tools:** File Converter, QR Code Generator, IP Lookup, and Cloudflare Speed Test.
- **Custom Window Chrome & Live Footer Ticker:**
  - Frameless custom title bar supporting multi-monitor dragging and double-click maximize/restore.
  - Live footer ticker displaying **CBRT exchange rates** (`USD`, `EUR`, `GBP`), **Gram Gold** (`GRA`), **BIST 100** (`XU100`), **Crypto** (`BTC`, `ETH`), and hourly **Open-Meteo weather**.
  - Minimize to system tray, launch on Windows startup, and 10-second **Undo** protection.

---

## ACK AI & Privacy

- **Google Gemini Developer API:** Connects directly to the official `https://generativelanguage.googleapis.com/v1beta` endpoint:
  - **Fast Model (`fast`):** Defaults to `gemini-3.5-flash-lite`
  - **Powerful Model (`powerful`):** Defaults to `gemini-3.8-flash` *(automatically falls back to the Fast model on timeout or transient server errors)*
  - Model names can be customized and tested live under **Settings → ACK AI → Edit model names**.
- **Full Module Awareness:** ACK AI can read tasks, notes, projects, subscriptions, study schedules, **weekly study attendance (`attended` / `skipped` / `pending`)**, and **Collection (`mediaItems`)** records; it can recommend movies/shows/books/games and draft new collection entries.
- **Key Security:** On desktop, the Gemini API key is stored in **Windows Credential Manager** and is never written to the repository, `.env` files, `localStorage`, backups, or model prompts. When optional 24/7 Mobile ACK AI is enabled, the key is stored in the cloud solely inside an **AES-GCM** encrypted vault (`ai_secrets`) derived from `PUSH_PRIVATE_KEY`.
- **Confirmed Action Drafts (`Function Calling`):** Creating, editing, or deleting tasks, notes, archives, collection items, and weekly schedules — as well as opening projects/workspaces or running speed tests — only executes after explicit user confirmation via a single-use **Approve** card in chat.
- **Scoped Context & Attachments:** Only local records relevant to the current query are passed to the model. PNG, JPEG, WebP, PDF (up to 8 MB), and UTF-8 TXT (up to 128 KB) attachments are scoped strictly to the sent message. Chat history is stored locally in **IndexedDB**.

---

## ACKDeck Mobile (PWA) & Cloud Sync

The optional **ACKDeck Mobile** companion is an installable iOS/Android **PWA** powered by **Cloudflare Workers + D1 + Web Push**:

- **Bidirectional Sync (`Schema v6`) & Auto-Merge:** Syncs Tasks, Notes, Study Schedules, Study Attendance (`studyAttendance`), Prayer Logs (`prayerLogs`), Pomodoro History (`pomodoroLogs`), and Collection (`mediaItems`) between desktop and mobile, automatically merging offline note edits line-by-line.
- **Direct Mobile ACK AI Chat:** Full mobile AI chat from your phone — works zero-config through the live desktop bridge while your PC is online, or **24/7 while your PC is off** using the encrypted cloud vault.
- **PC-Off Web Push Notifications:** Delivers **Task alarms**, **Study Schedule reminders**, **12:30 Dormitory Meal Menu**, **Subscription due alerts**, and **Prayer times** directly to your phone even when your PC is completely turned off.
- **Inbox & Remote Commands:** Send text, links, voice notes, files/images, or AI drafts from phone to PC, and remotely trigger saved desktop workspaces.
- Setup guide: [PHONE_SETUP.md](PHONE_SETUP.md).

---

## Backup & Recovery

- Create and restore validated local JSON backups (up to 100 MB) from **Settings → Data**.
- Before restoring a backup or applying an app update, a recovery snapshot of existing local data and IndexedDB chat history is captured automatically so state can be rolled back if anything fails.

---

## Development, Testing & Build

```powershell
# Desktop development, build, and core tests
npm run tauri dev
npm run build
node --test tests/core.test.mjs
node scripts/release-audit.mjs

# Rust unit tests (inside src-tauri)
cd src-tauri
cargo test

# Mobile PWA and Cloudflare Worker tests
cd ../mobile; npm run build; npm test
cd ../cloud; npm test

# Windows installers (NSIS .exe and MSI)
cd ..
npx tauri build
```

Built installers are output to `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`.

---

## License

Licensed under the [MIT License](LICENSE).
