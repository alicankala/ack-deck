import { useState } from "react";
import type { CloudRecord } from "../../shared/phone";
import type { Subscription } from "../../shared/subscriptions";
import type { AttendanceEntry } from "../../shared/studyAttendance";
import type { StudyBlock } from "../../shared/studyPrograms";
import { getMobileDevPreviewAiMessages, isDevPreviewEnabled } from "./devPreview";
import { MobileAiChat, type ChatNavigate } from "./MobileAiChat";
import { MobileMatchCard } from "./MobileMatchCard";
import { MobileMediaTracker } from "./MobileMediaTracker";
import { MobileCalendarView, MobileSubscriptionsView } from "./MobilePlanView";
import { MobilePomodoroCard } from "./MobilePomodoroCard";
import { MobileRoutineView } from "./MobileRoutineView";
import { MobileSettings } from "./MobileSettings";
import { useMobileSyncContext } from "./MobileSyncContext";
import { NotesList } from "./NotesList";

export type MobileMoreViewsProps = {
  page: string;
  onChangePage: (next: string) => void;
  onCloseSettings: () => void;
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

/** Secondary mobile views: Routine, Sports, Notes, Pomodoro, Subscriptions, Collection, ACK AI, and Settings. */
export function MobileMoreViews({
  page,
  onChangePage,
  onCloseSettings,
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
  const { todayStudyBlocks, attendance } = study;
  const { tasksCount, notesCount } = counts;
  const { onOpenForm, onOpenSubscription, onDeleteSubscription, onReorderNote } = actions;
  const [mediaTarget, setMediaTarget] = useState<string>();

  const handleAiNavigate: ChatNavigate = (targetPage, id) => {
    const kind = targetPage === "media" ? "mediaItems" : targetPage;
    const row = id ? state.records.find(r => r.kind === kind && r.id === id && !r.deleted && r.data) : undefined;
    if (id && !row) { onError("Kayıt artık bulunamıyor."); return; }
    if (row && (targetPage === "notes" || targetPage === "tasks")) {
      onOpenForm(targetPage === "tasks" ? "task" : "note", row);
      return;
    }
    if (row && targetPage === "subscriptions") {
      onOpenSubscription(row.data as Subscription);
      return;
    }
    if (targetPage === "media") {
      setMediaTarget(id);
      onChangePage("media");
      return;
    }
    onChangePage(targetPage);
  };

  return (
    <>
      {(page === "routine" || page === "prayer") && (
        <MobileRoutineView
          records={state.records}
          onSaveMutation={onSaveMutation}
        />
      )}

      {page === "sports" && (
        <section className="mobile-routine-page" aria-label="Spor">
          <MobileMatchCard />
        </section>
      )}

      {page === "focus" && (
        <section className="mobile-routine-page" aria-label="Pomodoro">
          <MobilePomodoroCard
            todayStudyBlocks={todayStudyBlocks}
            attendance={attendance}
            records={state.records}
            onSave={onSaveMutation}
          />
        </section>
      )}

      {page === "notes" && (
        <NotesList
          syncLabel={busy ? "Eşitleniyor…" : state.queue.length ? "Eşitleme bekliyor" : "Güncel"}
          records={state.records}
          noteOrder={state.noteOrder}
          onReorder={onReorderNote}
          onNew={() => onOpenForm("note")}
          onOpen={row => onOpenForm("note", row)}
        />
      )}

      {page === "subscriptions" && (
        <MobileSubscriptionsView
          busy={busy}
          records={state.records}
          onOpenSubscription={onOpenSubscription}
          onDeleteSubscription={onDeleteSubscription}
        />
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

      {(page === "media" || page === "send") && (
        <section className="phone-send-view" aria-label="Koleksiyon">
          <MobileMediaTracker
            initialId={mediaTarget}
            onOpened={() => setMediaTarget(undefined)}
            state={state}
            records={state.records}
            onSave={onSaveMutation}
            disabled={busy}
            onNotice={onNotice}
            onError={onError}
          />
        </section>
      )}

      {page === "ai" && (
        <section className="phone-send-view is-ai-tab" aria-label="ACK AI">
          <MobileAiChat
            onNavigate={handleAiNavigate}
            state={state}
            onNotice={onNotice}
            onError={onError}
            previewMessages={isDevPreviewEnabled() ? getMobileDevPreviewAiMessages() : undefined}
          />
        </section>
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
