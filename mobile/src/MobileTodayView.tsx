import type { WeatherData } from "../../shared/weather";
import type { CloudRecord, Mutation } from "../../shared/phone";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { MobileDormMenuCard } from "./MobileDormMenuCard";
import { MobileMarketsStrip } from "./MobileMarketsStrip";
import { MobileMatchCard } from "./MobileMatchCard";
import { MobilePomodoroCard } from "./MobilePomodoroCard";
import { MobilePrayerCard } from "./MobilePrayerCard";
import { MobileTodayHero } from "./MobileShellParts";
import { MobileTasksCard } from "./MobileTasksCard";
import { MobileTimelineCard } from "./MobileTimelineCard";

type MobileTodayViewProps = {
  mobileGreeting: string;
  weather: WeatherData | null;
  weatherError: boolean;
  today: string;
  tasks: CloudRecord[];
  unfinished: CloudRecord[];
  todayTasks: CloudRecord[];
  todayStudyBlocks: StudyBlock[];
  allWeekStudyBlocks: StudyBlock[];
  notesCount: number;
  attendance: Record<string, AttendanceEntry>;
  records: CloudRecord[];
  studyReminders: { id: string; leadMinutes: number | null }[];
  onUpdateStudyReminder: (id: string, leadMinutes: number | null) => void;
  busy: boolean;
  isCollapsed: (id: string) => boolean;
  toggleCard: (id: string) => void;
  onOpenWeatherModal: () => void;
  onOpenPlanCalendar: () => void;
  onOpenNotes: () => void;
  onOpenTaskForm: (row?: CloudRecord) => void;
  onNewTask: (defaultToday?: boolean) => void;
  onToggleStudyBlock: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onCompleteTask: (row: CloudRecord, finishSeries?: boolean) => void;
  onSnoozeTask: (row: CloudRecord, minutes: number) => void;
  onSaveMutation: (mutation: Mutation) => Promise<void>;
  onDeleteTask: (row: CloudRecord) => void;
};

/** Today / Ana Ekran tab view combining Hero, Timeline, Tasks, Prayer, Dorm Menu, and Pomodoro. */
export function MobileTodayView({
  mobileGreeting,
  weather,
  weatherError,
  today,
  tasks,
  unfinished,
  todayTasks,
  todayStudyBlocks,
  allWeekStudyBlocks,
  attendance,
  records,
  studyReminders,
  onUpdateStudyReminder,
  busy,
  isCollapsed,
  toggleCard,
  onOpenWeatherModal,
  onOpenPlanCalendar,
  onOpenTaskForm,
  onNewTask,
  onToggleStudyBlock,
  onCompleteTask,
  onSnoozeTask,
  onSaveMutation,
  onDeleteTask,
}: MobileTodayViewProps) {
  return (
    <>
      <MobileTodayHero
        mobileGreeting={mobileGreeting}
        weather={weather}
        weatherError={weatherError}
        onOpenWeatherModal={onOpenWeatherModal}
      />

      <MobileMarketsStrip />

      <MobileTimelineCard
        today={today}
        todayStudyBlocks={todayStudyBlocks}
        allWeekStudyBlocks={allWeekStudyBlocks}
        todayTasks={todayTasks}
        unfinished={unfinished}
        attendance={attendance}
        isCollapsed={isCollapsed("timeline")}
        onToggleCollapse={() => toggleCard("timeline")}
        onOpenFullPlan={onOpenPlanCalendar}
        onOpenTaskForm={row => onOpenTaskForm(row)}
      />

      <MobileTasksCard
        today={today}
        tasks={tasks}
        todayStudyBlocks={todayStudyBlocks}
        allWeekStudyBlocks={allWeekStudyBlocks}
        attendance={attendance}
        records={records}
        studyReminders={studyReminders}
        onUpdateStudyReminder={onUpdateStudyReminder}
        onSaveMutation={onSaveMutation}
        busy={busy}
        isCollapsed={isCollapsed("tasks")}
        onToggleCollapse={() => toggleCard("tasks")}
        onNewTask={onNewTask}
        onOpenTask={row => onOpenTaskForm(row)}
        onToggleStudyBlock={onToggleStudyBlock}
        onCompleteTask={onCompleteTask}
        onSnoozeTask={onSnoozeTask}
        onDeleteTask={onDeleteTask}
      />

      <MobilePrayerCard
        records={records}
        onSave={onSaveMutation}
        isCollapsed={isCollapsed("prayer")}
        onToggleCollapse={() => toggleCard("prayer")}
      />

      <MobileDormMenuCard
        isCollapsed={isCollapsed("dormMenu")}
        onToggleCollapse={() => toggleCard("dormMenu")}
      />

      <MobileMatchCard
        isCollapsed={isCollapsed("matches")}
        onToggleCollapse={() => toggleCard("matches")}
      />

      <MobilePomodoroCard
        isCollapsed={isCollapsed("pomodoro")}
        onToggleCollapse={() => toggleCard("pomodoro")}
        todayStudyBlocks={todayStudyBlocks}
        attendance={attendance}
        records={records}
        onSave={onSaveMutation}
      />
    </>
  );
}
