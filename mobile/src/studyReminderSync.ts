import { api, json, type MobileState } from "./store";

export const STUDY_REMINDERS_KEY = "ack-deck.study-reminders.v1";
export const STUDY_REMINDERS_PENDING_KEY = "ack-deck.study-reminders.pending.v1";
import { validStudyReminders, type StudyReminderPreference } from "../../shared/reminderSync";
export { validStudyReminders, type StudyReminderPreference };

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
