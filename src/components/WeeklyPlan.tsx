import { onAppEvent } from "../events";
import { loadStudyReminders, saveStudyReminder } from "../studyReminderStore";
import { PlanCalendar } from "../../shared/PlanCalendar";
import { loadStudyPrograms, saveStudyPrograms } from "../studyProgramStore";
import { useEffect, useState } from "react";
import { monthlyPlan } from "../../shared/weeklyPlan";
import { intelligenceData } from "../productIntelligence";
import { loadTasks, taskDueAt, type Task } from "../taskStore";
import type { NavigationTarget } from "../navigation";
import { Icon } from "./Icon";
import { TaskEditorDialog } from "./TaskEditorDialog";

export function WeeklyPlan({ onNavigate }: {
    onNavigate: (target: NavigationTarget) => void;
    onAskAi?: (text: string) => void;
}) {
    const [anchor, setAnchor] = useState(new Date()), [, refresh] = useState(0);
    const [editingTask, setEditingTask] = useState<Task | null>(null);
    useEffect(() => { const update = () => refresh(v => v + 1); return onAppEvent("ack-data-changed", () => update()); }, []);
    const programs = loadStudyPrograms();
    const tasksLoad = loadTasks();
    const data = intelligenceData(), events = monthlyPlan(data.tasks.map(t => ({ ...t, dueAt: taskDueAt(t) })), data.subscriptions, anchor);
    return <section className="weekly-plan-page monthly-plan-page">
      <header className="feature-heading page-header">
        <div>
          <h1>Aylık plan</h1>
          <p>Çalışma blokların, görevlerin ve yaklaşan ödemelerin aylık görünümü.</p>
        </div>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => onNavigate({ page: "home" })}
        >
          <Icon name="back" size={16} />
          <span>Ana Sayfa</span>
        </button>
      </header>
      {[...data.warnings, ...(programs.warning ? [programs.warning] : [])].map(w => <p key={w} role="alert">{w}</p>)}
      <PlanCalendar
        anchor={anchor}
        onAnchor={setAnchor}
        events={events}
        programs={programs.entries}
        disabled={programs.locked}
        getReminder={id => loadStudyReminders().entries.find(row => row.id === id)?.leadMinutes ?? null}
        onReminderChange={saveStudyReminder}
        onSaveProgram={async program => {
          const current = loadStudyPrograms();
          const next = [...current.entries.filter(p => p.id !== program.id), program];
          if (!saveStudyPrograms(next, current)) throw Error("Ders programı kaydedilemedi.");
        }}
        onDeleteProgram={async id => {
          const current = loadStudyPrograms();
          if (!saveStudyPrograms(current.entries.filter(p => p.id !== id), current)) throw Error("Ders programı silinemedi.");
        }}
        onEvent={e => {
          if (e.source === "tasks") {
            const match = loadTasks().entries.find(t => t.id === e.id);
            if (match) {
              setEditingTask(match);
              return;
            }
          }
          onNavigate({ page: e.source, id: e.id });
        }}
      />
      {editingTask && (
        <TaskEditorDialog
          task={editingTask}
          isExisting
          locked={tasksLoad.locked}
          onClose={() => setEditingTask(null)}
          onSaved={() => refresh(v => v + 1)}
        />
      )}
    </section>;
}
