import { useEffect, useRef, useState } from "react";
import { productMetadata } from "../../shared/productivity";
import { isOccurrenceCompleted, nextOccurrence, scheduleDate, type Recurrence } from "../../shared/recurrence";
import { studyBlocks, type StudyProgram } from "../../shared/studyPrograms";
import {
  loadStudyAttendance,
  saveStudyAttendance,
  setStudyBlockStatus,
  cycleAttendanceStatus,
  canonicalAttendanceDay,
  groupStudyAttendanceByDay,
  type StudyAttendanceDay,
  type AttendanceEntry,
} from "../../shared/studyAttendance";
import { readLegacyLocalMedia } from "../../shared/media";
import { loadPrayerConfig, lookupTurkeyCity } from "../../shared/prayerTimes";
import { fetchMobileWeather, loadWeatherCache, type WeatherData } from "../../shared/weather";
import type { CloudRecord, Mutation, PhoneTask } from "../../shared/phone";
import { enqueue, saveState, type MobileState } from "./store";
import { canClearPendingAttendance } from "./attendanceSync";

export const dateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const PENDING_ATTENDANCE_KEY = "ack-deck.study-attendance-pending.v1";
function readPendingAttendanceDays(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PENDING_ATTENDANCE_KEY) ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) : []);
  } catch {
    return new Set();
  }
}
function persistPendingAttendanceDays(days: Set<string>) {
  try { localStorage.setItem(PENDING_ATTENDANCE_KEY, JSON.stringify([...days])); } catch {}
}

export async function migrateLegacyMobileStorage(initial: MobileState): Promise<MobileState> {
  let state = initial;
  try {
    let dirty = false;
    const markMigrated: string[] = [];
    if (localStorage.getItem("ack-deck.media-migrated.v1") !== "1") {
      const legacyMedia = readLegacyLocalMedia();
      for (const item of legacyMedia) {
        if (!state.records.some(r => r.kind === "mediaItems" && r.id === item.id)) {
          state = enqueue(state, {
            mutationId: crypto.randomUUID(),
            kind: "mediaItems",
            id: item.id,
            baseVersion: 0,
            deleted: false,
            data: item,
          });
          dirty = true;
        }
      }
      markMigrated.push("ack-deck.media-migrated.v1");
    }
    if (localStorage.getItem("ack-deck.study-att-migrated.v1") !== "1") {
      const legacyDays = groupStudyAttendanceByDay(loadStudyAttendance());
      for (const dayObj of legacyDays) {
        if (!state.records.some(r => r.kind === "studyAttendance" && r.id === dayObj.id)) {
          state = enqueue(state, {
            mutationId: crypto.randomUUID(),
            kind: "studyAttendance",
            id: dayObj.id,
            baseVersion: 0,
            deleted: false,
            data: dayObj,
          });
          dirty = true;
        }
      }
      markMigrated.push("ack-deck.study-att-migrated.v1");
    }
    if (dirty) await saveState(state);
    for (const key of markMigrated) localStorage.setItem(key, "1");
  } catch {}
  return state;
}

export function buildTaskMutationData(params: {
  editing: CloudRecord | null;
  title: string;
  date: string;
  time: string;
  reminder: boolean;
  reminderLead: number;
  reminderDaily?: boolean;
  reminderTime?: string | null;
  projectId: string;
  recurrence: Recurrence | null;
}): PhoneTask {
  const { editing, title, date, time, reminder, reminderLead, reminderDaily = false, reminderTime = null, projectId, recurrence } = params;
  const previous = editing?.data as PhoneTask | undefined;
  const changed =
    JSON.stringify(recurrence) !== JSON.stringify(previous?.recurrence ?? null) ||
    date !== previous?.dueDate ||
    time !== previous?.dueTime;
  const rule = recurrence && changed ? { ...recurrence, start: date, time } : recurrence;
  const first = rule && changed ? nextOccurrence(rule, Date.parse(date + "T00:00:00Z") - 86400000) : null;
  if (rule && (!date || !time || (changed && !first))) {
    throw new Error("Tekrar için tarih, saat ve günleri kontrol edin.");
  }
  const dueAt =
    first?.at ??
    (!changed && previous?.snoozedUntil
      ? previous.snoozedUntil
      : rule
      ? previous?.dueAt ?? null
      : date && time
      ? new Date(`${date}T${time}:00`).getTime()
      : null);

  return {
    ...productMetadata(previous ?? {}),
    checklist: previous?.checklist ?? [],
    projectId: projectId || null,
    reminderLeadMinutes: reminderLead,
    reminderDaily: !rule && reminder && reminderDaily ? true : undefined,
    reminderTime: !rule && reminder && (reminderDaily || reminderLead >= 1440) && reminderTime ? reminderTime : undefined,
    text: title.trim(),
    completed: rule && changed ? false : editing?.data && "completed" in editing.data ? editing.data.completed : false,
    dueDate: first?.date ?? (date || null),
    dueTime: time || null,
    recurrence: rule,
    occurrenceAt: changed ? dueAt : previous?.occurrenceAt ?? dueAt,
    lastCompletedAt: previous?.lastCompletedAt ?? null,
    snoozedUntil: changed ? null : previous?.snoozedUntil ?? null,
    priority: previous?.priority ?? "normal",
    reminder,
    dueAt,
    timezone: rule?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function buildSnoozedTaskData(task: PhoneTask, minutes: number): PhoneTask {
  const future = new Date();
  if (minutes === 1440) future.setDate(future.getDate() + 1);
  else future.setMinutes(future.getMinutes() + minutes);
  future.setSeconds(0, 0);
  return {
    ...task,
    snoozedUntil: future.getTime(),
    occurrenceAt: task.occurrenceAt ?? task.dueAt,
    dueDate: task.recurrence ? task.dueDate : dateKey(future),
    dueTime:
      task.recurrence
        ? task.dueTime
        : `${String(future.getHours()).padStart(2, "0")}:${String(future.getMinutes()).padStart(2, "0")}`,
    dueAt: future.getTime(),
    timezone: task.recurrence?.timezone ?? task.timezone,
    reminder: true,
    completed: false,
  };
}

export function useMobileWeather() {
  const [weather, setWeather] = useState<WeatherData | null>(() => loadWeatherCache());
  const [weatherError, setWeatherError] = useState(false);
  const [weatherModalOpen, setWeatherModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function updateWeather() {
      try {
        let city = "Karabük";
        const rawCity = localStorage.getItem("ack-deck.weather-city.v1");
        if (rawCity) {
          try {
            const parsed = JSON.parse(rawCity);
            if (typeof parsed === "string" && parsed.trim()) city = parsed.trim();
          } catch {}
        } else {
          const prayer = loadPrayerConfig();
          if (prayer.city) city = prayer.city;
        }
        const cityData = lookupTurkeyCity(city);
        const targetCity = cityData ? cityData.city : "Karabük";
        const targetLat = cityData ? cityData.lat : 41.20488;
        const targetLng = cityData ? cityData.lng : 32.62768;
        const w = await fetchMobileWeather(targetCity, targetLat, targetLng);
        if (active) {
          if (w) {
            setWeather(w);
            setWeatherError(false);
          } else {
            setWeatherError(true);
          }
        }
      } catch {
        if (active) {
          setWeatherError(true);
        }
      }
    }

    void updateWeather();
    const onForceRefresh = (event: Event) => {
      const task = updateWeather();
      (event as CustomEvent<{ register?: (p: Promise<unknown>) => void }>).detail?.register?.(task);
    };
    const interval = setInterval(() => {
      if (!document.hidden) void updateWeather();
    }, 30 * 60 * 1000);
    window.addEventListener("ack-weather-city-changed", updateWeather);
    window.addEventListener("ack-mobile-force-refresh", onForceRefresh);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("ack-weather-city-changed", updateWeather);
      window.removeEventListener("ack-mobile-force-refresh", onForceRefresh);
    };
  }, []);

  return { weather, weatherError, weatherModalOpen, setWeatherModalOpen };
}

export function useMobileStudyAttendance(params: {
  ready: boolean;
  records: CloudRecord[];
  isLockedRef: { current: boolean };
  getLatestRecords: () => CloudRecord[];
  saveMutation: (mutation: Mutation) => Promise<void>;
}) {
  const { ready, records, isLockedRef, getLatestRecords, saveMutation } = params;
  const [attendance, setAttendance] = useState(() => loadStudyAttendance());
  const pendingAttendanceDays = useRef(readPendingAttendanceDays());
  const attendanceVersions = useRef(new Map<string, number>());
  const attendanceSyncTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const attendanceSyncInFlight = useRef<Set<string>>(new Set());
  const flushAttendanceSyncRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!ready) return;
    for (const dateStr of pendingAttendanceDays.current) scheduleAttendanceSync(dateStr);
  }, [ready]);

  useEffect(() => {
    const flushPending = () => flushAttendanceSyncRef.current();
    window.addEventListener("pagehide", flushPending);
    document.addEventListener("visibilitychange", flushPending);
    return () => {
      window.removeEventListener("pagehide", flushPending);
      document.removeEventListener("visibilitychange", flushPending);
      attendanceSyncTimers.current.forEach(timer => clearTimeout(timer));
      attendanceSyncTimers.current.clear();
      flushPending();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const attRows = records.filter(r => r.kind === "studyAttendance");
    if (attRows.length === 0) return;
    const currentLocal = loadStudyAttendance();
    const merged: Record<string, AttendanceEntry> = {};
    for (const [k, v] of Object.entries(currentLocal)) {
      const d = k.slice(-10);
      if (pendingAttendanceDays.current.has(d)) merged[k] = v;
    }
    for (const row of attRows) {
      if (row.deleted || !row.data || pendingAttendanceDays.current.has(row.id)) continue;
      const dayData = row.data as StudyAttendanceDay;
      for (const [k, v] of Object.entries(dayData.entries)) {
        merged[k] = v;
      }
    }
    if (JSON.stringify(merged) !== JSON.stringify(currentLocal)) {
      saveStudyAttendance(merged);
      setAttendance(merged);
    }
  }, [ready, records]);

  function flushAttendanceDay(dateStr: string) {
    const timer = attendanceSyncTimers.current.get(dateStr);
    if (timer) clearTimeout(timer);
    attendanceSyncTimers.current.delete(dateStr);
    if (attendanceSyncInFlight.current.has(dateStr)) return;
    if (isLockedRef.current) {
      scheduleAttendanceSync(dateStr);
      return;
    }
    const versionAtStart = attendanceVersions.current.get(dateStr) ?? 0;
    const latestMap = loadStudyAttendance();
    const dayObj = canonicalAttendanceDay(dateStr, latestMap, Date.now());
    const hasEntries = Object.keys(dayObj.entries).length > 0;
    const existingRow = getLatestRecords().find(r => r.kind === "studyAttendance" && r.id === dateStr);
    if (!hasEntries && (!existingRow || existingRow.deleted)) {
      pendingAttendanceDays.current.delete(dateStr);
      persistPendingAttendanceDays(pendingAttendanceDays.current);
      return;
    }
    attendanceSyncInFlight.current.add(dateStr);
    let saveFailed = false;
    void saveMutation({
      mutationId: crypto.randomUUID(),
      kind: "studyAttendance",
      id: dateStr,
      baseVersion: existingRow?.version ?? 0,
      deleted: !hasEntries,
      data: hasEntries ? dayObj : null,
    }).then(() => {
      if (canClearPendingAttendance(versionAtStart, attendanceVersions.current.get(dateStr) ?? 0)) {
        pendingAttendanceDays.current.delete(dateStr);
        persistPendingAttendanceDays(pendingAttendanceDays.current);
      }
    }).catch(() => {
      saveFailed = true;
      window.setTimeout(() => scheduleAttendanceSync(dateStr), 1000);
    }).finally(() => {
      attendanceSyncInFlight.current.delete(dateStr);
      if (!saveFailed && pendingAttendanceDays.current.has(dateStr)) scheduleAttendanceSync(dateStr);
    });
  }

  function flushAllAttendance() {
    for (const dateStr of pendingAttendanceDays.current) flushAttendanceDay(dateStr);
  }
  flushAttendanceSyncRef.current = flushAllAttendance;

  function scheduleAttendanceSync(dateStr: string) {
    const prevTimer = attendanceSyncTimers.current.get(dateStr);
    if (prevTimer) clearTimeout(prevTimer);
    const timer = setTimeout(async () => {
      flushAttendanceDay(dateStr);
    }, 450);
    attendanceSyncTimers.current.set(dateStr, timer);
  }

  function toggleMobileStudyBlock(blockId: string, desiredStatus?: "attended" | "skipped") {
    const current = attendance[blockId]?.status;
    const nextStatus = desiredStatus
      ? (current === desiredStatus ? null : desiredStatus)
      : cycleAttendanceStatus(current);
    const dateStr = blockId.slice(-10);
    attendanceVersions.current.set(dateStr, (attendanceVersions.current.get(dateStr) ?? 0) + 1);
    pendingAttendanceDays.current.add(dateStr);
    persistPendingAttendanceDays(pendingAttendanceDays.current);
    const nextMap = setStudyBlockStatus(blockId, nextStatus);
    setAttendance(nextMap);
    scheduleAttendanceSync(dateStr);
  }

  function markMobileStudyAttended(blockId: string) {
    if (attendance[blockId]?.status === "attended") return;
    const dateStr = blockId.slice(-10);
    attendanceVersions.current.set(dateStr, (attendanceVersions.current.get(dateStr) ?? 0) + 1);
    pendingAttendanceDays.current.add(dateStr);
    persistPendingAttendanceDays(pendingAttendanceDays.current);
    const nextMap = setStudyBlockStatus(blockId, "attended");
    setAttendance(nextMap);
    scheduleAttendanceSync(dateStr);
  }

  return { attendance, toggleMobileStudyBlock, markMobileStudyAttended };
}

export function useMobileHashRouting(params: {
  setPage: (p: string) => void;
  setRoutineTab: (t: "daily" | "focus") => void;
  setNotesTab: (t: "notes" | "subscriptions" | "media") => void;
  setSendTab: (t: "deck" | "send" | "ai") => void;
  setNotificationTask: (id: string | null) => void;
}) {
  const { setPage, setRoutineTab, setNotesTab, setSendTab, setNotificationTask } = params;

  useEffect(() => {
    function handleHashRoute(urlOrHash?: string) {
      let hashStr = "";
      if (typeof urlOrHash === "string") {
        const idx = urlOrHash.indexOf("#");
        hashStr = idx !== -1 ? urlOrHash.slice(idx + 1) : urlOrHash;
      } else {
        hashStr = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
      }
      if (!hashStr) return;

      if (hashStr === "prayer" || hashStr.startsWith("prayer")) {
        setPage("routine");
        setRoutineTab("focus");
        setTimeout(() => {
          document.querySelector(".mobile-prayer-card")?.scrollIntoView({ behavior: "smooth" });
        }, 200);
        return;
      }

      const urlParams = new URLSearchParams(hashStr);
      const task = urlParams.get("task");
      if (task) {
        setNotificationTask(task);
        setPage("today");
        return;
      }

      const p = urlParams.get("page");
      if (p === "prayer") {
        setPage("routine");
        setRoutineTab("focus");
        setTimeout(() => {
          document.querySelector(".mobile-prayer-card")?.scrollIntoView({ behavior: "smooth" });
        }, 200);
      } else if (p === "routine") {
        setPage("routine");
        setRoutineTab("daily");
      } else if (p === "focus" || p === "pomodoro") {
        setPage("routine");
        setRoutineTab("focus");
      } else if (p === "subscriptions") {
        setPage("notes");
        setNotesTab("subscriptions");
      } else if (p === "plan" || p === "calendar") {
        setPage("plan");
      } else if (p === "notes") {
        setPage("notes");
        setNotesTab("notes");
      } else if (p === "today" || p === "tasks") {
        setPage("today");
      } else if (p === "deck") {
        setPage("send");
        setSendTab("deck");
      } else if (p === "send") {
        setPage("send");
        setSendTab("send");
      } else if (p === "ai") {
        setPage("send");
        setSendTab("ai");
      } else if (p === "media") {
        setPage("notes");
        setNotesTab("media");
      } else if (p === "settings") {
        setPage("settings");
      }
    }

    function consumePendingNav(): Promise<string | null> {
      if (typeof indexedDB === "undefined") return Promise.resolve(null);
      return new Promise((resolve) => {
        try {
          const req = indexedDB.open("ack-deck-sw-nav", 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("nav")) req.result.createObjectStore("nav");
          };
          req.onsuccess = () => {
            try {
              const db = req.result;
              const tx = db.transaction("nav", "readwrite");
              const store = tx.objectStore("nav");
              const getReq = store.get("pending");
              getReq.onsuccess = () => {
                const val = getReq.result as { url?: string; at?: number } | undefined;
                if (val) store.delete("pending");
                tx.oncomplete = () => {
                  db.close();
                  if (val?.url && typeof val.at === "number" && Date.now() - val.at < 45_000) {
                    resolve(val.url);
                  } else {
                    resolve(null);
                  }
                };
              };
              getReq.onerror = () => { db.close(); resolve(null); };
            } catch {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }

    const raw = location.hash.startsWith("#") ? location.hash.slice(1) : location.hash;
    const urlParams = new URLSearchParams(raw);
    const hasRouteTarget = Boolean(
      urlParams.get("task") || urlParams.get("page") || raw.startsWith("pair="),
    );
    if (hasRouteTarget) {
      handleHashRoute();
    } else if (raw) {
      try {
        history.replaceState(null, "", location.pathname);
      } catch {}
    }

    const checkPendingNav = () => {
      void consumePendingNav().then((pendingUrl) => {
        if (pendingUrl) handleHashRoute(pendingUrl);
      });
    };
    checkPendingNav();

    const change = () => handleHashRoute();
    window.addEventListener("hashchange", change);
    const onVisibility = () => {
      if (document.visibilityState === "visible") checkPendingNav();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "ack-navigate" && typeof e.data?.url === "string") {
        handleHashRoute(e.data.url);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);

    // iOS standalone PWA keyboard guard: hide fixed bottom nav while typing
    // and settle viewport scroll offset after blur.
    let blurTimer: number | null = null;
    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    const viewport = window.visualViewport;
    let aiPage: HTMLElement | null = null;
    const resizeChat = () => {
      if (!aiPage || !viewport || viewport.scale !== 1) return;
      aiPage.style.setProperty("--ai-visible-height", viewport.height + "px");
      // The chat scrolls internally. Undo Safari's automatic document pan.
      if (window.scrollY) window.scrollTo(0, 0);
    };
    const releaseChat = () => {
      viewport?.removeEventListener("resize", resizeChat);
      viewport?.removeEventListener("scroll", resizeChat);
      aiPage?.style.removeProperty("--ai-visible-height");
      aiPage = null;
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!isEditable(e.target)) return;
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      releaseChat();
      aiPage = (e.target as HTMLElement).closest(".ai-page .mobile-ai-composer")?.closest(".ai-page") ?? null;
      document.body.classList.add("ios-keyboard-open");
      if (aiPage) {
        viewport?.addEventListener("resize", resizeChat);
        viewport?.addEventListener("scroll", resizeChat);
        resizeChat();
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!isEditable(e.target)) return;
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!isEditable(document.activeElement)) {
          document.body.classList.remove("ios-keyboard-open");
          if (aiPage?.isConnected) window.scrollTo(0, 0);
          releaseChat();
        }
      }, 120);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      releaseChat();
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      document.body.classList.remove("ios-keyboard-open");
      window.removeEventListener("hashchange", change);
      document.removeEventListener("visibilitychange", onVisibility);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}

export function deriveMobileAppData(records: CloudRecord[]) {
  const tasks = records.filter(row => row.kind === "tasks" && !row.deleted && row.data);
  const today = dateKey();
  const displayedDate = (task: PhoneTask) => scheduleDate(task) ?? "";
  const unfinished = tasks
    .filter(row => !isOccurrenceCompleted(row.data as PhoneTask))
    .sort(
      (a, b) =>
        (displayedDate(a.data as PhoneTask) || "9999").localeCompare(displayedDate(b.data as PhoneTask) || "9999") ||
        ((a.data as PhoneTask).dueTime ?? "").localeCompare((b.data as PhoneTask).dueTime ?? "")
    );

  const todayTasks = unfinished.filter(row => {
    const t = row.data as PhoneTask;
    const d = displayedDate(t);
    return !d || d === today || (!t.recurrence && d < today);
  });

  const studyPrograms = records
    .filter(row => row.kind === "studyPrograms" && !row.deleted && row.data)
    .map(row => row.data as StudyProgram);
  const allWeekStudyBlocks = studyBlocks(studyPrograms, new Date());
  const todayStudyBlocks = allWeekStudyBlocks.filter(b => b.date === today);

  const currentHour = new Date().getHours();
  const mobileGreeting =
    currentHour >= 5 && currentHour < 12
      ? "Günaydın, Alican"
      : currentHour >= 12 && currentHour < 18
      ? "İyi günler, Alican"
      : currentHour >= 18 && currentHour < 24
      ? "İyi akşamlar, Alican"
      : "İyi geceler, Alican";

  const notesCount = records.filter(r => r.kind === "notes" && !r.deleted).length;

  return {
    tasks,
    today,
    unfinished,
    todayTasks,
    allWeekStudyBlocks,
    todayStudyBlocks,
    mobileGreeting,
    notesCount,
  };
}

