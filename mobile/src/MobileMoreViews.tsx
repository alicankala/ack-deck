import { useState } from "react";
import type { CloudRecord } from "../../shared/phone";
import type { Subscription } from "../../shared/subscriptions";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { MobileMediaTracker } from "./MobileMediaTracker";
import { MobileCalendarView, MobileSubscriptionsView } from "./MobilePlanView";
import { MobileRoutineView, type RoutineTabId } from "./MobileRoutineView";
import { MobileSendView } from "./MobileSendView";
import { MobileSettings } from "./MobileSettings";
import { useMobileSyncContext } from "./MobileSyncContext";
import { NotesList } from "./NotesList";

export type MobileMoreViewsProps = {
  page: string;
  onChangePage: (next: string) => void;
  tabs: {
    routineTab: RoutineTabId;
    setRoutineTab: (tab: RoutineTabId) => void;
    notesTab: "notes" | "subscriptions" | "media";
    setNotesTab: (tab: "notes" | "subscriptions" | "media") => void;
    sendTab: "deck" | "send" | "ai";
    setSendTab: (tab: "deck" | "send" | "ai") => void;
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
    onNewTaskOnDay: (day: string) => void;
    onOpenSubscription: (sub: Subscription) => void;
    onDeleteSubscription: (row: CloudRecord) => void;
    onReorderNote: (id: string, direction: number) => Promise<void>;
  };
  send: {
    recording: boolean;
    audio: Blob | null;
    selectedFile: File | null;
    onSelectFile: (file: File | null) => void;
    onSendText: (kind: "text" | "link", text: string) => Promise<boolean>;
    onUploadFile: (file: File | Blob, filename: string) => Promise<boolean>;
    onToggleRecord: () => void;
    onCancelAudio: () => void;
  };
};

/** Secondary mobile tab views: Notes, Plan/Subscriptions, Media Collection, AI/Send, and Settings. */
export function MobileMoreViews({
  page,
  onChangePage,
  tabs,
  study,
  counts,
  actions,
  send,
}: MobileMoreViewsProps) {
  const {
    state,
    online,
    busy,
    sending,
    inboxLoaded,
    inbox,
    setInbox,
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
  const { onOpenForm, onNewTaskOnDay, onOpenSubscription, onDeleteSubscription, onReorderNote } = actions;
  const { recording, audio, selectedFile, onSelectFile, onSendText, onUploadFile, onToggleRecord, onCancelAudio } = send;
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
              className={`segment-btn ${notesTab === "media" ? "is-active" : ""}`}
              onClick={() => setNotesTab("media")}
            >
              Koleksiyon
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
          ) : notesTab === "subscriptions" ? (
            <MobileSubscriptionsView
              busy={busy}
              records={state.records}
              onOpenSubscription={onOpenSubscription}
              onDeleteSubscription={onDeleteSubscription}
            />
          ) : (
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
          onNewTaskOnDay={onNewTaskOnDay}
          onOpenSubscription={onOpenSubscription}
          onUpdateStudyReminder={onUpdateStudyReminder}
          onBack={() => onChangePage("today")}
        />
      )}

      {page === "send" && (
        <MobileSendView
          onNavigate={(page,id)=>{
            const kind = page==="media" ? "mediaItems" : page;
            const row = id ? state.records.find(r=>r.kind===kind && r.id===id && !r.deleted && r.data) : undefined;
            if (id && !row) { onError("Kayıt artık bulunamıyor."); return; }
            if (row && (page==="notes" || page==="tasks")) { onOpenForm(page==="tasks"?"task":"note",row); return; }
            if (row && page==="subscriptions") { onOpenSubscription(row.data as Subscription); return; }
            if (page==="media" || page==="subscriptions" || page==="notes") {
              onChangePage("notes");
              setNotesTab(page);
              setMediaTarget(id);
            } else onChangePage(page);
          }}
          sendTab={sendTab}
          setSendTab={setSendTab}
          state={state}
          online={online}
          busy={busy}
          sending={sending}
          recording={recording}
          audio={audio}
          selectedFile={selectedFile}
          inboxLoaded={inboxLoaded}
          inbox={inbox}
          setInbox={setInbox}
          onOpenSettings={() => onChangePage("settings")}
          onSelectFile={file => {
            onSelectFile(file);
            if (file) {
              onError("");
            }
          }}
          onSendText={onSendText}
          onUploadFile={onUploadFile}
          onToggleRecord={onToggleRecord}
          onCancelAudio={onCancelAudio}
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
          onBack={() => onChangePage("send")}
          onSync={onRefresh}
        />
      )}
    </>
  );
}
