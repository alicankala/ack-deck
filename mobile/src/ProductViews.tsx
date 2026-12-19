import { PlanCalendar } from "../../shared/PlanCalendar";
import type { StudyProgram } from "../../shared/studyPrograms";
import { useState } from "react";
import type { CloudRecord, Mutation, PhoneTask } from "../../shared/phone";
import { monthlyPlan } from "../../shared/weeklyPlan";
import { examTaskData } from "../../shared/ExamDialog";
import type { Subscription } from "../../shared/subscriptions";

export function MobileWeek({ records, onOpen, onNew, onSave, disabled = false, getReminder, onReminderChange }: {
    records: CloudRecord[]; onOpen: (row: CloudRecord) => void; onNew: (day: string) => void; onSave: (mutation: Mutation) => Promise<void>; disabled?: boolean;
    getReminder?: (id: string) => number | null; onReminderChange?: (id: string, lead: number | null) => void;
}) {
  const [anchor, setAnchor] = useState(new Date());
  const programs = records.filter(r=>r.kind==="studyPrograms"&&!r.deleted).map(r=>r.data as StudyProgram);
  const events = monthlyPlan(records.filter(r=>r.kind==="tasks"&&!r.deleted).map(r=>({id:r.id,...r.data as PhoneTask})), records.filter(r=>r.kind==="subscriptions"&&!r.deleted).map(r=>r.data as Subscription), anchor);
  return <PlanCalendar
    mobile
    anchor={anchor}
    onAnchor={setAnchor}
    events={events}
    programs={programs}
    disabled={disabled}
    onNew={onNew}
    onSaveExam={async exam => {
      const draftId = crypto.randomUUID();
      await onSave({
        mutationId: draftId,
        kind: "tasks",
        id: draftId,
        baseVersion: 0,
        deleted: false,
        data: examTaskData(exam),
      });
    }}
    onEvent={e=>{const row=records.find(r=>r.id===e.id&&r.kind===e.source);if(row)onOpen(row);}}
    getReminder={getReminder}
    onReminderChange={onReminderChange}
    onSaveProgram={async program=>{ const row=records.find(r=>r.kind==="studyPrograms"&&r.id===program.id);await onSave({mutationId:crypto.randomUUID(),kind:"studyPrograms",id:program.id,baseVersion:row?.version??0,data:program,deleted:false}); }}
    onDeleteProgram={async id=>{const row=records.find(r=>r.kind==="studyPrograms"&&r.id===id);if(row)await onSave({mutationId:crypto.randomUUID(),kind:"studyPrograms",id,baseVersion:row.version,data:null,deleted:true});}}
  />;
}
