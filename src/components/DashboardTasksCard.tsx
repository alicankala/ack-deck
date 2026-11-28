import { useState } from "react";
import { ActionMenu } from "./ActionMenu";
import { Icon } from "./Icon";
import { TaskEditorDialog } from "./TaskEditorDialog";
import {
  formatCompletedTime,
  isOccurrenceCompleted,
  recurrenceLabel,
  scheduleDate,
} from "../../shared/recurrence";
import type { StudyBlock } from "../../shared/studyPrograms";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import {
  TASK_FILTERS,
  deleteTaskRecord,
  filterAndSortTasks,
  filterLessonsForTaskTab,
  finishTaskSeriesRecord,
  toggleTaskRecordCompletion,
} from "../taskActions";
import type { Task, TaskFilter, TaskLoad } from "../taskStore";

interface DashboardTasksCardProps {
  todayDateStr: string;
  tasksLoad: TaskLoad;
  todayStudyBlocks: StudyBlock[];
  allBlocks: StudyBlock[];
  attendance: Record<string, AttendanceEntry>;
  onToggleStudyBlock: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onError: (message: string) => void;
}

/** Mobile-style interactive Görevler card for the desktop home dashboard. */
export function DashboardTasksCard({
  todayDateStr,
  tasksLoad,
  todayStudyBlocks,
  allBlocks,
  attendance,
  onToggleStudyBlock,
  onError,
}: DashboardTasksCardProps) {
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [editor, setEditor] = useState<Task | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const tasks = tasksLoad.entries;
  const sortedTasks = filterAndSortTasks(tasks, taskFilter, todayDateStr);
  const shownLessons = filterLessonsForTaskTab(taskFilter, todayStudyBlocks, allBlocks, attendance, todayDateStr);
  const isLessonsTab = taskFilter === "lessons";
  const pendingLessons = isLessonsTab ? shownLessons : shownLessons.filter(b => !attendance[b.id]?.status);
  const markedLessons = isLessonsTab ? [] : shownLessons.filter(b => Boolean(attendance[b.id]?.status));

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

  const remainingTasksCount = tasks.filter(t => !isOccurrenceCompleted(t)).length;
  const remainingLessonsCount = todayStudyBlocks.filter(b => !attendance[b.id]?.status).length;
  const totalRemainingCount = remainingTasksCount + remainingLessonsCount;
  const totalCompletedTasksCount = tasks.length - remainingTasksCount;
  const todayAttendedLessonsCount = todayStudyBlocks.filter(b => attendance[b.id]?.status === "attended").length;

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
        {shownLessons.length === 0 && sortedTasks.length === 0 ? (
          <div className="dashboard-tasks-empty">
            <p>
              {tasks.length === 0
                ? "Henüz kayıtlı görev bulunmuyor."
                : "Bu filtrede görev veya ders bulunmuyor."}
            </p>
          </div>
        ) : (
          <>
            {pendingLessons.map(renderLessonRow)}

            {sortedTasks.map(task => {
              const isTaskDone = isOccurrenceCompleted(task);
              const isOverdue = !isTaskDone && !task.recurrence && !!task.dueDate && task.dueDate < todayDateStr;
              const hasEarlyReminder = Boolean(task.reminder && task.reminderLeadMinutes && task.reminderLeadMinutes > 0);
              return (
                <article
                  className={`dashboard-tasks-item ${isTaskDone ? "completed" : ""} ${isOverdue ? "overdue" : ""}`}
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
                      <strong>{task.text}</strong>
                      <small>
                        {isTaskDone && (
                          <span className="dashboard-task-done-inline">
                            {formatCompletedTime(task.lastCompletedAt)
                              ? `✓ ${formatCompletedTime(task.lastCompletedAt)} · `
                              : "✓ Tamamlandı · "}
                          </span>
                        )}
                        {task.recurrence
                          ? recurrenceLabel(task.recurrence)
                          : task.dueDate
                          ? task.dueDate === todayDateStr
                            ? "Bugün"
                            : task.dueDate.split("-").reverse().join(".")
                          : "Tarihsiz"}
                        {task.dueTime && " · " + task.dueTime}
                        {isOverdue && <span className="dashboard-task-overdue-inline"> · Tarihi geçti</span>}
                        {task.recurrence && " · " + (scheduleDate(task)?.split("-").reverse().join(".") ?? "")}
                        {task.reminder && " · 🔔"}
                        {hasEarlyReminder && ` · ${task.reminderLeadMinutes} dk önce`}
                        {task.snoozedUntil && " · Ertelendi"}
                      </small>
                    </div>

                    {deleteId === task.id && (
                      <div className="task-delete-confirm">
                        <span>Bu görev silinsin mi?</span>
                        <button type="button" onClick={() => handleDelete(task)}>
                          Evet, sil
                        </button>
                        <button type="button" onClick={() => setDeleteId(null)}>
                          Vazgeç
                        </button>
                      </div>
                    )}
                  </div>

                  {isTaskDone && (
                    <button
                      type="button"
                      className="dashboard-task-reopen-btn"
                      disabled={tasksLoad.locked}
                      onClick={() => handleToggleTask(task.id)}
                    >
                      Yeniden Aç
                    </button>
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
            })}
            {markedLessons.map(renderLessonRow)}
          </>
        )}
      </div>

      <div className="dashboard-tasks-footer-stats">
        <span>
          • {tasks.length} görevden {totalCompletedTasksCount} tanesi tamamlandı
          {todayStudyBlocks.length > 0 && ` · Bugün ${todayAttendedLessonsCount}/${todayStudyBlocks.length} ders işlendi`}
        </span>
      </div>
    </section>
  );
}
