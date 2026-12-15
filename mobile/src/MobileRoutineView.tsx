import type { CloudRecord, Mutation } from "../../shared/phone";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { MobileDormMenuCard } from "./MobileDormMenuCard";
import { MobileMatchCard } from "./MobileMatchCard";
import { MobilePomodoroCard } from "./MobilePomodoroCard";
import { MobilePrayerCard } from "./MobilePrayerCard";

export type RoutineTabId = "daily" | "focus";

type MobileRoutineViewProps = {
  routineTab: RoutineTabId;
  setRoutineTab: (tab: RoutineTabId) => void;
  records: CloudRecord[];
  todayStudyBlocks: StudyBlock[];
  attendance: Record<string, AttendanceEntry>;
  onSaveMutation: (mutation: Mutation) => Promise<void>;
};

/** Mobile Routine tab: Günlük (Dorm Menu, Sports) and Odak (Prayer, Pomodoro) cards. */
export function MobileRoutineView({
  routineTab,
  setRoutineTab,
  records,
  todayStudyBlocks,
  attendance,
  onSaveMutation,
}: MobileRoutineViewProps) {
  return (
    <section className="mobile-routine-page" aria-label="Rutin">
      <div className="mobile-segmented-bar plan-toggle-bar">
        <button
          type="button"
          className={`segment-btn ${routineTab === "daily" ? "is-active" : ""}`}
          onClick={() => setRoutineTab("daily")}
        >
          Günlük
        </button>
        <button
          type="button"
          className={`segment-btn ${routineTab === "focus" ? "is-active" : ""}`}
          onClick={() => setRoutineTab("focus")}
        >
          Odak
        </button>
      </div>

      {routineTab === "daily" ? (
        <div className="routine-daily-flow">
          <div className="routine-section routine-section-dorm">
            <MobileDormMenuCard />
          </div>

          <div className="routine-section routine-section-matches">
            <MobileMatchCard />
          </div>
        </div>
      ) : (
        <div className="routine-focus-view">
          <div className="routine-section routine-section-prayer">
            <MobilePrayerCard records={records} onSave={onSaveMutation} />
          </div>

          <div className="routine-section routine-section-pomodoro">
            <MobilePomodoroCard
              todayStudyBlocks={todayStudyBlocks}
              attendance={attendance}
              records={records}
              onSave={onSaveMutation}
            />
          </div>
        </div>
      )}
    </section>
  );
}
