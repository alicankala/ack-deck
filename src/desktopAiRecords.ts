import { planChat } from "../shared/aiChatPlan";
import { type AiRecords } from "../shared/aiRecordQuery";
import { groupStudyAttendanceByDay, loadStudyAttendanceSnapshot } from "../shared/studyAttendance";
import { loadPomodoroLogs } from "../shared/pomodoroHistory";
import { loadMedia } from "./mediaStore";
import { loadTasks } from "./taskStore";
import { loadNotes } from "./notesStore";
import { loadStudyPrograms } from "./studyProgramStore";
import { loadSubscriptions } from "./subscriptionStore";
import { loadPrayerLogs } from "./prayerStore";
import { loadProjectSnapshot } from "./projectStore";
import { readScratches } from "./scratchStore";

function checked<T extends { locked?: boolean; warning?: string | null; error?: string | null }>(snapshot: T): T {
  if (snapshot.locked || snapshot.error || snapshot.warning) throw Error("Kayıtların tümü okunamadı.");
  return snapshot;
}

const sources: { [K in keyof AiRecords]: () => AiRecords[K] } = {
  media: () => checked(loadMedia()).entries,
  tasks: () => checked(loadTasks()).entries,
  notes: () => checked(loadNotes()).notes,
  projects: () => checked(loadProjectSnapshot()).entries,
  subscriptions: () => checked(loadSubscriptions()).entries,
  studyprograms: () => checked(loadStudyPrograms()).entries,
  attendance: () => groupStudyAttendanceByDay(checked(loadStudyAttendanceSnapshot()).map),
  prayer: () => checked(loadPrayerLogs()).entries,
  pomodoro: () => checked(loadPomodoroLogs()).entries,
  scratches: readScratches,
};

export function desktopRecordQuery(text: string, previous?:string) {
  try {
    return planChat(text, key => sources[key](), previous);
  } catch {
    const message = "Kayıtların tümünü okuyamadım. İlgili bölümdeki kayıtları kontrol et.";
    return { answer: message, evidence: message, sources:[], references:[] };
  }
}
