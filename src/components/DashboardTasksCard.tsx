import { DesktopScratch } from "./DesktopScratch";
import { useEffect, useRef, useState } from "react";
import { ActionMenu } from "./ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { ExamDialog } from "../../shared/ExamDialog";
import { StudyProgramsModal } from "../../shared/StudyProgramPanel";
import { cleanTaskTitle, formatShortTaskDate, formatTaskReminderBadge } from "../../shared/taskReminders";
import { Icon } from "./Icon";
import { TaskEditorDialog } from "./TaskEditorDialog";
import {
  formatCompletedTime,
  isOccurrenceCompleted,
  isRecurrenceExpired,
  recurrenceLabel,
  scheduleDate,
} from "../../shared/recurrence";
import { studyBlocksInRange, type StudyBlock } from "../../shared/studyPrograms";
import { mergeLessonBlockLists } from "../../shared/taskFilters";
import { CompletedTasksGroupedList, LessonsGroupedList } from "../../shared/TaskGroupedLists";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import { loadStudyPrograms, saveStudyPrograms } from "../studyProgramStore";
import { loadStudyReminders, saveStudyReminder } from "../studyReminderStore";
import {
  TASK_FILTERS,
  buildTaskFeed,
  deleteTaskRecord,
  filterAndSortTasks,
  filterLessonsForTaskTab,
  finishTaskSeriesRecord,
  toggleTaskRecordCompletion,
} from "../taskActions";
import { loadTasks, saveTasks, type Task, type TaskFilter, type TaskLoad } from "../taskStore";

interface DashboardTasksCardProps {
  todayDateStr: string;
  tasksLoad: TaskLoad;
  todayStudyBlocks: StudyBlock[];
  allBlocks: StudyBlock[];
  attendance: Record<string, AttendanceEntry>;
  onToggleStudyBlock: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onError: (message: string) => void;
  initialId?: string;
  focusNew?: boolean;
  initialDate?: string;
}

function createDraftTask(text = "", dueDate: string | null = null): Task {
  return {
    id: crypto.randomUUID(),
    text,
    completed: false,
    dueDate,
    dueTime: null,
    priority: "normal",
    reminder: false,
  };
}

/** Full-featured Görevler card for the desktop Ana Sayfa dashboard. */
export function DashboardTasksCard({
  todayDateStr,
  tasksLoad,
  todayStudyBlocks,
  allBlocks,
  attendance,
  onToggleStudyBlock,
  onError,
  initialId,
  focusNew = false,
  initialDate,
}: DashboardTasksCardProps) {
  const [taskFilter, setTaskFilter] = useState<TaskFilter>(() =>
    initialId && tasksLoad.entries.some(t => t.id === initialId && isOccurrenceCompleted(t))
      ? "completed"
      : "all"
  );
  const [editor, setEditor] = useState<Task | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);
  const [showProgramsModal, setShowProgramsModal] = useState(false);
  const [studyData, setStudyData] = useState(loadStudyPrograms);
  const [completedSearch, setCompletedSearch] = useState("");
  const createMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refreshPrograms = () => setStudyData(loadStudyPrograms());
    window.addEventListener("ack-data-changed", refreshPrograms);
    return () => window.removeEventListener("ack-data-changed", refreshPrograms);
  }, []);

  useEffect(() => {
    if (!createMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [createMenuOpen]);

  useEffect(() => {
    if (initialDate) setEditor(createDraftTask("", initialDate));
    else if (focusNew) setEditor(createDraftTask(""));
    if (initialId) {
      if (tasksLoad.entries.some(t => t.id === initialId && isOccurrenceCompleted(t))) {
        setTaskFilter("completed");
      }
      requestAnimationFrame(() => {
        document.getElementById("task-" + initialId)?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    }
  }, [focusNew, initialDate, initialId]);

  const tasks = tasksLoad.entries;
  const sortedTasks = filterAndSortTasks(tasks, taskFilter, todayDateStr);
  const isLessonsTab = taskFilter === "lessons";
  const isCompletedTab = taskFilter === "completed";
  const lessonPool = isLessonsTab
    ? mergeLessonBlockLists(studyBlocksInRange(studyData.entries, todayDateStr), allBlocks)
    : allBlocks;
  const shownLessons = filterLessonsForTaskTab(taskFilter, todayStudyBlocks, lessonPool, attendance, todayDateStr);
  const pendingLessons = isLessonsTab ? shownLessons : shownLessons.filter(b => !attendance[b.id]?.status);
  const markedLessons = isLessonsTab ? [] : shownLessons.filter(b => Boolean(attendance[b.id]?.status));
  const feedItems = buildTaskFeed(sortedTasks, pendingLessons, taskFilter, todayDateStr);

  const renderLessonRow = (block: StudyBlock) => {
    const att = attendance[block.id];
    const status = att?.status;
    return (
      <article
        className={`dashboard-tasks-item study-task-row ${
          status === "attended"
            ? "completed is-study-attended"
            : status === "skipped"
            ? "is-study-skipped"
            : ""
        }`}
        key={block.id}
      >
        <div className="dashboard-tasks-content">
          <strong>
            {block.label}
            {block.topic ? ` · ${block.topic}` : ""}
          </strong>
          <small>
            📚 Ders · {block.date === todayDateStr ? "Bugün" : block.date.split("-").reverse().join(".")} ·{" "}
            {block.time} – {block.endTime}
            {status === "attended" ? (
              <span className="study-att-inline is-attended">
                {" · ✓ Çalışıldı"}
                {formatCompletedTime(att?.at) ? ` (${formatCompletedTime(att?.at)})` : ""}
              </span>
            ) : status === "skipped" ? (
              <span className="study-att-inline is-skipped">
                {" · ✗ Çalışılmadı"}
                {formatCompletedTime(att?.at) ? ` (${formatCompletedTime(att?.at)})` : ""}
              </span>
            ) : null}
          </small>
        </div>
        <div className="study-att-pair" role="group" aria-label={`${block.label} durumu`}>
          <button
            type="button"
            className={`study-att-choice is-attended ${status === "attended" ? "is-active" : ""}`}
            aria-pressed={status === "attended"}
            aria-label={`${block.label}: ${status === "attended" ? "Çalışıldı işaretini kaldır" : "Çalışıldı"}`}
            title={status === "attended" ? "Çalışıldı işaretini kaldır" : "Çalışıldı"}
            onClick={() => onToggleStudyBlock(block.id, "attended")}
          >
            <Icon name="check" size={13} />
          </button>
          <button
            type="button"
            className={`study-att-choice is-skipped ${status === "skipped" ? "is-active" : ""}`}
            aria-pressed={status === "skipped"}
            aria-label={`${block.label}: ${status === "skipped" ? "Çalışılmadı işaretini kaldır" : "Çalışılmadı"}`}
            title={status === "skipped" ? "Çalışılmadı işaretini kaldır" : "Çalışılmadı"}
            onClick={() => onToggleStudyBlock(block.id, "skipped")}
          >
            <span className="study-toggle-x" aria-hidden="true">✕</span>
          </button>
        </div>
      </article>
    );
  };

  const renderTaskRow = (task: Task) => {
    const isTaskDone = isOccurrenceCompleted(task);
    const isOverdue = !isTaskDone && !task.recurrence && !!task.dueDate && task.dueDate < todayDateStr;
    const isExpired = isRecurrenceExpired(task);
    const reminderBadge = formatTaskReminderBadge(task);
    const effectiveDate = task.recurrence ? scheduleDate(task) : task.dueDate;
    return (
      <article
        id={"task-" + task.id}
        className={`dashboard-tasks-item ${isTaskDone ? "completed" : ""} ${isOverdue || isExpired ? "overdue" : ""} ${initialId === task.id ? "record-highlight" : ""}`}
        key={task.id}
      >
        <button
          type="button"
          className="task-toggle"
          disabled={tasksLoad.locked}
          onClick={() => handleToggleTask(task.id)}
          aria-label={`${task.text}: ${isTaskDone ? "tamamlanmadı olarak işaretle" : "tamamlandı olarak işaretle"}`}
          aria-pressed={isTaskDone}
        >
          {isTaskDone && <Icon name="check" size={12} />}
        </button>

        <div className="dashboard-tasks-main">
          <div className="dashboard-tasks-content">
            <strong>{cleanTaskTitle(task.text)}</strong>
            <small>
              {isTaskDone && (
                <span className="dashboard-task-done-inline">
                  {formatCompletedTime(task.lastCompletedAt)
                    ? `✓ ${formatCompletedTime(task.lastCompletedAt)} · `
                    : "✓ Tamamlandı · "}
                </span>
              )}
              {effectiveDate ? formatShortTaskDate(effectiveDate, todayDateStr) : "Tarihsiz"}
              {task.dueTime && ` · ${task.dueTime}`}
              {task.recurrence && ` · ↻ ${recurrenceLabel(task.recurrence, todayDateStr)}`}
              {isOverdue && <span className="dashboard-task-overdue-inline"> · Tarihi geçti</span>}
              {isExpired && <span className="dashboard-task-overdue-inline"> · Süresi doldu</span>}
              {task.snoozedUntil && " · Ertelendi"}
            </small>
          </div>
        </div>

        {task.reminder && (
          <span className="task-reminder-slot" title={reminderBadge ? `Hatırlatma: ${reminderBadge}` : "Hatırlatma açık"}>
            {reminderBadge && <span className="task-reminder-label">{reminderBadge}</span>}
            <span className="task-reminder-bell" aria-hidden="true">🔔</span>
          </span>
        )}

        <ActionMenu label={task.text + " işlemleri"}>
          {Boolean(task.recurrence && !task.completed) && (
            <button
              type="button"
              disabled={tasksLoad.locked}
              onClick={() => handleFinishSeries(task.id)}
            >
              Tamamen bitir
            </button>
          )}
          {isTaskDone && (
            <button
              type="button"
              disabled={tasksLoad.locked}
              onClick={() => handleToggleTask(task.id)}
            >
              Yeniden Aç
            </button>
          )}
          <button
            type="button"
            disabled={tasksLoad.locked}
            onClick={() => {
              setEditor({ ...task });
              setDeleteId(null);
            }}
          >
            Düzenle
          </button>
          <button
            type="button"
            disabled={tasksLoad.locked}
            className="danger-action"
            onClick={() => setDeleteId(task.id)}
          >
            Görevi sil
          </button>
        </ActionMenu>
      </article>
    );
  };

  const remainingTasksCount = tasks.filter(t => !isOccurrenceCompleted(t)).length;
  const remainingLessonsCount = todayStudyBlocks.filter(b => !attendance[b.id]?.status).length;
  const totalRemainingCount = remainingTasksCount + remainingLessonsCount;
  const totalCompletedTasksCount = tasks.length - remainingTasksCount;
  const todayAttendedLessonsCount = todayStudyBlocks.filter(b => attendance[b.id]?.status === "attended").length;
  const activeProgramsCount = studyData.entries.filter(p => p.active).length;

  function handleToggleTask(taskId: string) {
    if (tasksLoad.locked) return;
    const res = toggleTaskRecordCompletion(taskId);
    if (res.ok) onError("");
    else onError(res.error);
  }

  function handleFinishSeries(taskId: string) {
    if (tasksLoad.locked) return;
    const res = finishTaskSeriesRecord(taskId);
    if (res.ok) onError("");
    else onError(res.error);
  }

  function handleDelete(task: Task) {
    if (tasksLoad.locked) return;
    const res = deleteTaskRecord(task);
    if (res.ok) {
      onError("");
      setDeleteId(null);
    } else {
      onError(res.error);
    }
  }

  return (
    <section className="dashboard-tasks-card surface" aria-labelledby="dashboard-tasks-heading">
      <div className="dashboard-tasks-header">
        <div className="dashboard-tasks-title-group">
          <div className="dashboard-tasks-icon-box" aria-hidden="true">
            <Icon name="checkCircle" size={18} />
          </div>
          <h2 id="dashboard-tasks-heading">Görevler</h2>
          <span
            className="dashboard-tasks-inline-stats"
            title={`${tasks.length} görevden ${totalCompletedTasksCount} tanesi tamamlandı${todayStudyBlocks.length > 0 ? ` · Bugün ${todayAttendedLessonsCount}/${todayStudyBlocks.length} ders işlendi` : ""}`}
          >
            {totalCompletedTasksCount}/{tasks.length} tamamlandı
            {todayStudyBlocks.length > 0 && ` · Bugün ${todayAttendedLessonsCount}/${todayStudyBlocks.length} ders`}
          </span>
        </div>
        <div className="dashboard-tasks-header-right">
          <div className="dashboard-task-filters" role="group" aria-label="Görev filtresi">
            {TASK_FILTERS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`dashboard-task-filter-btn ${taskFilter === key ? "is-active" : ""}`}
                aria-pressed={taskFilter === key}
                onClick={() => setTaskFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="dashboard-tasks-remaining-pill">{totalRemainingCount} KALDI</span>
          <DesktopScratch />
          <div className="task-create-split" ref={createMenuRef}>
            <button
              className="button button-primary task-create-button task-create-main"
              type="button"
              title="Tarih ve hatırlatma ile yeni görev oluştur"
              onClick={() => {
                setCreateMenuOpen(false);
                setEditor(createDraftTask(""));
                setDeleteId(null);
              }}
              disabled={tasksLoad.locked}
            >
              <Icon name="plus" size={15} />
              <span>Yeni görev</span>
            </button>
            <button
              className={`button button-primary task-create-caret ${createMenuOpen ? "is-open" : ""}`}
              type="button"
              aria-label="Diğer oluşturma seçenekleri"
              aria-expanded={createMenuOpen}
              title="Sınav ekle veya ders programını aç"
              onClick={() => setCreateMenuOpen(v => !v)}
              disabled={tasksLoad.locked}
            >
              <svg className="task-create-caret-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {createMenuOpen && (
              <div className="task-create-menu surface" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setEditor(createDraftTask(""));
                    setDeleteId(null);
                  }}
                >
                  <span className="task-create-menu-icon" aria-hidden="true">
                    <Icon name="plus" size={15} />
                  </span>
                  <span>Görev ekle</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setShowExamModal(true);
                  }}
                >
                  <span className="task-create-menu-icon" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="17" rx="2" />
                      <path d="M16 2v4M8 2v4M3 10h18" />
                      <path d="m9 15 2 2 4-4" />
                    </svg>
                  </span>
                  <span>Sınav ekle</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setShowProgramsModal(true);
                  }}
                >
                  <span className="task-create-menu-icon" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                    </svg>
                  </span>
                  <span>Ders programı</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {tasksLoad.warning && (
        <p className="dashboard-empty" role="status">
          {tasksLoad.warning}
        </p>
      )}

      {editor && (
        <TaskEditorDialog
          key={editor.id}
          task={editor}
          isExisting={tasks.some(t => t.id === editor.id)}
          locked={tasksLoad.locked}
          onClose={() => setEditor(null)}
          onSaved={() => onError("")}
        />
      )}

      <div className="dashboard-tasks-list">
        {isLessonsTab && (
          <div className="tasks-lessons-bar">
            <span>
              📚 {activeProgramsCount} Aktif Ders Programı
              {studyData.entries.length > activeProgramsCount
                ? ` (${studyData.entries.length} toplam)`
                : ""}
            </span>
            <button
              type="button"
              className="tasks-lessons-manage-btn"
              onClick={() => setShowProgramsModal(true)}
              disabled={studyData.locked}
            >
              Programları Yönet
            </button>
          </div>
        )}

        {shownLessons.length === 0 && sortedTasks.length === 0 ? (
          <div className="dashboard-tasks-empty">
            <p>
              {tasks.length === 0
                ? "Henüz kayıtlı görev bulunmuyor. Sağ üstten yeni görev ekleyebilirsin."
                : "Bu filtrede görev veya ders bulunmuyor."}
            </p>
          </div>
        ) : isLessonsTab ? (
          <LessonsGroupedList
            lessons={shownLessons}
            attendance={attendance}
            today={todayDateStr}
            renderLesson={renderLessonRow}
          />
        ) : isCompletedTab ? (
          <CompletedTasksGroupedList
            tasks={sortedTasks}
            today={todayDateStr}
            search={completedSearch}
            onSearch={setCompletedSearch}
            forceOpenId={initialId}
            renderTask={renderTaskRow}
          />
        ) : (
          <>
            {feedItems.map(item =>
              item.kind === "lesson" ? renderLessonRow(item.lesson) : renderTaskRow(item.task)
            )}
            {markedLessons.map(renderLessonRow)}
          </>
        )}
      </div>

      {showExamModal && (
        <ExamDialog
          open={showExamModal}
          initialDate={todayDateStr}
          onClose={() => setShowExamModal(false)}
          onSave={async (exam) => {
            const currentLoaded = loadTasks();
            const text = `[${exam.type}] ${exam.course}${exam.room ? ` (${exam.room})` : ""}${exam.notes ? ` - ${exam.notes}` : ""}`;
            const newTaskItem: Task = {
              id: crypto.randomUUID(),
              text,
              completed: false,
              dueDate: exam.date,
              dueTime: exam.time,
              priority: "important",
              reminder: exam.reminder,
              reminderLeadMinutes: exam.leadMinutes,
              ...(exam.reminderDaily ? { reminderDaily: true } : {}),
              ...(exam.reminderTime ? { reminderTime: exam.reminderTime } : {}),
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              dueAt: null,
            };
            if (!saveTasks([newTaskItem, ...currentLoaded.entries], currentLoaded)) {
              throw Error("Sınav kaydedilemedi.");
            }
            onError("");
            setShowExamModal(false);
          }}
        />
      )}

      {showProgramsModal && (
        <StudyProgramsModal
          programs={studyData.entries}
          selectedId={null}
          disabled={studyData.locked}
          getReminder={id => loadStudyReminders().entries.find(r => r.id === id)?.leadMinutes ?? null}
          onReminderChange={(id, lead) => saveStudyReminder(id, lead)}
          onSave={async program => {
            const currentPrograms = loadStudyPrograms();
            const next = [...currentPrograms.entries.filter(p => p.id !== program.id), program];
            if (!saveStudyPrograms(next, currentPrograms)) {
              throw Error("Program kaydedilemedi; mevcut kayıtlar korunuyor.");
            }
            setStudyData(loadStudyPrograms());
          }}
          onDelete={async id => {
            const currentPrograms = loadStudyPrograms();
            if (!saveStudyPrograms(currentPrograms.entries.filter(p => p.id !== id), currentPrograms)) {
              throw Error("Program silinemedi.");
            }
            setStudyData(loadStudyPrograms());
          }}
          onClose={() => setShowProgramsModal(false)}
        />
      )}

      {(() => {
        const pendingTask = deleteId ? tasks.find((t) => t.id === deleteId) : null;
        return (
          <ConfirmDialog
            open={Boolean(pendingTask)}
            title="Görevi sil"
            itemName={pendingTask ? cleanTaskTitle(pendingTask.text) : undefined}
            description="silinecek. İstediğinde Son Silinenler'den geri alabilirsin."
            onConfirm={() => {
              if (pendingTask) handleDelete(pendingTask);
            }}
            onCancel={() => setDeleteId(null)}
          />
        );
      })()}
    </section>
  );
}
