export type StudyReminderPreference = { id: string; leadMinutes: number | null };

export function validStudyReminder(value: unknown): value is StudyReminderPreference {
  if (!value || typeof value !== "object") return false;
  const item = value as StudyReminderPreference;
  return Object.keys(item).length === 2 && typeof item.id === "string" &&
    /^[a-zA-Z0-9_.-]{1,128}$/.test(item.id) &&
    (item.leadMinutes === null || [0, 15, 30, 60].includes(item.leadMinutes));
}

export function validStudyReminders(value: unknown): value is StudyReminderPreference[] {
  return Array.isArray(value) && value.length <= 200 && value.every(validStudyReminder)
    && new Set(value.map(row => row.id)).size === value.length;
}

// Apply desktop changes only where the phone has not edited the same program.
export function mergeStudyReminders(local: StudyReminderPreference[], remote: StudyReminderPreference[], base: unknown) {
  const previous = new Map((validStudyReminders(base) ? base : []).map(row => [row.id, row.leadMinutes]));
  const merged = new Map(remote.map(row => [row.id, row]));
  for (const row of local) {
    const saved = merged.get(row.id);
    if (saved?.leadMinutes === previous.get(row.id)) merged.set(row.id, row);
  }
  for (const [id, lead] of previous) {
    if (!local.some(row => row.id === id) && merged.get(id)?.leadMinutes === lead) merged.delete(id);
  }
  return [...merged.values()];
}

export const matchFields = ["mobileMatches", "matchTeamGalatasaray", "matchTeamTurkey", "matchTeamF1", "matchLeadMinutes"] as const;
export function mergeNotificationSettings(local: Record<string, unknown>, remote: Record<string, unknown>, base: unknown) {
  const previous = base && typeof base === "object" ? base as Record<string, unknown> : {};
  const result = { ...local };
  for (const key of matchFields) {
    if (key in remote && remote[key] !== previous[key]) result[key] = remote[key];
  }
  return result;
}
