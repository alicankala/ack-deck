import type { CloudRecord, Mutation } from "../../shared/phone";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { MobileMarketsStrip } from "./MobileMarketsStrip";
import { MobileTasksCard } from "./MobileTasksCard";
import { MobileTimelineCard } from "./MobileTimelineCard";

type MobileTodayViewProps = {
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
  onOpenPlanCalendar: () => void;
  onOpenNotes: () => void;
  onOpenTaskForm: (row?: CloudRecord) => void;
  onNewTask: (defaultToday?: boolean) => void;
  onToggleStudyBlock: (blockId: string, desiredStatus?: "attended" | "skipped") => void;
  onCompleteTask: (row: CloudRecord, finishSeries?: boolean) => void;
  onSaveMutation: (mutation: Mutation) => Promise<void>;
  onDeleteTask: (row: CloudRecord) => void;
};

/** Today / Ana Ekran tab view combining Markets, Timeline, and Tasks. */
export function MobileTodayView({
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
  onOpenPlanCalendar,
  onOpenTaskForm,
  onNewTask,
  onToggleStudyBlock,
  onCompleteTask,
  onSaveMutation,
  onDeleteTask,
}: MobileTodayViewProps) {
  return (
    <>
      <MobileMarketsStrip />

      <MobileTimelineCard
        today={today}
        todayStudyBlocks={todayStudyBlocks}
        allWeekStudyBlocks={allWeekStudyBlocks}
        todayTasks={todayTasks}
        unfinished={unfinished}
        attendance={attendance}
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
        onNewTask={onNewTask}
        onOpenTask={row => onOpenTaskForm(row)}
        onToggleStudyBlock={onToggleStudyBlock}
        onCompleteTask={onCompleteTask}
        onDeleteTask={onDeleteTask}
      />
    </>
  );
}
