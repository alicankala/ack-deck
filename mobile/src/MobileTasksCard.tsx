import { useState } from "react";
import { hapticSuccess, hapticLight } from "./haptics";
import { ActionMenu } from "../../src/components/ActionMenu";
import { DeleteConfirmBar } from "../../shared/DeleteConfirmBar";
import { ExamDialog } from "../../shared/ExamDialog";
import { StudyProgramsModal } from "../../shared/StudyProgramPanel";
import {
  formatCompletedTime,
  isOccurrenceCompleted,
  recurrenceLabel,
  scheduleDate,
  zonedAt,
} from "../../shared/recurrence";
import {
  SHARED_TASK_FILTERS,
  filterAndSortTaskItems,
  filterLessonsForTaskTab,
  type SharedTaskFilter,
} from "../../shared/taskFilters";
import type { CloudRecord, Mutation, PhoneTask } from "../../shared/phone";
import type { StudyBlock, StudyProgram } from "../../shared/studyPrograms";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import { formatReminderSummary } from "../../shared/taskReminders";
import { Icon } from "./Icon";
import { CollapseChevron } from "./MobileShellParts";

const mobileTaskFilters = SHARED_TASK_FILTERS;

interface MobileTasksCardProps {
  today: string;
  tasks: CloudRecord[];
  todayStudyBlocks: StudyBlock[];
  allWeekStudyBlocks: StudyBlock[];
  attendance: Record<string, AttendanceEntry>;
  records?: CloudRecord[];
  studyReminders?: { id: string; leadMinutes: number | null }[];
  onUpdateStudyReminder?: (id: string, leadMinutes: number | null) => void;
  onSaveMutation?: (mutation: Mutation) => Promise<void>;
  busy: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onNewTask: (defaultToday: boolean) => void;
  onOpenTask: (row: CloudRecord) => void;
  onToggleStudyBlock: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onCompleteTask: (row: CloudRecord, finishSeries?: boolean) => void;
  onSnoozeTask: (row: CloudRecord, minutes: number) => void;
  onDeleteTask: (row: CloudRecord) => void;
}

export function MobileTasksCard({
  today,
  tasks,
  todayStudyBlocks,
  allWeekStudyBlocks,
  attendance,
  records = [],
  studyReminders = [],
  onUpdateStudyReminder,
  onSaveMutation,
  busy,
  isCollapsed,
  onToggleCollapse,
  onNewTask,
  onOpenTask,
  onToggleStudyBlock,
  onCompleteTask,
  onDeleteTask,
}: MobileTasksCardProps) {
  const [mobileTaskFilter, setMobileTaskFilter] = useState<SharedTaskFilter>("all");
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);
  const [showProgramsModal, setShowProgramsModal] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const studyPrograms: StudyProgram[] = records
    .filter(r => r.kind === "studyPrograms" && !r.deleted && r.data)
    .map(r => r.data as StudyProgram);

  const sortedCardTasks = filterAndSortTaskItems(
    tasks.map((row) => ({ ...(row.data as PhoneTask), __row: row })),
    mobileTaskFilter,
    today,
  ).map((item) => item.__row);

  const shownCardLessons = filterLessonsForTaskTab(
    mobileTaskFilter,
    todayStudyBlocks,
    allWeekStudyBlocks,
    attendance,
    today,
  );
  const isLessonsTab = mobileTaskFilter === "lessons";
  const pendingCardLessons = isLessonsTab ? shownCardLessons : shownCardLessons.filter(b => !attendance[b.id]?.status);
  const markedCardLessons = isLessonsTab ? [] : shownCardLessons.filter(b => Boolean(attendance[b.id]?.status));

  const renderMobileLessonRow = (block: StudyBlock) => {
    const att = attendance[block.id];
    const status = att?.status;
    return (
      <article
        className={`mobile-task-item study-task-item ${status === "attended" ? "completed is-study-attended" : status === "skipped" ? "is-study-skipped" : ""}`}
        key={block.id}
      >
        <div className="mobile-task-content">
          <strong>{block.label}{block.topic ? ` · ${block.topic}` : ""}</strong>
          <small>
            📚 Ders · {block.date === today ? "Bugün" : block.date.split("-").reverse().join(".")} · {block.time} – {block.endTime}
            {status === "attended" ? (
              <span className="study-att-inline is-attended">
                {" · ✓ Çalışıldı"}{formatCompletedTime(att?.at) ? ` (${formatCompletedTime(att?.at)})` : ""}
              </span>
            ) : status === "skipped" ? (
              <span className="study-att-inline is-skipped">
                {" · ✗ Çalışılmadı"}{formatCompletedTime(att?.at) ? ` (${formatCompletedTime(att?.at)})` : ""}
              </span>
            ) : null}
          </small>
        </div>
        <div className="mobile-study-att-pair" role="group" aria-label={`${block.label} durumu`}>
          <button
            type="button"
            className={`mobile-study-att-choice is-attended ${status === "attended" ? "is-active" : ""}`}
            aria-pressed={status === "attended"}
            aria-label={`${block.label}: ${status === "attended" ? "Çalışıldı işaretini kaldır" : "Çalışıldı"}`}
            onClick={() => { hapticLight(); onToggleStudyBlock(block.id, "attended"); }}
          >
            <Icon name="check" size={14} />
          </button>
          <button
            type="button"
            className={`mobile-study-att-choice is-skipped ${status === "skipped" ? "is-active" : ""}`}
            aria-pressed={status === "skipped"}
            aria-label={`${block.label}: ${status === "skipped" ? "Çalışılmadı işaretini kaldır" : "Çalışılmadı"}`}
            onClick={() => { hapticLight(); onToggleStudyBlock(block.id, "skipped"); }}
          >
            <span className="study-toggle-x" aria-hidden="true">✕</span>
          </button>
        </div>
      </article>
    );
  };

  const remainingTasksCount = tasks.filter(row => !isOccurrenceCompleted(row.data as PhoneTask)).length;
  const remainingLessonsCount = todayStudyBlocks.filter(b => !attendance[b.id]?.status).length;
  const totalRemainingCount = remainingTasksCount + remainingLessonsCount;
  const totalCompletedTasksCount = tasks.filter(row => isOccurrenceCompleted(row.data as PhoneTask)).length;
  const todayAttendedLessonsCount = todayStudyBlocks.filter(b => attendance[b.id]?.status === "attended").length;

  if (isCollapsed) {
    return (
      <div
        className="mobile-collapsed-card"
        onClick={onToggleCollapse}
        role="button"
        tabIndex={0}
        aria-expanded={false}
        title="Görevler kartını genişletmek için tıkla"
      >
        <div className="mobile-collapsed-left">
          <span className="mobile-collapsed-icon" aria-hidden="true">📋</span>
          <span className="mobile-collapsed-title">Görevler:</span>
          <span className="mobile-collapsed-text">
            {totalRemainingCount} yapılacak kaldı · {totalCompletedTasksCount} tamamlandı
          </span>
        </div>
        <span className="mobile-collapsed-arrow" aria-hidden="true"><CollapseChevron direction="down" /></span>
      </div>
    );
  }

  return (
    <section className="mobile-tasks-card surface" aria-label="Görevler">
      <div className="mobile-tasks-header">
        <div className="mobile-tasks-title-group">
          <div className="mobile-tasks-icon-box">
            <Icon name="checkCircle" size={18} />
          </div>
          <h3 className="mobile-tasks-title">Görevler</h3>
        </div>
        <div className="mobile-tasks-actions">
          <button
            className="primary-action-round"
            type="button"
            onClick={() => { setShowAddMenu(false); onNewTask(false); }}
            title="Görev Ekle"
          >
            +
          </button>
          {onSaveMutation && (
            <button
              type="button"
              className="mobile-tasks-more-add"
              onClick={() => setShowAddMenu(v => !v)}
              aria-label="Sınav veya ders programı ekle"
              aria-expanded={showAddMenu}
              title="Sınav veya ders programı ekle"
            >
              <CollapseChevron direction={showAddMenu ? "up" : "down"} size={14} />
            </button>
          )}
          <button
            type="button"
            className="mobile-card-collapse-btn"
            onClick={onToggleCollapse}
            title="Kartı daralt"
            aria-label="Görevler kartını daralt"
          >
            <CollapseChevron direction="up" />
          </button>
        </div>
      </div>

      {showAddMenu && onSaveMutation && (
        <div className="mobile-tasks-quick-add-row">
          <button
            type="button"
            className="mobile-tasks-quick-add-btn"
            onClick={() => { setShowAddMenu(false); setShowExamModal(true); }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="17" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
              <path d="m9 15 2 2 4-4" />
            </svg>
            <span>Sınav ekle</span>
          </button>
          <button
            type="button"
            className="mobile-tasks-quick-add-btn"
            onClick={() => { setShowAddMenu(false); setShowProgramsModal(true); }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
            <span>Ders programı</span>
          </button>
        </div>
      )}

      {/* Compact segmented filter + remaining badge row */}
      <div className="mobile-tasks-subbar">
        <div className="mobile-task-filters" role="group" aria-label="Görev filtresi">
          {mobileTaskFilters.map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={`mobile-task-filter-btn ${mobileTaskFilter === key ? "is-active" : ""}`}
              aria-pressed={mobileTaskFilter === key}
              onClick={() => setMobileTaskFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="mobile-remaining-pill">{totalRemainingCount} KALDI</span>
      </div>

      {/* Study Blocks & Tasks List */}
      <div className="mobile-tasks-list">
        {isLessonsTab && onSaveMutation && (
          <div className="mobile-tasks-lessons-bar">
            <span>📚 {studyPrograms.filter(p => p.active).length} aktif program</span>
            <button
              type="button"
              className="mobile-tasks-lessons-btn"
              onClick={() => setShowProgramsModal(true)}
              disabled={busy}
            >
              Yönet
            </button>
          </div>
        )}
        {shownCardLessons.length === 0 && sortedCardTasks.length === 0 ? (
          <div className="mobile-tasks-empty">
            <p>{tasks.length === 0 ? "Henüz kayıtlı görev bulunmuyor." : "Bu filtrede görev veya ders bulunmuyor."}</p>
          </div>
        ) : (
          <>
            {pendingCardLessons.map(renderMobileLessonRow)}
            {sortedCardTasks.map(row => {
              const task = row.data as PhoneTask;
              const isTaskDone = isOccurrenceCompleted(task);
              const reminderSummary = formatReminderSummary(task);
              return (
                <article className={`mobile-task-item ${isTaskDone ? "completed" : ""}`} key={row.id}>
                  <button
                    type="button"
                    className="mobile-task-toggle"
                    disabled={busy}
                    onClick={() => { if (!isTaskDone) hapticSuccess(); else hapticLight(); onCompleteTask(row); }}
                    aria-label={isTaskDone ? "Görevi yeniden aç" : "Tamamlandı olarak işaretle"}
                  >
                    {isTaskDone && <Icon name="check" size={12} />}
                  </button>
                  <div className="mobile-task-content">
                    <strong>{task.text}</strong>
                    <small>
                      {isTaskDone && (
                        <span style={{ color: "var(--app-accent, #38bdf8)", fontWeight: 600 }}>
                          {formatCompletedTime(task.lastCompletedAt) ? `✓ ${formatCompletedTime(task.lastCompletedAt)} · ` : "✓ Tamamlandı · "}
                        </span>
                      )}
                      {task.recurrence
                        ? recurrenceLabel(task.recurrence)
                        : task.dueDate
                        ? (task.dueDate === today ? "Bugün" : task.dueDate.split("-").reverse().join("."))
                        : "Tarihsiz"}
                      {task.dueTime && " · " + task.dueTime}
                      {!isTaskDone && !task.recurrence && task.dueDate && task.dueDate < today && (
                        <span style={{ color: "#f87171", fontWeight: 600 }}> · Tarihi geçti</span>
                      )}
                      {task.recurrence && " · " + (scheduleDate(task)?.split("-").reverse().join(".") ?? "")}
                      {task.reminder && " · 🔔"}
                      {reminderSummary && ` · ${reminderSummary}`}
                      {task.snoozedUntil && " · Ertelendi"}
                    </small>
                    {deleteId === row.id && (
                      <DeleteConfirmBar
                        label="Bu görev silinsin mi?"
                        busy={busy}
                        onConfirm={() => {
                          setDeleteId(null);
                          onDeleteTask(row);
                        }}
                        onCancel={() => setDeleteId(null)}
                      />
                    )}
                  </div>
                  <ActionMenu label={task.text + " işlemleri"}>
                    {Boolean(task.recurrence && !task.completed) && (
                      <button disabled={busy} onClick={() => { hapticSuccess(); onCompleteTask(row, true); }}>
                        Tamamen bitir
                      </button>
                    )}
                    {isTaskDone && (
                      <button disabled={busy} onClick={() => { if (!isTaskDone) hapticSuccess(); else hapticLight(); onCompleteTask(row); }}>Yeniden Aç</button>
                    )}
                    <button disabled={busy} onClick={() => onOpenTask(row)}>
                      Düzenle
                    </button>
                    <button
                      disabled={busy}
                      className="danger-action"
                      onClick={() => setDeleteId(row.id)}
                    >
                      Görevi sil
                    </button>
                  </ActionMenu>
                </article>
              );
            })}
            {markedCardLessons.map(renderMobileLessonRow)}
          </>
        )}
      </div>

      {/* Bottom statistics matching desktop */}
      <div className="mobile-tasks-footer-stats">
        <span>
          • {tasks.length} görevden {totalCompletedTasksCount} tanesi tamamlandı
          {todayStudyBlocks.length > 0 && ` · Bugün ${todayAttendedLessonsCount}/${todayStudyBlocks.length} ders işlendi`}
        </span>
      </div>

      {showExamModal && onSaveMutation && (
        <ExamDialog
          open={showExamModal}
          initialDate={today}
          onClose={() => setShowExamModal(false)}
          onSave={async (exam) => {
            const id = crypto.randomUUID();
            const text = `🎓 [${exam.type}] ${exam.course}${exam.room ? ` (${exam.room})` : ""}${exam.notes ? ` - ${exam.notes}` : ""}`;
            const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Istanbul";
            const dueTime = exam.time || "10:00";
            await onSaveMutation({
              mutationId: crypto.randomUUID(),
              kind: "tasks",
              id,
              baseVersion: 0,
              deleted: false,
              data: {
                text,
                completed: false,
                dueDate: exam.date,
                dueTime,
                priority: "important",
                reminder: exam.reminder,
                reminderLeadMinutes: exam.leadMinutes,
                ...(exam.reminderDaily ? { reminderDaily: true } : {}),
                ...(exam.reminderTime ? { reminderTime: exam.reminderTime } : {}),
                timezone,
                dueAt: zonedAt(exam.date, dueTime, timezone),
              },
            });
            setShowExamModal(false);
          }}
        />
      )}

      {showProgramsModal && onSaveMutation && (
        <StudyProgramsModal
          programs={studyPrograms}
          selectedId={null}
          disabled={busy}
          getReminder={id => studyReminders.find(r => r.id === id)?.leadMinutes ?? null}
          onReminderChange={onUpdateStudyReminder}
          onSave={async (program) => {
            const existing = records.find(r => r.kind === "studyPrograms" && r.id === program.id);
            await onSaveMutation({
              mutationId: crypto.randomUUID(),
              kind: "studyPrograms",
              id: program.id,
              baseVersion: existing?.version ?? 0,
              deleted: false,
              data: program,
            });
          }}
          onDelete={async (id) => {
            const existing = records.find(r => r.kind === "studyPrograms" && r.id === id);
            if (!existing) return;
            await onSaveMutation({
              mutationId: crypto.randomUUID(),
              kind: "studyPrograms",
              id,
              baseVersion: existing.version,
              deleted: true,
              data: null,
            });
          }}
          onClose={() => setShowProgramsModal(false)}
        />
      )}
    </section>
  );
}
