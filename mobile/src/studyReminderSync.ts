import { api, json, type MobileState } from "./store";

export const STUDY_REMINDERS_KEY = "ack-deck.study-reminders.v1";
export const STUDY_REMINDERS_PENDING_KEY = "ack-deck.study-reminders.pending.v1";
export type StudyReminderPreference = { id: string; leadMinutes: number | null };

export function validStudyReminders(value: unknown): value is StudyReminderPreference[] {
  return Array.isArray(value) && value.length <= 200 && value.every((item) =>
    item && typeof item === "object" && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 128 &&
    (item.leadMinutes === null || [0, 15, 30, 60].includes(item.leadMinutes)),
  );
}

export function readStudyReminders(): StudyReminderPreference[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STUDY_REMINDERS_KEY) ?? "null");
    return validStudyReminders(value) ? value : [];
  } catch {
    return [];
  }
}

export function readPendingStudyReminders(): StudyReminderPreference[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STUDY_REMINDERS_PENDING_KEY) ?? "null");
    return validStudyReminders(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeStudyRemindersLocally(reminders: StudyReminderPreference[]) {
  try {
    const serialized = JSON.stringify(reminders);
    localStorage.setItem(STUDY_REMINDERS_KEY, serialized);
    localStorage.setItem(STUDY_REMINDERS_PENDING_KEY, serialized);
  } catch {}
}

export function createStudyReminderWriter() {
  let queue: Promise<void> = Promise.resolve();
  return (getState: () => MobileState, reminders: StudyReminderPreference[]) => {
    const serialized = JSON.stringify(reminders);
    queue = queue.catch(() => {}).then(async () => {
      const state = getState();
      if (!state.token) return;
      await api(state, "study-reminders", json({ studyReminders: reminders }));
      try {
        if (localStorage.getItem(STUDY_REMINDERS_PENDING_KEY) === serialized) {
          localStorage.removeItem(STUDY_REMINDERS_PENDING_KEY);
        }
      } catch {}
    });
    return queue;
  };
}
