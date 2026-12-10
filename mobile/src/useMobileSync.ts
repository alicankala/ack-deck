import { useEffect, useRef, useState, type FormEvent } from "react";
import { loadPrayerConfig, savePrayerConfig, shouldApplyRemotePrayerConfig, type PrayerTimesConfig } from "../../shared/prayerTimes";
import { migrateLegacyMobileStorage } from "./mobileAppHelpers";
import { runMobilePostSyncRefresh } from "./mobileRefresh";
import type { MobileInboxItem } from "./MobileSendView";
import { buildDevPreviewState, isDevPreviewEnabled } from "./devPreview";
import { api, consumePrefetchedState, emptyState, isAuthRevokedError, json, peekCachedState, readState, saveState, synchronize, type MobileState } from "./store";
import { createStudyReminderWriter, readPendingStudyReminders, readStudyReminders, writeStudyRemindersLocally, type StudyReminderPreference } from "./studyReminderSync";

type UseMobileSyncParams = {
  stopRecordingRef: { current: () => void };
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
};

const RESUME_SYNC_THRESHOLD_MS = 30_000;
/** Core sync state, IndexedDB bootstrap/migration, resume polling, pairing, and lock/study-reminder persistence. */
export function useMobileSync({ stopRecordingRef, isLocked, setIsLocked }: UseMobileSyncParams) {
  const initialCached = !isLocked ? peekCachedState() : null;
  const [state, setState] = useState<MobileState>(() => initialCached ?? emptyState());
  const [ready, setReady] = useState(() => Boolean(initialCached));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [code, setCode] = useState(() => new URLSearchParams(location.hash.slice(1)).get("pair") ?? "");
  const [name, setName] = useState("iPhone");
  const [online, setOnline] = useState(false);
  const [push, setPush] = useState(false);
  const [showPostPairPush, setShowPostPairPush] = useState(false);
  const [inbox, setInbox] = useState<MobileInboxItem[]>([]);
  const [inboxLoaded, setInboxLoaded] = useState(false);
  const [studyReminders, setStudyReminders] = useState<StudyReminderPreference[]>(readStudyReminders);
  const studyRemindersRef = useRef(studyReminders);
  const studyRemindersVersionRef = useRef(0);
  const studyReminderWriterRef = useRef(createStudyReminderWriter());

  const ref = useRef(state);
  const locked = useRef(false);
  const isLockedRef = useRef(isLocked);
  const wasLockedRef = useRef(isLocked);
  const bootstrappedRef = useRef(false);
  ref.current = state;
  isLockedRef.current = isLocked;

  const lastSyncTimeRef = useRef<number>(Date.now());
  const resumeTimerRef = useRef<number | null>(null);

  function updateStudyReminder(programId: string, leadMinutes: number | null) {
    const next = [...studyRemindersRef.current.filter((x) => x.id !== programId), { id: programId, leadMinutes }];
    studyRemindersRef.current = next;
    studyRemindersVersionRef.current += 1;
    setStudyReminders(next);
    writeStudyRemindersLocally(next);
    void persistStudyReminders(next).catch(() => {});
  }

  function persistStudyReminders(reminders: StudyReminderPreference[]) {
    return studyReminderWriterRef.current(() => ref.current, reminders);
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 1600);
    return () => clearTimeout(timer);
  }, [notice]);

  async function commit(value: MobileState) {
    if (import.meta.env.DEV && isDevPreviewEnabled()) {
      ref.current = value;
      setState(value);
      return;
    }
    await saveState(value);
    ref.current = value;
    setState(value);
  }

  async function clearRevokedSession() {
    try { await commit({ ...emptyState(), name: ref.current.name || "iPhone" }); } catch {}
    setOnline(false);
    setPush(false);
    setError("Bu cihazın erişimi kaldırılmış. Yeniden eşleştirmek için masaüstünden yeni kod oluşturun.");
  }

  async function refresh(value = ref.current, silent = false) {
    if (import.meta.env.DEV && isDevPreviewEnabled()) return;
    if (!value.token || locked.current) return;
    locked.current = true;
    if (!silent) {
      setBusy(true);
      setError("");
    }
    const startTime = Date.now();
    const reminderVersionAtStart = studyRemindersVersionRef.current;
    try {
      const next = await synchronize(value);
      ref.current = next;
      setState(next);
      lastSyncTimeRef.current = Date.now();
      const [status, list] = await Promise.all([
        api<{
          online: boolean;
          notifications: boolean;
          prayerConfig?: PrayerTimesConfig;
          studyReminders?: { id: string; leadMinutes: number | null }[];
        }>(next, "status"),
        api<{ items: MobileInboxItem[] }>(next, "inbox"),
      ]);
      setOnline(status.online);
      setPush(status.notifications);
      setInbox(list.items);
      setInboxLoaded(true);
      if (status.prayerConfig && shouldApplyRemotePrayerConfig(loadPrayerConfig(), status.prayerConfig)) {
        savePrayerConfig(status.prayerConfig);
        window.dispatchEvent(new Event("ack-weather-city-changed"));
      }
      if (Array.isArray(status.studyReminders)) {
        if (studyRemindersVersionRef.current !== reminderVersionAtStart) {
          const current = studyRemindersRef.current;
          setStudyReminders(current);
          void persistStudyReminders(current).catch(() => {});
        } else {
          const pending = readPendingStudyReminders();
          if (pending) {
            studyRemindersRef.current = pending;
            setStudyReminders(pending);
            void persistStudyReminders(pending).catch(() => {});
          } else {
            studyRemindersRef.current = status.studyReminders;
            setStudyReminders(status.studyReminders);
            try {
              localStorage.setItem("ack-deck.study-reminders.v1", JSON.stringify(status.studyReminders));
            } catch {}
          }
        }
      }
      if (!silent) {
        await runMobilePostSyncRefresh(next, startTime);
        const elapsed = Date.now() - startTime;
        if (elapsed < 350) await new Promise((r) => setTimeout(r, 350 - elapsed));
        setNotice(next.conflicts.length ? "Eşitleme çakışması var; iki sürüm de korundu." : "Eşitlendi");
      } else if (next.conflicts.length) {
        setNotice("Eşitleme çakışması var; iki sürüm de korundu.");
      }
    } catch (e) {
      if (isAuthRevokedError(e)) { await clearRevokedSession(); return; }
      if (!silent) {
        setError(
          navigator.onLine
            ? e instanceof Error
              ? e.message
              : "Eşitleme tamamlanamadı."
            : "Çevrimdışı — bağlantı gelince eşitlenecek."
        );
      }
      try {
        const saved = await readState();
        ref.current = saved;
        setState(saved);
      } catch {}
    } finally {
      locked.current = false;
      if (!silent) setBusy(false);
    }
  }

  useEffect(() => {
    if (import.meta.env.DEV && isDevPreviewEnabled()) {
      const preview = buildDevPreviewState();
      ref.current = preview;
      setState(preview);
      setName(preview.name);
      setOnline(true);
      setIsLocked(false);
      setReady(true);
      bootstrappedRef.current = true;
      return;
    }
    if (isLocked || bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    let active = true;
    void consumePrefetchedState()
      .then(async (value) => {
        if (active) {
          const initial = await migrateLegacyMobileStorage(value);
          ref.current = initial;
          setState(initial);
          setName(initial.name);
          setReady(true);
          void refresh(initial, true);
        }
      })
      .catch(() => setError("Telefon kayıtları okunamadı. Mevcut veriler korundu."));
    return () => {
      active = false;
    };
  }, [isLocked]);

  useEffect(() => {
    const reconnect = () => {
      if (!isLockedRef.current && bootstrappedRef.current) void refresh();
    };
    window.addEventListener("online", reconnect);
    return () => {
      window.removeEventListener("online", reconnect);
      stopRecordingRef.current();
    };
  }, []);

  async function checkOnlineStatus() {
    if (import.meta.env.DEV && isDevPreviewEnabled()) return;
    if (isLockedRef.current || !ref.current.token || document.hidden || !navigator.onLine || locked.current) return;
    try {
      const res = await api<{ online: boolean }>(ref.current, "status");
      setOnline(res.online);
    } catch (e) {
      if (isAuthRevokedError(e)) await clearRevokedSession();
    }
  }

  async function handleResumeSync() {
    if (isLockedRef.current || document.hidden || !ref.current.token || !navigator.onLine) return;
    if (Date.now() - lastSyncTimeRef.current >= RESUME_SYNC_THRESHOLD_MS) {
      await refresh(ref.current, true);
    } else {
      await checkOnlineStatus();
    }
  }

  useEffect(() => {
    const unlockedNow = wasLockedRef.current && !isLocked;
    wasLockedRef.current = isLocked;
    if (unlockedNow && bootstrappedRef.current && ref.current.token) {
      void handleResumeSync();
    }
  }, [isLocked]);

  useEffect(() => {
    const triggerResumeCheck = () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = window.setTimeout(() => void handleResumeSync(), 120);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopRecordingRef.current();
      } else {
        triggerResumeCheck();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", triggerResumeCheck);
    const poller = setInterval(() => void checkOnlineStatus(), 60_000);
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", triggerResumeCheck);
      clearInterval(poller);
    };
  }, []);

  async function pair(event: FormEvent) {
    event.preventDefault();
    if (!ready || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    let pairedState: MobileState | null = null;
    try {
      const current = ref.current;
      const cleanName = name.trim() || "iPhone";
      const result = await api<{ token: string }>(current, "pair/exchange", json({ code: code.trim(), name: cleanName }));
      const next = { ...current, token: result.token, name: cleanName };
      await commit(next);
      history.replaceState(null, "", location.pathname);
      setCode("");
      setShowPostPairPush(true);
      setNotice("Telefon eşleştirildi.");
      pairedState = next;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Eşleştirme tamamlanamadı.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
    if (pairedState) {
      await refresh(pairedState);
    }
  }

  return {
    state, stateRef: ref, lockedRef: locked, ready, busy, setBusy, error, setError, notice, setNotice,
    code, setCode, name, setName, online, push, setPush,
    showPostPairPush, dismissPostPairPush: () => setShowPostPairPush(false),
    isLocked, setIsLocked, inbox, setInbox, inboxLoaded,
    studyReminders, updateStudyReminder, commit, refresh, pair,
  };
}
