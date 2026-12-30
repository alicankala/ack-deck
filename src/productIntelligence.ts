import { loadTasks, taskDueAt, type Task } from "./taskStore";
import { loadNotes, type Note } from "./notesStore";
import { loadSubscriptions } from "./subscriptionStore";
import { loadActivity, type Activity } from "./activityStore";
import { loadStudyPrograms } from "./studyProgramStore";
import { studyBlocks, type StudyProgram } from "../shared/studyPrograms";
import { loadStudyAttendance } from "../shared/studyAttendance";
import { todaySummary, weeklyPlan, weekDates } from "../shared/weeklyPlan";
import type { Subscription } from "../shared/subscriptions";
import { redactSecrets } from "../shared/privacy";
export type IntelligenceData = {
    tasks: Task[];
    notes: Note[];
    subscriptions: Subscription[];
    studyPrograms?: StudyProgram[];
    activity: Activity[];
    warnings: string[];
};
export function intelligenceData(): IntelligenceData { const tasks = loadTasks(), notes = loadNotes(), subscriptions = loadSubscriptions(), study = loadStudyPrograms(), activity = loadActivity(); return { tasks: tasks.entries, notes: notes.notes, subscriptions: subscriptions.entries, studyPrograms: study.entries, activity: activity.entries.filter(row => row.source !== "projects"), warnings: [...(tasks.locked ? ["Görevler okunamadı"] : []), ...(notes.error ? ["Notlar okunamadı"] : []), ...(subscriptions.locked ? ["Abonelikler okunamadı"] : []), ...(study.locked ? ["Ders programları okunamadı"] : []), ...(activity.locked ? ["Aktivite geçmişi okunamadı"] : [])] }; }
export function dailySummary(data = intelligenceData(), now = new Date()) { return todaySummary(data.tasks, data.subscriptions, null, now); }
export function weeklyReview(data = intelligenceData(), now = new Date()) {
    const since = now.getTime() - 7 * 86400000, summary = dailySummary(data, now);
    return { overdue: data.tasks.filter(t => !t.completed && t.dueDate && !t.recurrence && t.dueDate < now.toLocaleDateString("sv-SE")), subscriptions: summary.subscriptions, completed: data.activity.filter(a => a.source === "tasks" && a.kind === "completed" && a.at >= since && a.at <= now.getTime()), activity: data.activity.filter(a => a.at >= since && a.at <= now.getTime()).slice(0, 30) };
}
const normalize = (s: string) => s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ı/g, "i");
const safe = (s: string) => redactSecrets(s).replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s,;]+/g, "[yerel konum]");
function boundedContext(value: unknown): string {
    for (const limit of [20, 8, 3, 1]) {
        const text = JSON.stringify(value, (_key, item) => typeof item === "string" ? safe(item).slice(0, limit === 1 ? 100 : 400) : Array.isArray(item) ? item.slice(0, limit) : item);
        if (text.length <= 12000)
            return text;
    }
    return JSON.stringify({ warning: "Bağlam sınırı aşıldı. Soruyu tek güne daraltın." });
}
export function buildIntelligenceContext(query: string, data = intelligenceData(), now = new Date()): {
    text: string;
    records: {
        source: string;
        id: string;
        label: string;
    }[];
} | null {
    const q = normalize(query);
    if (/koleksiyon|medya|\bfilm|\bdizi|\bkitap|\boyun|izledi|okudu|oynadi/.test(q))
        return null;
    if (!/ner(?:e|ede|de).*kal|bu hafta|hafta.*toparla|gun.*planla|yarin.*(?:dolu|var)|siradaki|proj.*(?:kaldi|ne var|toparla)|bugun.*(?:saat|plan)/.test(q))
        return null;
    const records: {
        source: string;
        id: string;
        label: string;
    }[] = [];
    let context: unknown;
    if (/bu hafta ne yapt|hafta.*toparla/.test(q)) {
        const review = weeklyReview(data, now);
        const programs = data.studyPrograms ?? loadStudyPrograms().entries;
        const attendance = loadStudyAttendance();
        const studyThisWeek = studyBlocks(programs, now).map(b => ({ date: b.date, time: b.time, subject: b.label, status: attendance[b.id]?.status ?? "pending" }));
        context = { ...review, studyThisWeek, completedCount: review.completed.length, historyCoverage: "Yalnız kaydedilmiş son 90 gün / 1000 olay; geçmiş olaylar tahmin edilmez." };
        records.push(...review.completed.slice(0, 8).map(a => ({ source: a.source, id: a.recordId, label: a.label })));
    }
    else if (/ner(?:e|ede|de).*kal/.test(q)) {
        context = { lastActivity: data.activity.slice(0, 12) };
        records.push(...data.activity.slice(0, 8).map(a => ({ source: a.source, id: a.recordId, label: a.label })));
    }
    else {
        const anchor = new Date(now);
        if (/yarin/.test(q))
            anchor.setDate(anchor.getDate() + 1);
        const plan = weeklyPlan(data.tasks.map(t => ({ ...t, dueAt: taskDueAt(t) })), data.subscriptions, anchor);
        const programs = data.studyPrograms ?? loadStudyPrograms().entries;
        const attendance = loadStudyAttendance();
        const blocks = studyBlocks(programs, anchor).map(b => ({ ...b, attendance: attendance[b.id]?.status ?? "pending" }));
        context = { today: dailySummary(data, now), days: weekDates(anchor), plan: plan.slice(0, 40), studyBlocks: blocks.slice(0, 30), studyPrograms: programs.filter(p => p.active).map(p => ({ id: p.id, name: p.name, startDate: p.startDate, endDate: p.endDate })), openUndated: data.tasks.filter(t => !t.completed && !t.dueDate).slice(0, 8).map(t => ({ id: t.id, text: t.text })), durationUnknown: "Görevlerin süre tahmini kayıtlı değil; iki saate sığacağı kesin söylenemez." };
        records.push(...plan.slice(0, 8).map(p => ({ source: p.source, id: p.id, label: p.label })), ...programs.filter(p => p.active).slice(0, 4).map(p => ({ source: "calendar", id: p.id, label: p.name })));
    }
    return { text: boundedContext({ localTime: now.toLocaleString("sv-SE"), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, warnings: data.warnings, data: context }), records: [...new Map(records.map(r => [r.source + ":" + r.id, { ...r, label: safe(r.label).slice(0, 200) }])).values()].slice(0, 20) };
}
export function localIntelligenceAnswer(query: string, data = intelligenceData(), now = new Date()) {
    const q = normalize(query);
    if (!/ner(?:e|ede|de).*kal|bu hafta ne yapt|proj.*(?:ne kaldi|ne var)/.test(q))
        return null;
    const context = buildIntelligenceContext(query, data, now);
    if (!context)
        return null;
    let text: string;
    if (/bu hafta ne yapt/.test(q)) {
        const review = weeklyReview(data, now), counts = (source: Activity["source"], kind?: Activity["kind"]) => data.activity.filter(a => a.at >= now.getTime() - 7 * 86400000 && a.at <= now.getTime() && a.source === source && (!kind || a.kind === kind)).length;
        text = `Son 7 günde kaydedilen işler\n• ${review.completed.length} görev tamamlanması\n• ${counts("notes", "updated")} not güncellemesi\n• ${counts("workspaces", "used")} çalışma alanı kullanımı\n${review.activity.filter(a => a.source === "settings" && a.kind === "update").map(a => "• " + a.label).join("\n")}\nGeçmiş yalnız kaydedilmiş olayları kapsar; eski işler tahmin edilmez.`;
    }
    else {
        text = `Son kaldığın yer\n${data.activity.slice(0, 5).map(a => `• ${a.label} · ${new Date(a.at).toLocaleString("tr-TR")}`).join("\n") || "Henüz kaydedilmiş aktivite yok."}`;
    }
    return { ...context, answer: redactSecrets(text), warnings: data.warnings };
}
