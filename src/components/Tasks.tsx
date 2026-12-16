import { ActionMenu } from "./ActionMenu";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { TaskEditorDialog } from "./TaskEditorDialog";
import { ExamDialog } from "../../shared/ExamDialog";
import { cleanTaskTitle, formatShortTaskDate, formatTaskReminderBadge } from "../../shared/taskReminders";
import { StudyProgramsModal } from "../../shared/StudyProgramPanel";
import { recurrenceLabel, scheduleDate, isOccurrenceCompleted, isRecurrenceExpired, formatCompletedTime } from "../../shared/recurrence";
import { studyBlocks, studyBlocksInRange } from "../../shared/studyPrograms";
import { mergeLessonBlockLists } from "../../shared/taskFilters";
import { CompletedTasksGroupedList, LessonsGroupedList } from "../../shared/TaskGroupedLists";
import { loadStudyAttendance, setStudyBlockStatus, cycleAttendanceStatus } from "../../shared/studyAttendance";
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
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { loadTasks, localDateKey, saveTasks, type Task, type TaskFilter } from "../taskStore";

export function Tasks({
  fullPage = false,
  initialId,
  focusNew = false,
  initialDate,
}: {
  fullPage?: boolean;
  initialId?: boolean | string;
  focusNew?: boolean;
  initialDate?: string;
}) {
  const [loaded, setLoaded] = useState(loadTasks);
  const [tasks, setTasks] = useState<Task[]>(loaded.entries);
  const [error, setError] = useState(loaded.warning ?? "");
  const [studyData, setStudyData] = useState(loadStudyPrograms);
  const [completedSearch, setCompletedSearch] = useState("");
  const [attendance, setAttendance] = useState(() => loadStudyAttendance());
  const [editor, setEditor] = useState<Task | null>(null);
  const [filter, setFilter] = useState<TaskFilter>(() =>
    initialId && loadTasks().entries.some(task => task.id === initialId && task.completed) ? "completed" : "all"
  );
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);
  const [showProgramsModal, setShowProgramsModal] = useState(false);
  const createMenuRef = useRef<HTMLDivElement>(null);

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
    const refresh = () => {
      const value = loadTasks();
      setLoaded(value);
      setTasks(value.entries);
      setStudyData(loadStudyPrograms());
      setAttendance(loadStudyAttendance());
      if (value.warning) setError(value.warning);
    };
    const refreshAtt = () => setAttendance(loadStudyAttendance());
    window.addEventListener("ack-data-changed", refresh);
    window.addEventListener("ack-study-attendance-changed", refreshAtt);
    return () => {
      window.removeEventListener("ack-data-changed", refresh);
      window.removeEventListener("ack-study-attendance-changed", refreshAtt);
    };
  }, []);

  function toggleStudyBlock(blockId: string, desiredStatus?: "attended" | "skipped") {
    const current = attendance[blockId]?.status;
    const nextStatus = desiredStatus
      ? (current === desiredStatus ? null : desiredStatus)
      : cycleAttendanceStatus(current);
    setAttendance(setStudyBlockStatus(blockId, nextStatus));
  }

  useEffect(() => {
    if (initialDate) setEditor({ ...newTask(""), dueDate: initialDate });
    else if (focusNew) setEditor(newTask(""));
    if (initialId) document.getElementById("task-" + initialId)?.scrollIntoView({ block: "center" });
  }, [focusNew, initialId]);

  function newTask(text: string): Task {
    return { id: crypto.randomUUID(), text, completed: false, dueDate: null, dueTime: null, priority: "normal", reminder: false };
  }

  const todayStr = localDateKey();
  const todayLessons = studyBlocks(studyData.entries, new Date(), [todayStr]);
  const weekLessons = studyBlocks(studyData.entries, new Date());
  const isLessonsTab = filter === "lessons";
  const isCompletedTab = filter === "completed";
  const lessonPool = isLessonsTab
    ? mergeLessonBlockLists(studyBlocksInRange(studyData.entries, todayStr), weekLessons)
    : weekLessons;
  const shownLessons = filterLessonsForTaskTab(filter, todayLessons, lessonPool, attendance, todayStr);
  const pendingLessons = isLessonsTab ? shownLessons : shownLessons.filter(b => !attendance[b.id]?.status);
  const markedLessons = isLessonsTab ? [] : shownLessons.filter(b => Boolean(attendance[b.id]?.status));
  const remainingTasks = tasks.filter(task => !isOccurrenceCompleted(task)).length;
  const remainingLessons = todayLessons.filter(b => !attendance[b.id]?.status).length;
  const remaining = remainingTasks + remainingLessons;
  const shown = filterAndSortTasks(tasks, filter, todayStr);
  const feedItems = buildTaskFeed(shown, pendingLessons, filter, todayStr);

  const renderLessonRow = (block: typeof shownLessons[number]) => {
    const att = attendance[block.id];
    const status = att?.status;
    return (
      <div
        className={`task-item study-task-row ${status === "attended" ? "completed is-study-attended" : status === "skipped" ? "is-study-skipped" : ""}`}
        key={block.id}
      >
        <div className="task-text">
          <div className="task-open">
            <span>{block.label}{block.topic ? ` · ${block.topic}` : ""}</span>
            <small className="task-meta">
              📚 Ders · {block.date === todayStr ? "Bugün" : block.date.split("-").reverse().join(".")} · {block.time} – {block.endTime}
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
        </div>
        <div className="study-att-pair" role="group" aria-label={`${block.label} durumu`}>
          <button
            type="button"
            className={`study-att-choice is-attended ${status === "attended" ? "is-active" : ""}`}
            aria-pressed={status === "attended"}
            aria-label={`${block.label}: ${status === "attended" ? "Çalışıldı işaretini kaldır" : "Çalışıldı"}`}
            title={status === "attended" ? "Çalışıldı işaretini kaldır" : "Çalışıldı"}
            onClick={() => toggleStudyBlock(block.id, "attended")}
          >
            <Icon name="check" size={14} />
          </button>
          <button
            type="button"
            className={`study-att-choice is-skipped ${status === "skipped" ? "is-active" : ""}`}
            aria-pressed={status === "skipped"}
            aria-label={`${block.label}: ${status === "skipped" ? "Çalışılmadı işaretini kaldır" : "Çalışılmadı"}`}
            title={status === "skipped" ? "Çalışılmadı işaretini kaldır" : "Çalışılmadı"}
            onClick={() => toggleStudyBlock(block.id, "skipped")}
          >
            <span className="study-toggle-x" aria-hidden="true">✕</span>
          </button>
        </div>
      </div>
    );
  };

  const renderTaskRow = (task: Task) => {
    const isExpired = isRecurrenceExpired(task);
    const isOverdue = !isOccurrenceCompleted(task) && !task.recurrence && Boolean(task.dueDate && task.dueDate < todayStr);
    return (
    <div
      id={"task-" + task.id}
      className={`task-item ${isOccurrenceCompleted(task) ? "completed" : ""} ${isOverdue || isExpired ? "overdue" : ""} ${initialId === task.id ? "record-highlight" : ""}`}
      key={task.id}
    >
      <button
        className="task-toggle"
        type="button"
        disabled={loaded.locked}
        onClick={() => {
          const res = toggleTaskRecordCompletion(task.id);
          if (res.ok) {
            setTasks(res.next);
            setError("");
          } else {
            setError(res.error);
          }
        }}
        aria-label={`${task.text}: ${isOccurrenceCompleted(task) ? "tamamlanmadı olarak işaretle" : "tamamlandı olarak işaretle"}`}
        aria-pressed={isOccurrenceCompleted(task)}
      >
        {isOccurrenceCompleted(task) && <Icon name="check" size={13} />}
      </button>
      <div className="task-text">
        <div className="task-open">
          <span>{cleanTaskTitle(task.text)}</span>
          <small className="task-meta">
            {isOccurrenceCompleted(task) && (
              <span style={{ color: "var(--app-accent, #38bdf8)", fontWeight: 600 }}>
                {formatCompletedTime(task.lastCompletedAt) ? `✓ ${formatCompletedTime(task.lastCompletedAt)} · ` : "✓ Tamamlandı · "}
              </span>
            )}
            {(() => {
              const effectiveDate = task.recurrence ? scheduleDate(task) : task.dueDate;
              return effectiveDate ? formatShortTaskDate(effectiveDate, todayStr) : "Tarihsiz";
            })()}
            {task.dueTime && ` · ${task.dueTime}`}
            {task.recurrence && ` · ↻ ${recurrenceLabel(task.recurrence, todayStr)}`}
            {isOverdue && " · Tarihi geçti"}
            {isExpired && " · Süresi doldu"}
            {task.snoozedUntil && " · Ertelendi"}
          </small>
        </div>
      </div>
      {task.reminder && (() => {
        const reminderBadge = formatTaskReminderBadge(task);
        return (
          <span className="task-reminder-slot" title={reminderBadge ? `Hatırlatma: ${reminderBadge}` : "Hatırlatma açık"}>
            {reminderBadge && <span className="task-reminder-label">{reminderBadge}</span>}
            <span className="task-reminder-bell" aria-hidden="true">🔔</span>
          </span>
        );
      })()}
      <ActionMenu label={task.text + " işlemleri"}>
        {Boolean(task.recurrence && !task.completed) && (
          <button
            type="button"
            disabled={loaded.locked}
            onClick={() => {
              const res = finishTaskSeriesRecord(task.id);
              if (res.ok) {
                setTasks(res.next);
                setError("");
              } else {
                setError(res.error);
              }
            }}
          >
            Tamamen bitir
          </button>
        )}
        {isOccurrenceCompleted(task) && (
          <button
            type="button"
            disabled={loaded.locked}
            onClick={() => {
              const res = toggleTaskRecordCompletion(task.id);
              if (res.ok) {
                setTasks(res.next);
                setError("");
              } else {
                setError(res.error);
              }
            }}
          >
            Yeniden Aç
          </button>
        )}
        <button
          className="task-details-button"
          type="button"
          disabled={loaded.locked}
          aria-label={task.text + " görevini düzenle"}
          onClick={() => {
            setEditor({ ...task });
            setDeleteId(null);
          }}
        >
          Düzenle
        </button>
        <button
          className="task-delete"
          type="button"
          disabled={loaded.locked}
          onClick={() => setDeleteId(task.id)}
          aria-label={`${task.text} görevini sil`}
        >
          <Icon name="trash" size={16} /> Sil
        </button>
      </ActionMenu>
    </div>
    );
  };

  return (
    <section className={"section tasks-section " + (fullPage ? "tasks-page" : "")} aria-labelledby="tasks-heading">
      <div className="section-heading">
        <div>
          {!fullPage && <span className="eyebrow">GÜNÜN AKIŞI</span>}
          {fullPage ? (
            <>
              <h1 id="tasks-heading">Görevler</h1>
              <p className="tasks-description">Yapılacaklarını ve günlük derslerini tek yerden takip et.</p>
            </>
          ) : (
            <h2 id="tasks-heading">Yapılacaklar</h2>
          )}
        </div>
        <div className="tasks-heading-actions">
          <div className="dashboard-task-filters" role="group" aria-label="Görev filtresi">
            {TASK_FILTERS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`dashboard-task-filter-btn ${filter === key ? "is-active" : ""}`}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="task-count">{remaining} KALDI</span>
          <div className="task-create-split" ref={createMenuRef}>
            <button
              className="button button-primary task-create-button task-create-main"
              type="button"
              title="Tarih ve hatırlatma ile yeni görev oluştur"
              onClick={() => {
                setCreateMenuOpen(false);
                setEditor(newTask(""));
                setDeleteId(null);
              }}
              disabled={loaded.locked}
            >
              <Icon name="plus" size={16} />
              <span>Yeni görev</span>
            </button>
            <button
              className={`button button-primary task-create-caret ${createMenuOpen ? "is-open" : ""}`}
              type="button"
              aria-label="Diğer oluşturma seçenekleri"
              aria-expanded={createMenuOpen}
              title="Sınav ekle veya ders programını aç"
              onClick={() => setCreateMenuOpen(v => !v)}
              disabled={loaded.locked}
            >
              <svg className="task-create-caret-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                    setEditor(newTask(""));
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

      <div className="tasks-card surface">
        {error && <p className="tool-feedback error" role="alert">{error}</p>}
        {editor && (
          <TaskEditorDialog
            key={editor.id}
            task={editor}
            isExisting={tasks.some(task => task.id === editor.id)}
            locked={loaded.locked}
            onClose={() => setEditor(null)}
            onSaved={next => {
              setTasks(next);
              setError("");
            }}
          />
        )}
        <div className="task-list">
          {isLessonsTab && (
            <div className="tasks-lessons-bar">
              <span>
                📚 {studyData.entries.filter(p => p.active).length} Aktif Ders Programı
                {studyData.entries.length > studyData.entries.filter(p => p.active).length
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
          {isLessonsTab ? (
            shownLessons.length > 0 ? (
              <LessonsGroupedList
                lessons={shownLessons}
                attendance={attendance}
                today={todayStr}
                renderLesson={renderLessonRow}
              />
            ) : (
              <div className="empty-tasks">Bu filtrede ders yok.</div>
            )
          ) : isCompletedTab ? (
            shown.length > 0 ? (
              <CompletedTasksGroupedList
                tasks={shown}
                today={todayStr}
                search={completedSearch}
                onSearch={setCompletedSearch}
                forceOpenId={typeof initialId === "string" ? initialId : undefined}
                renderTask={renderTaskRow}
              />
            ) : (
              <div className="empty-tasks">Bu filtrede görev yok.</div>
            )
          ) : feedItems.length ? (
            feedItems.map(item =>
              item.kind === "lesson" ? renderLessonRow(item.lesson) : renderTaskRow(item.task)
            )
          ) : markedLessons.length === 0 ? (
            <div className="empty-tasks">
              {tasks.length
                ? "Bu filtrede görev yok."
                : loaded.locked
                ? "Görevler okunamadı. Mevcut veriler korunuyor."
                : "Henüz görev yok. Yukarıdan bir görev ekleyebilirsin."}
            </div>
          ) : null}
          {markedLessons.map(renderLessonRow)}
        </div>
        <div className="task-footer">
          <span className="task-footer-dot" /> {tasks.length} görevden {tasks.length - remainingTasks} tanesi tamamlandı
          {todayLessons.length > 0 ? ` · Bugün ${todayLessons.length - remainingLessons}/${todayLessons.length} ders işlendi` : ""}
        </div>
      </div>

      {showExamModal && (
        <ExamDialog
          open={showExamModal}
          initialDate={todayStr}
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
            setTasks([newTaskItem, ...currentLoaded.entries]);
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
              if (!pendingTask) return;
              const res = deleteTaskRecord(pendingTask);
              if (res.ok) {
                setTasks(res.next);
                setError("");
                setDeleteId(null);
              } else {
                setError(res.error);
              }
            }}
            onCancel={() => setDeleteId(null)}
          />
        );
      })()}
    </section>
  );
}
