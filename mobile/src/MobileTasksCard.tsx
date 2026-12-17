import { ScratchPanel } from "../../shared/ScratchPanel";
import { validScratch } from "../../shared/phone";
import { useState } from "react";
import { hapticSuccess, hapticLight } from "./haptics";
import { ActionMenu } from "../../src/components/ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { ExamDialog, formatExamTaskText } from "../../shared/ExamDialog";
import { StudyProgramsModal } from "../../shared/StudyProgramPanel";
import {
  formatCompletedTime,
  isOccurrenceCompleted,
  isRecurrenceExpired,
  recurrenceLabel,
  scheduleDate,
  zonedAt,
} from "../../shared/recurrence";
import {
  SHARED_TASK_FILTERS,
  buildTaskFeedItems,
  filterAndSortTaskItems,
  filterLessonsForTaskTab,
  mergeLessonBlockLists,
  type SharedTaskFilter,
} from "../../shared/taskFilters";
import { CompletedTasksGroupedList, LessonsGroupedList } from "../../shared/TaskGroupedLists";
import type { CloudRecord, Mutation, PhoneTask } from "../../shared/phone";
import { studyBlocksInRange, type StudyBlock, type StudyProgram } from "../../shared/studyPrograms";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import { cleanTaskTitle, formatShortTaskDate, formatTaskReminderBadge } from "../../shared/taskReminders";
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
  const [completedSearch, setCompletedSearch] = useState("");
  const studyPrograms: StudyProgram[] = records
    .filter(r => r.kind === "studyPrograms" && !r.deleted && r.data)
    .map(r => r.data as StudyProgram);

  const sortedCardTaskItems = filterAndSortTaskItems(
    tasks.map((row) => ({ ...(row.data as PhoneTask), __row: row })),
    mobileTaskFilter,
    today,
  );

  const isLessonsTab = mobileTaskFilter === "lessons";
  const isCompletedTab = mobileTaskFilter === "completed";
  const lessonPool = isLessonsTab
    ? mergeLessonBlockLists(studyBlocksInRange(studyPrograms, today), allWeekStudyBlocks)
    : allWeekStudyBlocks;
  const shownCardLessons = filterLessonsForTaskTab(
    mobileTaskFilter,
    todayStudyBlocks,
    lessonPool,
    attendance,
    today,
  );
  const pendingCardLessons = isLessonsTab ? shownCardLessons : shownCardLessons.filter(b => !attendance[b.id]?.status);
  const markedCardLessons = isLessonsTab ? [] : shownCardLessons.filter(b => Boolean(attendance[b.id]?.status));
  const feedItems = buildTaskFeedItems(sortedCardTaskItems, pendingCardLessons, mobileTaskFilter, today);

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

  const renderMobileTaskRow = (row: CloudRecord) => {
    const task = row.data as PhoneTask;
    const isTaskDone = isOccurrenceCompleted(task);
    const reminderBadge = formatTaskReminderBadge(task);
    const effectiveDate = task.recurrence ? scheduleDate(task) : task.dueDate;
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
          <strong>{cleanTaskTitle(task.text)}</strong>
          <div className="mobile-task-meta">
            <small className="mobile-task-date">
              {isTaskDone && (
                <span style={{ color: "var(--app-accent)", fontWeight: 600 }}>
                  {formatCompletedTime(task.lastCompletedAt) ? `✓ ${formatCompletedTime(task.lastCompletedAt)} · ` : "✓ Tamamlandı · "}
                </span>
              )}
              {effectiveDate ? formatShortTaskDate(effectiveDate, today) : "Tarihsiz"}
              {task.dueTime && ` · ${task.dueTime}`}
              {task.recurrence && ` · ↻ ${recurrenceLabel(task.recurrence, today)}`}
              {!isTaskDone && !task.recurrence && task.dueDate && task.dueDate < today && (
                <span style={{ color: "var(--app-danger)", fontWeight: 600 }}> · Tarihi geçti</span>
              )}
              {isRecurrenceExpired(task) && (
                <span style={{ color: "var(--app-danger)", fontWeight: 600 }}> · Süresi doldu</span>
              )}
              {task.snoozedUntil && " · Ertelendi"}
            </small>
            {task.reminder && (
              <span className="mobile-task-reminder" title={reminderBadge ? `Hatırlatma: ${reminderBadge}` : "Hatırlatma açık"}>
                {reminderBadge && <span>{reminderBadge}</span>}
                <span className="mobile-task-bell" aria-hidden="true">🔔</span>
              </span>
            )}
          </div>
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
  };

  const remainingTasksCount = tasks.filter(row => !isOccurrenceCompleted(row.data as PhoneTask)).length;
  const remainingLessonsCount = todayStudyBlocks.filter(b => !attendance[b.id]?.status).length;
  const totalRemainingCount = remainingTasksCount + remainingLessonsCount;
  const totalCompletedTasksCount = tasks.filter(row => isOccurrenceCompleted(row.data as PhoneTask)).length;
  const todayAttendedLessonsCount = todayStudyBlocks.filter(b => attendance[b.id]?.status === "attended").length;

  return (
    <section className="mobile-tasks-card surface" aria-label="Görevler">
      <div className="mobile-tasks-header">
        <div className="mobile-tasks-title-group">
          <div className="mobile-tasks-icon-box">
            <Icon name="checkCircle" size={18} />
          </div>
          <div className="mobile-tasks-title-stack">
            <h3 className="mobile-tasks-title">Görevler</h3>
            <span className="mobile-tasks-inline-stats">
              {totalCompletedTasksCount}/{tasks.length} tamamlandı
              {todayStudyBlocks.length > 0 && ` · ${todayAttendedLessonsCount}/${todayStudyBlocks.length} ders`}
            </span>
          </div>
        </div>
        <div className="mobile-tasks-actions">
          {onSaveMutation && <ScratchPanel mobile
            entries={records.flatMap(r => r.kind === "scratches" && !r.deleted && validScratch(r.data) ? [r.data] : [])}
            onOpen={() => setShowAddMenu(false)}
            save={(id, data) => onSaveMutation({
              kind: "scratches", mutationId: crypto.randomUUID(), id, data, deleted: !data,
              baseVersion: records.find(r => r.kind === "scratches" && r.id === id)?.version ?? 0,
            })}
          />}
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
            <span>📚 {studyPrograms.filter(p => p.active).length} Aktif Ders Programı</span>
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
        {shownCardLessons.length === 0 && sortedCardTaskItems.length === 0 ? (
          <div className="mobile-tasks-empty">
            <p>{tasks.length === 0 ? "Henüz kayıtlı görev bulunmuyor." : "Bu filtrede görev veya ders bulunmuyor."}</p>
          </div>
        ) : isLessonsTab ? (
          <LessonsGroupedList
            lessons={shownCardLessons}
            attendance={attendance}
            today={today}
            renderLesson={renderMobileLessonRow}
          />
        ) : isCompletedTab ? (
          <CompletedTasksGroupedList
            tasks={sortedCardTaskItems}
            today={today}
            search={completedSearch}
            onSearch={setCompletedSearch}
            renderTask={(item) => renderMobileTaskRow(item.__row)}
          />
        ) : (
          <>
            {feedItems.map(item =>
              item.kind === "lesson" ? renderMobileLessonRow(item.lesson) : renderMobileTaskRow(item.task.__row)
            )}
            {markedCardLessons.map(renderMobileLessonRow)}
          </>
        )}
      </div>

      {showExamModal && onSaveMutation && (
        <ExamDialog
          open={showExamModal}
          initialDate={today}
          onClose={() => setShowExamModal(false)}
          onSave={async (exam) => {
            const id = crypto.randomUUID();
            const text = formatExamTaskText(exam);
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
      {(() => {
        const pendingRow = deleteId ? tasks.find((r) => r.id === deleteId) : null;
        const pendingTask = pendingRow ? (pendingRow.data as PhoneTask) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingRow)}
            title="Görevi sil"
            itemName={pendingTask ? cleanTaskTitle(pendingTask.text) : undefined}
            description="silinecek."
            busy={busy}
            onConfirm={() => {
              if (!pendingRow) return;
              setDeleteId(null);
              onDeleteTask(pendingRow);
            }}
            onCancel={() => setDeleteId(null)}
          />
        );
      })()}
    </section>
  );
}
