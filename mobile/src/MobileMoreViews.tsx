import { useState } from "react";
import type { CloudRecord } from "../../shared/phone";
import type { Subscription } from "../../shared/subscriptions";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { MobileMediaTracker } from "./MobileMediaTracker";
import { MobileCalendarView, MobileSubscriptionsView } from "./MobilePlanView";
import { MobileRoutineView, type RoutineTabId } from "./MobileRoutineView";
import { MobileMotorView } from "./MobileMotorView";
import { MobileSettings } from "./MobileSettings";
import { useMobileSyncContext } from "./MobileSyncContext";
import { NotesList } from "./NotesList";

export type MobileMoreViewsProps = {
  page: string;
  onChangePage: (next: string) => void;
  onCloseSettings: () => void;
  tabs: {
    routineTab: RoutineTabId;
    setRoutineTab: (tab: RoutineTabId) => void;
    notesTab: "notes" | "subscriptions";
    setNotesTab: (tab: "notes" | "subscriptions") => void;
    sendTab: "media" | "ai";
    setSendTab: (tab: "media" | "ai") => void;
  };
  study: {
    todayStudyBlocks: StudyBlock[];
    attendance: Record<string, AttendanceEntry>;
  };
  counts: {
    tasksCount: number;
    notesCount: number;
  };
  actions: {
    onOpenForm: (kind: "task" | "note", row?: CloudRecord | null) => void;
    onOpenSubscription: (sub: Subscription) => void;
    onDeleteSubscription: (row: CloudRecord) => void;
    onReorderNote: (id: string, direction: number) => Promise<void>;
  };
};

/** Secondary mobile tab views: Notes, Plan/Subscriptions, Media Collection, Motor, and Settings. */
export function MobileMoreViews({
  page,
  onChangePage,
  onCloseSettings,
  tabs,
  study,
  counts,
  actions,
}: MobileMoreViewsProps) {
  const {
    state,
    online,
    busy,
    name,
    setName,
    push,
    setPush,
    studyReminders,
    commit: onCommit,
    refresh: onRefresh,
    saveMutation: onSaveMutation,
    updateStudyReminder: onUpdateStudyReminder,
    onNotice,
    onError,
  } = useMobileSyncContext();
  const { routineTab, setRoutineTab, notesTab, setNotesTab, sendTab, setSendTab } = tabs;
  const { todayStudyBlocks, attendance } = study;
  const { tasksCount, notesCount } = counts;
  const { onOpenForm, onOpenSubscription, onDeleteSubscription, onReorderNote } = actions;
  const [mediaTarget, setMediaTarget] = useState<string>();
  return (
    <>
      {page === "routine" && (
        <MobileRoutineView
          routineTab={routineTab}
          setRoutineTab={setRoutineTab}
          records={state.records}
          todayStudyBlocks={todayStudyBlocks}
          attendance={attendance}
          onSaveMutation={onSaveMutation}
        />
      )}

      {page === "notes" && (
        <>
          <div className="mobile-segmented-bar plan-toggle-bar">
            <button
              type="button"
              className={`segment-btn ${notesTab === "notes" ? "is-active" : ""}`}
              onClick={() => setNotesTab("notes")}
            >
              Notlar
            </button>
            <button
              type="button"
              className={`segment-btn ${notesTab === "subscriptions" ? "is-active" : ""}`}
              onClick={() => setNotesTab("subscriptions")}
            >
              Abonelikler
            </button>
          </div>
          {notesTab === "notes" ? (
            <NotesList
              syncLabel={busy ? "Eşitleniyor…" : state.queue.length ? "Eşitleme bekliyor" : "Güncel"}
              records={state.records}
              noteOrder={state.noteOrder}
              onReorder={onReorderNote}
              onNew={() => onOpenForm("note")}
              onOpen={row => onOpenForm("note", row)}
            />
          ) : (
            <MobileSubscriptionsView
              busy={busy}
              records={state.records}
              onOpenSubscription={onOpenSubscription}
              onDeleteSubscription={onDeleteSubscription}
            />

          )}
        </>
      )}

      {(page === "plan" || page === "calendar") && (
        <MobileCalendarView
          busy={busy}
          records={state.records}
          studyReminders={studyReminders}
          onSaveMutation={onSaveMutation}
          onOpenTask={row => onOpenForm("task", row)}
          onOpenSubscription={onOpenSubscription}
          onUpdateStudyReminder={onUpdateStudyReminder}
          onBack={() => onChangePage("today")}
        />
      )}

      {page === "send" && (
        <MobileMotorView
          onNavigate={(page,id)=>{
            const kind = page==="media" ? "mediaItems" : page;
            const row = id ? state.records.find(r=>r.kind===kind && r.id===id && !r.deleted && r.data) : undefined;
            if (id && !row) { onError("Kayıt artık bulunamıyor."); return; }
            if (row && (page==="notes" || page==="tasks")) { onOpenForm(page==="tasks"?"task":"note",row); return; }
            if (row && page==="subscriptions") { onOpenSubscription(row.data as Subscription); return; }
            if (page==="media") { setMediaTarget(id); setSendTab("media"); return; }
            if (page==="subscriptions" || page==="notes") {
              onChangePage("notes");
              setNotesTab(page);
              setMediaTarget(id);
            } else onChangePage(page);
          }}
          sendTab={sendTab}
          setSendTab={setSendTab}
          state={state}
          collection={
            <MobileMediaTracker
              initialId={mediaTarget}
              onOpened={()=>setMediaTarget(undefined)}
              state={state}
              records={state.records}
              onSave={onSaveMutation}
              disabled={busy}
              onNotice={onNotice}
              onError={onError}
            />
          }
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {page === "settings" && (
        <MobileSettings
          state={state}
          commit={onCommit}
          busy={busy}
          name={name}
          setName={setName}
          push={push}
          setPush={setPush}
          online={online}
          tasksCount={tasksCount}
          notesCount={notesCount}
          onNotice={onNotice}
          onError={onError}
          onBack={onCloseSettings}
          onSync={onRefresh}
        />
      )}
    </>
  );
}
