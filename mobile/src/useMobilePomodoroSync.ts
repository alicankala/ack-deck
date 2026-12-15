import { useEffect, useRef } from "react";
import type { CloudRecord, Mutation } from "../../shared/phone";
import {
  loadPomodoroLogs,
  mergePomodoroLogDay,
  mergePomodoroLogLists,
  savePomodoroLogs,
  type PomodoroLogDay,
} from "../../shared/pomodoroHistory";

function sameTargetMinutes(a?: Record<string, number>, b?: Record<string, number>): boolean {
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  if (keysA.length !== keysB.length) return false;
  return keysA.every(k => (a?.[k] ?? 0) === (b?.[k] ?? 0));
}

function logDiffers(a: PomodoroLogDay, b: PomodoroLogDay): boolean {
  return (
    a.sessions !== b.sessions ||
    a.minutes !== b.minutes ||
    !sameTargetMinutes(a.targetMinutes, b.targetMinutes)
  );
}

/**
 * Always-mounted mobile Pomodoro log sync:
 * - Pushes completed/partial focus sessions to cloud even when the Odak tab is unmounted
 * - Mirrors pulled cloud pomodoroLogs into localStorage so 4-session cycles & target progress stay aligned
 * - Catches up any offline/local sessions not yet present in cloud records
 */
export function useMobilePomodoroSync(
  records: CloudRecord[],
  saveMutation: (mutation: Mutation) => Promise<void>,
) {
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const saveRef = useRef(saveMutation);
  saveRef.current = saveMutation;
  const pushedSigRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const onSessionCompleted = (event: Event) => {
      const detail = (event as CustomEvent<{ date?: string; minutes?: number; entry?: PomodoroLogDay | null }>).detail;
      if (!detail?.date || typeof detail.minutes !== "number" || !detail.entry) return;
      const dateStr = detail.date;
      const existingRow = recordsRef.current.find(r => r.kind === "pomodoroLogs" && r.id === dateStr && !r.deleted);
      const existingData = existingRow?.data as PomodoroLogDay | undefined;
      const merged = existingData ? mergePomodoroLogDay(existingData, detail.entry) : detail.entry;
      const sig = `${merged.id}:${merged.sessions}:${merged.minutes}:${JSON.stringify(merged.targetMinutes ?? {})}`;
      pushedSigRef.current.add(sig);
      void saveRef.current({
        mutationId: crypto.randomUUID(),
        kind: "pomodoroLogs",
        id: dateStr,
        baseVersion: existingRow?.version ?? 0,
        data: merged,
        deleted: false,
      });
    };
    window.addEventListener("ack-mobile-pomodoro-session-completed", onSessionCompleted);
    return () => window.removeEventListener("ack-mobile-pomodoro-session-completed", onSessionCompleted);
  }, []);

  useEffect(() => {
    const cloudLogs = records
      .filter(r => r.kind === "pomodoroLogs" && !r.deleted && r.data)
      .map(r => r.data as PomodoroLogDay);
    const loaded = loadPomodoroLogs();
    if (loaded.locked) return;

    // 1. Mirror newer cloud logs into local pomodoroLogs storage (keeps 4-session cycle & targetMinutes synced)
    if (cloudLogs.length > 0) {
      const mergedAll = mergePomodoroLogLists(loaded.entries, cloudLogs);
      const changed =
        mergedAll.length !== loaded.entries.length ||
        mergedAll.some(item => {
          const prev = loaded.entries.find(e => e.id === item.id);
          return !prev || logDiffers(prev, item);
        });
      if (changed) {
        savePomodoroLogs(mergedAll, loaded);
      }
    }

    // 2. Push any local logs that have sessions, minutes, or target progress ahead of cloud
    for (const local of loaded.entries) {
      const existingRow = records.find(r => r.kind === "pomodoroLogs" && r.id === local.id && !r.deleted);
      const cloud = existingRow?.data as PomodoroLogDay | undefined;
      const merged = cloud ? mergePomodoroLogDay(local, cloud) : local;
      if (!cloud || logDiffers(cloud, merged)) {
        const sig = `${merged.id}:${merged.sessions}:${merged.minutes}:${JSON.stringify(merged.targetMinutes ?? {})}`;
        if (pushedSigRef.current.has(sig)) continue;
        pushedSigRef.current.add(sig);
        void saveRef.current({
          mutationId: crypto.randomUUID(),
          kind: "pomodoroLogs",
          id: merged.id,
          baseVersion: existingRow?.version ?? 0,
          data: merged,
          deleted: false,
        });
      }
    }
  }, [records]);
}
