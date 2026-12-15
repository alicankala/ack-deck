import { useState, type ReactNode } from "react";
import type { AttendanceEntry } from "./studyAttendance";
import type { StudyBlock } from "./studyPrograms";
import {
  groupCompletedTasksByMonth,
  groupLessonsByWeek,
  type FilterableTask,
} from "./taskFilters";
import { cleanTaskTitle } from "./taskReminders";
import "./task-groups.css";

interface CompletedTasksGroupedListProps<T extends FilterableTask> {
  tasks: T[];
  today: string;
  search: string;
  onSearch: (value: string) => void;
  renderTask: (task: T) => ReactNode;
  forceOpenId?: string;
  emptySearchMessage?: string;
  showSearchMinCount?: number;
}

export function CompletedTasksGroupedList<T extends FilterableTask>({
  tasks,
  today,
  search,
  onSearch,
  renderTask,
  forceOpenId,
  emptySearchMessage = "Aramayla eşleşen tamamlanan görev yok.",
  showSearchMinCount = 15,
}: CompletedTasksGroupedListProps<T>) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const query = search.trim().toLocaleLowerCase("tr-TR");
  const showSearch = tasks.length >= showSearchMinCount || query.length > 0;
  const visibleTasks = query
    ? tasks.filter((task) => cleanTaskTitle(task.text).toLocaleLowerCase("tr-TR").includes(query))
    : tasks;
  const groups = groupCompletedTasksByMonth(visibleTasks, today);

  const isGroupOpen = (key: string, defaultOpen: boolean, groupTasks: T[]): boolean => {
    if (query) return true;
    if (key in toggled) return toggled[key];
    if (forceOpenId && groupTasks.some((t) => "id" in t && (t as { id?: string }).id === forceOpenId)) {
      return true;
    }
    return defaultOpen;
  };

  return (
    <>
      {showSearch && (
        <div className="task-group-search">
          <input
            type="search"
            className="task-group-search-input"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={`Tamamlananlarda ara (${tasks.length})…`}
            aria-label="Tamamlanan görevlerde ara"
          />
          {query && (
            <button
              type="button"
              className="task-group-search-clear"
              onClick={() => onSearch("")}
            >
              Temizle
            </button>
          )}
        </div>
      )}
      {groups.length === 0 ? (
        <div className="task-group-empty">
          <p>{emptySearchMessage}</p>
        </div>
      ) : (
        groups.map((group) => {
          const open = isGroupOpen(group.key, group.defaultOpen, group.tasks);
          return (
            <details
              key={group.key}
              className="task-group-accordion"
              open={open}
            >
              <summary
                className="task-group-summary"
                onClick={(e) => {
                  e.preventDefault();
                  setToggled((prev) => ({ ...prev, [group.key]: !open }));
                }}
              >
                <span className="task-group-summary-left">
                  <span className="task-group-chevron" aria-hidden="true">▸</span>
                  <span>{group.label}</span>
                </span>
                <span className="task-group-meta">{group.tasks.length} görev</span>
              </summary>
              {open && (
                <div className="task-group-items">
                  {group.tasks.map((task) => renderTask(task))}
                </div>
              )}
            </details>
          );
        })
      )}
    </>
  );
}

interface LessonsGroupedListProps {
  lessons: StudyBlock[];
  attendance: Record<string, AttendanceEntry>;
  today: string;
  renderLesson: (lesson: StudyBlock) => ReactNode;
}

export function LessonsGroupedList({
  lessons,
  attendance,
  today,
  renderLesson,
}: LessonsGroupedListProps) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const groups = groupLessonsByWeek(lessons, attendance, today);
  return (
    <>
      {groups.map((group) => {
        const open = group.key in toggled ? toggled[group.key] : group.defaultOpen;
        return (
          <details
            key={group.key}
            className="task-group-accordion"
            open={open}
          >
            <summary
              className="task-group-summary"
              onClick={(e) => {
                e.preventDefault();
                setToggled((prev) => ({ ...prev, [group.key]: !open }));
              }}
            >
              <span className="task-group-summary-left">
                <span className="task-group-chevron" aria-hidden="true">▸</span>
                <span>{group.label}</span>
              </span>
              <span className="task-group-meta">
                {group.attendedCount}/{group.totalCount} işlendi
              </span>
            </summary>
            {open && (
              <div className="task-group-items">
                {group.lessons.map((lesson) => renderLesson(lesson))}
              </div>
            )}
          </details>
        );
      })}
    </>
  );
}
