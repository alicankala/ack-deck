# ACKDeck

Application ID: `com.alican.ackdeck` · Brand mark: **ACK**

**ACKDeck** is a local-first personal workspace and productivity hub built for Windows desktop (**Tauri 2 + Rust + React + TypeScript**) with an optional companion mobile **PWA** (**Cloudflare Workers + D1 + Web Push**). Updates preserve existing local data and are verified via signed release manifests (`latest.json` + `.sig`).

---

## Key Features

### Desktop Workspace
- **Home (Today):** Daily tasks and study schedule, **Pomodoro Focus Timer & History** (with expandable focus dialog, daily/untimed study targets, partial session recording, and auto-break switch), **Sports Schedule**, city/district-based **Prayer Times** (with monthly prayer tracking and Prayer Guide), and auto-refreshing **Dormitory Meal Menu** with portion calorie estimates.
- **Tasks & 3-State Study Tracking:** Tasks with dates, times, recurrences, and reminders; inline tracking for scheduled study sessions right in the **Tasks** list via a 3-state toggle (**1st click:** *Completed ✓*, **2nd click:** *Skipped ✕*, **3rd click:** *Pending ○*).
- **Monthly & Weekly Planner:** Unified calendar view for recurring study schedules, tasks, and reminders, with direct task creation and editing from calendar days.
- **Notes & 3-Way Line Merge:** Rich local notes with pinning, file attachments, instant search, and a **3-way line merge** engine that combines non-overlapping offline edits without data loss.
- **Collection (Media Tracker with Auto-Metadata):** Track movies, TV shows, books, and games with automatic catalog lookup for posters, release years, directors/authors/developers, and episode/runtime details — synced **bidirectionally** between desktop and mobile.
- **Unlimited Local Storage Engine:** Hybrid **IndexedDB + atomic local disk store (`unlimited-storage.v1.json`)** architecture that bypasses browser `localStorage` quotas (~5–10 MB) to hold thousands of long notes and collection items at synchronous speed.
- **Subscriptions:** Track monthly/annual recurring payments, due dates, upcoming payment reminders, and an optional summary view.
- **Yaz Dostum (Quick Chat & Photo Notes):** Cross-device personal scratch chat with optional photo attachments (paste or drag-and-drop on desktop, camera/gallery on mobile) synced between PC and phone.
- **Custom Window Chrome & Top Bar Widgets:**
  - Full-width frameless custom title bar (`TitleBar`) with top navigation tabs, native system cursor (`cursor: default`), soft/hard refresh, multi-monitor dragging, and maximize/restore.
  - Integrated top-bar widgets for hourly **Open-Meteo weather** (left) and live **Market Ticker** (right) displaying **CBRT exchange rates** (`USD`, `EUR`, `GBP`), **Gram Gold** (`GRA`), **BIST 100** (`XU100`), and **Crypto** (`BTC`, `ETH`).
  - Minimize to system tray, launch on Windows startup, and 10-second **Undo** protection.

---

## ACK AI & Privacy

- **Google Gemini Developer API:** Connects directly to the official `https://generativelanguage.googleapis.com/v1beta` endpoint:
  - **Fast Model (`fast`):** Defaults to `gemini-3.5-flash-lite`
  - **Powerful Model (`powerful`):** Defaults to `gemini-3.8-flash` *(automatically falls back to the Fast model on timeout or transient server errors)*
  - Model names can be customized and tested live under **Settings → ACK AI → Edit model names**.
- **Read-Only Tool Calling:** ACK AI uses a shared, strictly **read-only** tool allowlist (`get_overview`, `query_tasks`, `query_notes`, `query_collection`, `query_routines`, `get_live_info`, `get_desktop_info`) to inspect tasks, notes, projects, subscriptions, study schedules/attendance, Pomodoro/prayer routines, Collection (`mediaItems`), and live match/menu info. No write, delete, or shell tools are exposed to the model.
- **Key Security:** On desktop, the Gemini API key is stored in **Windows Credential Manager** and is never written to the repository, `.env` files, `localStorage`, backups, or model prompts. When optional 24/7 Mobile ACK AI is enabled, the key is stored in the cloud solely inside an **AES-GCM** encrypted vault (`ai_secrets`) derived from `OWNER_SECRET`.
- **Scoped Context & Attachments:** Only local records relevant to the current query are passed to the model. PNG, JPEG, WebP, PDF (up to 8 MB), and UTF-8 TXT (up to 128 KB) attachments are scoped strictly to the sent message. Chat history is stored locally in **IndexedDB**.

---

## ACKDeck Mobile (PWA) & Cloud Sync

The optional **ACKDeck Mobile** companion is an installable iOS/Android **PWA** powered by **Cloudflare Workers + D1 + Web Push**:

- **Bidirectional Sync & Auto-Merge:** Syncs Tasks, Notes, Study Schedules, Study Attendance (`studyAttendance`), Prayer Logs (`prayerLogs`), Pomodoro History (`pomodoroLogs`), Subscriptions, AI Chat Threads, and Collection (`mediaItems`) between desktop and mobile, automatically merging offline note edits line-by-line.
- **Direct 24/7 Mobile ACK AI Chat:** Full read-only mobile AI chat directly from your phone using the encrypted cloud vault — works even while your PC is completely turned off.
- **PC-Off Web Push Notifications:** Delivers **Task alarms**, **Study Schedule reminders**, **12:30 Dormitory Meal Menu**, **Subscription due alerts**, and **Prayer times** directly to your phone even when your PC is completely turned off.
- **Floating 3+1 Navigation & Yaz Dostum:** Quick-access floating bottom bar (**Plan**, **Routine**, **Sports**) plus an expandable **⊞** drawer for **Notes**, **Pomodoro** (full-screen circular ring), **Subscriptions**, **Collection**, **ACK AI**, and **Settings**, alongside **Yaz Dostum** personal chat with photo attachments synced between phone and PC.
- Setup guide: [PHONE_SETUP.md](PHONE_SETUP.md).

---

## Backup & Recovery

- Create and restore validated local JSON backups (up to 100 MB) from **Settings → Data**.
- Before restoring a backup or applying an app update, a recovery snapshot of existing local data and IndexedDB chat history is captured automatically so state can be rolled back if anything fails.

---

## Development, Testing & Build

```powershell
# Desktop development, build, and tests
npm run tauri dev
npm run build
npm test
npm run test:all
node scripts/release-audit.mjs

# Windows installer (NSIS .exe)
npm run tauri build
```

Built installers are output to `src-tauri/target/release/bundle/nsis/`.

---

## License

Licensed under the [MIT License](LICENSE).
