/**
 * Shared development-only showcase fixtures for ACKDeck (desktop + mobile).
 *
 * Isolation guarantee:
 * - Loaded ONLY when `import.meta.env.DEV && ?preview=1` (tree-shaken out of production builds).
 * - Never touches real user localStorage, IndexedDB, or cloud sync state.
 * - Single source of truth for visual verification (`scripts/visual-check.mjs`) and dev previews.
 */
import type { MediaItem } from "./media";

export const previewMovieSeries = [
  { title: "Dune", year: "2021", imdbId: "tt1160419" },
  { title: "Dune: Part Two", year: "2024", imdbId: "tt15239678" },
  { title: "Dune: Part Three", year: "2026", imdbId: "tt31378509" },
];

export const previewMechStatus = {
  available: true,
  chargeLimit: 80 as number | null,
  lastProfile: 4 as number | null,
  profiles: [
    { slot: 3, label: "🌙 Sessiz" },
    { slot: 4, label: "⚖️ Dengeli" },
    { slot: 5, label: "⚡ Tam Güç" },
  ],
};
import type { Recurrence } from "./recurrence";
import type { ChecklistItem } from "./productivity";
import type { Subscription } from "./subscriptions";
import type { StudyProgram } from "./studyPrograms";

export type DevFixtureTask = {
  id: string;
  text: string;
  completed: boolean;
  dueDate: string | null;
  dueTime: string | null;
  reminder: boolean;
  recurrence?: Recurrence | null;
  checklist?: ChecklistItem[];
  dueAt: number | null;
  timezone: string;
};

export type DevFixtureNote = {
  id: string;
  title: string;
  content: string;
  updatedAt: number;
};

export type DevFixtureAiMessage = {
  sources?:import("./aiChatSources").ChatSource[];
  references?:import("./aiChatSources").ChatLink[];
  role: "user" | "model";
  text: string;
};

export type DevFixtureBundle = {
  now: number;
  today: string;
  scratches: import("./phone").Scratch[];
  tasks: DevFixtureTask[];
  studyPrograms: StudyProgram[];
  notes: DevFixtureNote[];
  mediaItems: MediaItem[];
  subscriptions: Subscription[];
  aiMessages: DevFixtureAiMessage[];
};

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function offsetFixtureDate(days: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + days);
  return formatIsoDate(d);
}

/**
 * Compact, schema-valid showcase dataset covering key UI edge cases:
 * - Tasks: checklist, weekly recurring, upcoming, completed
 * - Notes: multi-line study note + short idea note
 * - Media: multi-entry movie series (Dune), active series & book, planned game, rewatched movie, dropped series
 * - Subscriptions: due soon with reminder, active plans, paused plan
 * - ACK AI: sample user/assistant exchange (no live API calls)
 */
export function buildDevFixtureBundle(now: number = Date.now()): DevFixtureBundle {
  const baseDate = new Date(now);
  const today = formatIsoDate(baseDate);
  const tomorrow = offsetFixtureDate(1, baseDate);
  const weekday = baseDate.getDay();
  const dayOfMonth = baseDate.getDate();

  const tasks: DevFixtureTask[] = [
    {
      id: "preview-task-1",
      text: "Sayısal Analiz ödevini tamamla",
      completed: false,
      dueDate: today,
      dueTime: "18:00",
      reminder: false,
      checklist: [
        { id: "chk-1", text: "Lagrange interpolasyon soruları", completed: true },
        { id: "chk-2", text: "Newton-Raphson hata analizi", completed: false },
        { id: "chk-3", text: "PDF çıktısını kontrol et", completed: false },
      ],
      dueAt: null,
      timezone: "Europe/Istanbul",
    },
    {
      id: "preview-task-2",
      text: "Haftalık abonelik ve bütçe kontrolü",
      completed: false,
      dueDate: today,
      dueTime: "20:30",
      reminder: false,
      recurrence: {
        frequency: "weekly",
        interval: 1,
        weekdays: [weekday],
        dayOfMonth,
        start: today,
        time: "20:30",
        timezone: "Europe/Istanbul",
        endDate: null,
        count: null,
      },
      dueAt: null,
      timezone: "Europe/Istanbul",
    },
    {
      id: "preview-task-3",
      text: "Veri Yapıları laboratuvar raporu",
      completed: false,
      dueDate: tomorrow,
      dueTime: "14:00",
      reminder: false,
      dueAt: null,
      timezone: "Europe/Istanbul",
    },
    {
      id: "preview-task-4",
      text: "Kütüphaneden kitap iadesi",
      completed: true,
      dueDate: today,
      dueTime: null,
      reminder: false,
      dueAt: null,
      timezone: "Europe/Istanbul",
    },
  ];

  const notes: DevFixtureNote[] = [
    {
      id: "preview-note-1",
      title: "Sayısal Analiz — Hafta 9 Özeti",
      content:
        "İnterpolasyon ve sayısal türev formülleri:\n- Lagrange polinomu düğüm noktalarından tam geçer.\n- Merkezi fark formülü O(h^2) hata mertebesine sahiptir.\n- Sınav öncesi 3. bölüm sonu sorularını tekrar çöz.",
      updatedAt: now - 300_000,
    },
    {
      id: "preview-note-2",
      title: "Hafta Sonu Okuma & İzleme Planı",
      content: "Dune: Part Two'yu bitir, ardından Suç ve Ceza'da 300. sayfaya geç.",
      updatedAt: now - 3_600_000,
    },
  ];

  const mediaItems: MediaItem[] = [
    { id: "preview-mixed-film", type: "movie", title: "Magic Carpet Ride", year: "2005", imdbId: "tt0470883",
      status: "completed", isHistorical: true, createdAt: now, updatedAt: now },
    { id: "preview-mixed-series", type: "series", title: "Money Trap: The Karun Treasure", year: "2026-2026",
      imdbId: "tt38732131", status: "completed", completedDate: offsetFixtureDate(-3, baseDate), createdAt: now, updatedAt: now },
    { id: "preview-history-book", type: "book", title: "Kürk Mantolu Madonna", year: "1943",
      status: "completed", isHistorical: true, historicalYear: 2019, rating: 9, createdAt: now, updatedAt: now },
    { id: "preview-history-game", type: "game", title: "Portal", year: "2007",
      status: "completed", isHistorical: true, createdAt: now, updatedAt: now },
    {
      id: "preview-media-dune-1",
      type: "movie",
      title: "Dune",
      year: "2021",
      creator: "Denis Villeneuve",
      status: "completed",
      imdbId: "tt1160419",
      imdbRating: 8.0,
      runtimeMinutes: 155,
      director: "Denis Villeneuve",
      rating: 8.8,
      completedDate: offsetFixtureDate(-45, baseDate),
      review: "Görsel dünya ve ses tasarımı harika.",
      createdAt: now - 7000,
      updatedAt: now - 6000,
    },
    {
      id: "preview-media-dune-2",
      type: "movie",
      title: "Dune: Part Two",
      year: "2024",
      creator: "Denis Villeneuve",
      status: "in_progress",
      progress: "1. saat 15 dk",
      imdbId: "tt15239678",
      imdbRating: 8.5,
      runtimeMinutes: 166,
      director: "Denis Villeneuve",
      createdAt: now - 6000,
      updatedAt: now - 1500,
    },
    {
      id: "preview-media-severance",
      type: "series",
      title: "Severance",
      year: "2022",
      creator: "Dan Erickson",
      status: "in_progress",
      currentSeason: 2,
      currentEpisode: 4,
      progress: "S2 B4",
      imdbId: "tt11280740",
      imdbRating: 8.7,
      totalSeasons: 2,
      director: "Ben Stiller",
      seasonRatings: [
        { season: 1, rating: 9.0 },
        { season: 2, rating: 8.8 },
      ],
      review: "Atmosferi çok iyi, 2. sezon temposu yükseldi.",
      createdAt: now - 5000,
      updatedAt: now - 1000,
    },
    {
      id: "preview-media-book",
      type: "book",
      title: "Suç ve Ceza",
      year: "1866",
      creator: "Fyodor Dostoyevski",
      status: "in_progress",
      currentPage: 210,
      totalPages: 687,
      progress: "210 / 687 s.",
      review: "Psikolojik gerilim çok güçlü.",
      createdAt: now - 4000,
      updatedAt: now - 2000,
    },
    {
      id: "preview-media-game",
      type: "game",
      title: "Hollow Knight: Silksong",
      year: "2025",
      creator: "Team Cherry",
      status: "planned",
      progress: "Steam",
      createdAt: now - 3000,
      updatedAt: now - 3000,
    },
    {
      id: "preview-media-inception",
      type: "movie",
      title: "Inception",
      year: "2010",
      creator: "Christopher Nolan",
      status: "completed",
      imdbId: "tt1375666",
      imdbRating: 8.8,
      runtimeMinutes: 148,
      director: "Christopher Nolan",
      rating: 9.5,
      completedDate: offsetFixtureDate(-12, baseDate),
      runs: [
        { end: offsetFixtureDate(-400, baseDate), rating: 7 },
        { end: offsetFixtureDate(-12, baseDate), rating: 9.5 },
      ],
      review: "İkinci izleyişte detaylar daha net oturuyor.",
      createdAt: now - 2000,
      updatedAt: now - 4000,
    },
    {
      id: "preview-media-lost",
      type: "series",
      title: "Lost",
      year: "2004",
      creator: "Damon Lindelof",
      status: "in_progress",
      droppedAt: offsetFixtureDate(-20, baseDate),
      currentSeason: 3,
      currentEpisode: 4,
      progress: "S3 B4",
      imdbId: "tt0411008",
      imdbRating: 8.3,
      totalSeasons: 6,
      director: "J.J. Abrams",
      seasonRatings: [
        { season: 1, rating: 8.5 },
        { season: 2, rating: 7.5 },
        { season: 3, rating: 6.5 },
      ],
      review: "3. sezonda tempo düştü, şimdilik bıraktım.",
      createdAt: now - 1000,
      updatedAt: now - 5000,
    },
  ];

  const subscriptions: Subscription[] = [
    {
      id: "preview-sub-1",
      name: "YouTube Premium Aile",
      category: "Medya",
      amount: 159.99,
      currency: "TRY",
      cycle: "monthly",
      periodDays: 30,
      nextPayment: offsetFixtureDate(4, baseDate),
      autoRenew: true,
      status: "active",
      website: "https://youtube.com",
      note: "",
      icon: "",
      reminderDays: 3,
      timezone: "Europe/Istanbul",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "preview-sub-2",
      name: "Spotify Öğrenci",
      category: "Müzik",
      amount: 32.99,
      currency: "TRY",
      cycle: "monthly",
      periodDays: 30,
      nextPayment: offsetFixtureDate(14, baseDate),
      autoRenew: true,
      status: "active",
      website: "https://spotify.com",
      note: "",
      icon: "",
      reminderDays: null,
      timezone: "Europe/Istanbul",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "preview-sub-3",
      name: "Apple iCloud+ 200 GB",
      category: "Bulut",
      amount: 129.99,
      currency: "TRY",
      cycle: "monthly",
      periodDays: 30,
      nextPayment: offsetFixtureDate(22, baseDate),
      autoRenew: true,
      status: "active",
      website: "https://icloud.com",
      note: "",
      icon: "",
      reminderDays: null,
      timezone: "Europe/Istanbul",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "preview-sub-4",
      name: "Netflix Standart Plan",
      category: "Medya",
      amount: 229.99,
      currency: "TRY",
      cycle: "monthly",
      periodDays: 30,
      nextPayment: offsetFixtureDate(19, baseDate),
      autoRenew: false,
      status: "paused",
      website: "https://netflix.com",
      note: "",
      icon: "",
      reminderDays: null,
      timezone: "Europe/Istanbul",
      createdAt: now,
      updatedAt: now,
    },
  ];

  const aiMessages: DevFixtureAiMessage[] = [
    {
      role: "user",
      text: "Bugün öncelikli görevlerim ve devam eden dizilerim neler?",
    },
    {
      role: "model",
      sources:["tasks","media"],
      references:[{source:"media",id:"preview-media-severance",label:"Severance"},{source:"tasks",id:tasks[0].id,label:tasks[0].text}],
      text: "Bugün için **Sayısal Analiz ödevini tamamla** (18:00, 1/3 alt görev bitti) öncelikli görünüyor. Akşam 20:30'da haftalık abonelik kontrolün var.\n\nKoleksiyonunda **Severance** (S2 B4) ve **Dune** serisi aktif; **Lost** ise yarım bırakılanlar bölümünde.",
    },
  ];

  return {
    now,
    today,
    scratches: [
      { id: "preview-pc", sender: "desktop", text: "Devre 1 final soruları, sayfa 24–28", updatedAt: now - 480000 },
      { id: "preview-scratch", sender: "mobile", text: "Kitapçıya uğra", updatedAt: now - 60000 },
    ],
    tasks,
    studyPrograms: [{
      id: "preview-program", name: "Final hazırlığı", startDate: today, endDate: today,
      timezone: "Europe/Istanbul", active: true, updatedAt: now,
      sessions: [{
        id: "preview-focus", subject: "Genel Çalışma", topic: "", weekdays: [weekday || 7],
        time: "", minutes: 180,
      }],
    }],
    notes,
    mediaItems,
    subscriptions,
    aiMessages,
  };
}
