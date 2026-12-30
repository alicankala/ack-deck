import { createMobileWrites } from "./mobileWrites";
import { diagnostic } from "./mobileDiagnostics";
import { listenForSyncEvents } from "./mobileSyncEvents";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { NoteOrderState } from "../../shared/noteOrder";
import { loadPrayerConfig, savePrayerConfig, shouldApplyRemotePrayerConfig, type PrayerTimesConfig } from "../../shared/prayerTimes";
import { migrateLegacyMobileStorage } from "./mobileAppHelpers";
import { reconcileMobileNoteOrder } from "./noteOrderSync";
import { runMobilePostSyncRefresh } from "./mobileRefresh";
import type { MobileInboxItem } from "./MobileSendView";
import { buildDevPreviewState, isDevPreviewEnabled } from "./devPreview";
import { api, sessionStartupNotice, confirmRevocation, consumePrefetchedState, emptyState, isAuthRevokedError, json, peekCachedState, revokedState, saveState, synchronize, type MobileState } from "./store";
import { createStudyReminderWriter, readPendingStudyReminders, readStudyReminders, writeStudyRemindersLocally, type StudyReminderPreference } from "./studyReminderSync";

type UseMobileSyncParams = {
  stopRecordingRef: { current: () => void };
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
};

const RESUME_SYNC_THRESHOLD_MS = 3_000;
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
  const [writes] = useState(createMobileWrites);
  const rerun = useRef(false);
  isLockedRef.current = isLocked;

  const lastSyncTimeRef = useRef<number>(Date.now());
  const retryNeeded = useRef(false);
  const syncing = useRef(false);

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

  async function publish(value: MobileState) {
    if (!(import.meta.env.DEV && isDevPreviewEnabled())) {
      try { await saveState(value); }
      catch (error) { diagnostic("writeError"); throw error; }
    }
    ref.current = value;
    setState(value);
  }

  function editLocal(change: (current: MobileState) => MobileState) {
    const token = ref.current.token;
    return writes.edit(async () => {
      const current = ref.current;
      if (!token || current.token !== token || isLockedRef.current) throw new Error("Oturum değişti. Tekrar dene.");
      const next = change(current);
      await publish(next);
      return next;
    });
  }

  async function commit(value: MobileState) {
    const expected = ref.current;
    if (syncing.current && !value.sessionClosed) throw new Error("Eşitleme sürüyor. Biraz sonra deneyin.");
    await writes.edit(async () => {
      if (expected !== ref.current) throw new Error("Kayıt değişti. Tekrar dene.");
      await publish(value);
    });
  }

  async function clearRevokedSession(current: MobileState) {
    await writes.edit(async () => {
      if (current.token !== ref.current.token) return;
      const next = revokedState(ref.current);
      ref.current = next;
      setState(next);
      setInbox([]);
      setInboxLoaded(false);
      setOnline(false);
      setPush(false);
      retryNeeded.current = false;
      try {
        await saveState(next);
        setError(next.queue.length || next.conflicts.length
          ? "Cihaz erişimi kaldırıldı. Bekleyen değişiklikler telefonda korundu. Devam etmek için yeniden eşleştirin."
          : "Cihaz erişimi kaldırıldı. Yeniden eşleştirmek için masaüstünden yeni kod oluşturun.");
      } catch {
        setError("Erişim kaldırıldı ancak oturum değişikliği telefona kaydedilemedi. Depolama alanını kontrol edin.");
      }
    });
  }

  async function refresh(value = ref.current, silent = false) {
    if (import.meta.env.DEV && isDevPreviewEnabled()) return;
    if (!value.token || value.token !== ref.current.token || isLockedRef.current) return;
    if (locked.current) {
      if (syncing.current && ref.current.queue.length) rerun.current = true;
      return;
    }
    locked.current = true;
    syncing.current = true;
    if (!silent) setError("");
    const revision = writes.version();
    await writes.idle();
    const checkpoint = (snapshot: MobileState) => writes.checkpoint(revision, async () => {
      // synchronize değiştirilebilir kopyayla devam eder. Arayüz ayrı kopya görür.
      await publish(structuredClone(snapshot));
    });
    const startTime = Date.now();
    const reminderVersionAtStart = studyRemindersVersionRef.current;
    try {
      if (revision !== writes.version()) throw writes.superseded;
      if (value.token !== ref.current.token) return;
      const next = await synchronize(ref.current, api, checkpoint);
      if (revision !== writes.version()) throw writes.superseded;
      retryNeeded.current = next.queue.length > 0;
      if (next.queue.length) {
        setNotice(`Bekleyen ${next.queue.length} işlem var. Eşitleme otomatik devam edecek.`);
        return;
      }
      lastSyncTimeRef.current = Date.now();
      const [status, list] = await Promise.all([
        api<{
          online: boolean;
          notifications: boolean;
          prayerConfig?: PrayerTimesConfig;
          studyReminders?: { id: string; leadMinutes: number | null }[];
          noteOrder?: NoteOrderState | null;
        }>(next, "status"),
        api<{ items: MobileInboxItem[] }>(next, "inbox"),
      ]);
      if (revision !== writes.version()) throw writes.superseded;
      setOnline(status.online);
      setPush(status.notifications);
      setInbox(list.items);
      setInboxLoaded(true);
      if (status.prayerConfig && shouldApplyRemotePrayerConfig(loadPrayerConfig(), status.prayerConfig)) {
        savePrayerConfig(status.prayerConfig);
        window.dispatchEvent(new Event("ack-weather-city-changed"));
      }
      await reconcileMobileNoteOrder(next, status.noteOrder, checkpoint);
      if (revision !== writes.version()) throw writes.superseded;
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
      if (isAuthRevokedError(e) && await confirmRevocation(value)) {
        await clearRevokedSession(value);
        return;
      }
      if (e === writes.superseded || revision !== writes.version()) {
        rerun.current = true;
        return;
      }
      diagnostic(navigator.onLine ? "syncError" : "offline");
      retryNeeded.current = true;
      if (!silent) {
        setError(
          navigator.onLine
            ? e instanceof Error
              ? e.message
              : "Eşitleme tamamlanamadı."
            : "Çevrimdışı — bağlantı gelince eşitlenecek."
        );
      }

    } finally {
      syncing.current = false;
      locked.current = false;
      if (rerun.current) {
        rerun.current = false;
        if (ref.current.token && !isLockedRef.current && navigator.onLine) void refresh(ref.current, true);
      }
    }
  }

  useEffect(() => {
    if (import.meta.env.DEV && isDevPreviewEnabled()) {
      const preview = new URLSearchParams(location.search).get("page") === "pairing" ? emptyState() : buildDevPreviewState();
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
    let completed = false;
    void consumePrefetchedState()
      .then(async (value) => {
        if (active) {
          const initial = await migrateLegacyMobileStorage(value);
          if (!active) return;
          if (!initial.token) setError(sessionStartupNotice());
          ref.current = initial;
          setState(initial);
          completed = true;
          setName(initial.name);
          setReady(true);
          void refresh(initial, true);
        }
      })
      .catch(err => { if (active) setError(err instanceof Error ? err.message : "Telefon kayıtları okunamadı."); });
    return () => {
      if (!completed) bootstrappedRef.current = false;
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
    if (retryNeeded.current || ref.current.queue.length) return refresh(ref.current, true);
    const current = ref.current;
    try {
      const res = await api<{ online: boolean }>(current, "status");
      if (current !== ref.current || locked.current) return;
      setOnline(res.online);
    } catch (e) {
      if (isAuthRevokedError(e) && current === ref.current && !locked.current) {
        locked.current = syncing.current = true;
        try {
          if (await confirmRevocation(current) && current === ref.current) await clearRevokedSession(current);
          else retryNeeded.current = true;
        }
        finally { locked.current = syncing.current = false; }
      }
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

  useEffect(() => listenForSyncEvents(handleResumeSync, stopRecordingRef), []);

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
      const next = { ...current, sessionClosed: false, token: result.token, name: cleanName };
      await commit(next);
      diagnostic("paired");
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
    studyReminders, updateStudyReminder, editLocal, commit, refresh, pair,
  };
}
