import { useEffect, useRef, useState } from "react";
import { applyDevPreviewParams, isDevPreviewEnabled } from "./devPreview";
import { useMobileHashRouting, useMobileStudyAttendance, useMobileWeather } from "./mobileAppHelpers";
import { useMobileEditor } from "./useMobileEditor";
import { useMobileSend } from "./useMobileSend";
import { useMobileSync } from "./useMobileSync";

type UseMobileAppControllerParams = {
  audio: Blob | null;
  setAudio: (blob: Blob | null) => void;
  stopRecording: () => void;
  isLocked: boolean;
  setIsLocked: (locked: boolean) => void;
};

/** Thin controller composing mobile sync, weather, send, editor, attendance, and hash routing hooks. */
export function useMobileAppController({ audio, setAudio, stopRecording, isLocked, setIsLocked }: UseMobileAppControllerParams) {
  const [page, setPage] = useState<string>("today");
  const [routineTab, setRoutineTab] = useState<"daily" | "focus">("daily");
  const [notesTab, setNotesTab] = useState<"notes" | "subscriptions" | "media">("notes");
  const [sendTab, setSendTab] = useState<"deck" | "send" | "ai">("send");

  const pageRef = useRef(page);
  pageRef.current = page;
  const settingsReturnPageRef = useRef<string>("today");

  const stopRecordingRef = useRef(stopRecording);
  stopRecordingRef.current = stopRecording;

  const sending = useRef(false);

  const sync = useMobileSync({ stopRecordingRef, isLocked, setIsLocked });
  const weatherState = useMobileWeather();

  const sendState = useMobileSend({
    audio,
    setAudio,
    stateRef: sync.stateRef,
    lockedRef: sync.lockedRef,
    sendingRef: sending,
    busy: sync.busy,
    setBusy: sync.setBusy,
    setError: sync.setError,
    setNotice: sync.setNotice,
    refresh: sync.refresh,
  });

  const editorState = useMobileEditor({
    state: sync.state,
    stateRef: sync.stateRef,
    lockedRef: sync.lockedRef,
    sendingRef: sending,
    ready: sync.ready,
    busy: sync.busy,
    setBusy: sync.setBusy,
    setError: sync.setError,
    setNotice: sync.setNotice,
    commit: sync.commit,
    refresh: sync.refresh,
    setPage,
  });

  const attendanceState = useMobileStudyAttendance({
    ready: sync.ready,
    records: sync.state.records,
    isLockedRef: sync.lockedRef,
    getLatestRecords: () => sync.stateRef.current.records,
    saveMutation: editorState.saveMutation,
  });

  useMobileHashRouting({
    setPage,
    setRoutineTab,
    setNotesTab,
    setSendTab,
    setNotificationTask: editorState.setNotificationTask,
  });

  useEffect(() => {
    if (import.meta.env.DEV && isDevPreviewEnabled()) {
      applyDevPreviewParams(setPage, setRoutineTab, setNotesTab, setSendTab);
    }
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    if ((page !== "send" || sendTab !== "send") && page !== "inbox") {
      stopRecordingRef.current();
    }
  }, [page, sendTab]);

  function openSettings() {
    if (pageRef.current !== "settings") {
      settingsReturnPageRef.current = pageRef.current || "today";
    }
    setPage("settings");
    window.scrollTo(0, 0);
  }

  function closeSettings() {
    const target =
      settingsReturnPageRef.current && settingsReturnPageRef.current !== "settings"
        ? settingsReturnPageRef.current
        : "today";
    setPage(target);
    window.scrollTo(0, 0);
  }

  function toggleSettings() {
    if (pageRef.current === "settings") {
      closeSettings();
    } else {
      openSettings();
    }
  }

  function changePage(next: string) {
    if (next === "settings") {
      openSettings();
      return;
    }
    if (next === "subscriptions" || next === "media") {
      setNotesTab(next);
      setPage("notes");
      window.scrollTo(0, 0);
      return;
    }
    if (next === "focus") {
      setRoutineTab("focus");
      setPage("routine");
      window.scrollTo(0, 0);
      return;
    }
    if (next === "routine") setRoutineTab("daily");
    if (next === "notes") setNotesTab("notes");
    if (next === "send") setSendTab("send");
    setPage(next);
    window.scrollTo(0, 0);
  }

  return {
    state: sync.state,
    ready: sync.ready,
    page,
    pageRef,
    changePage,
    toggleSettings,
    closeSettings,
    busy: sync.busy,
    error: sync.error,
    setError: sync.setError,
    notice: sync.notice,
    setNotice: sync.setNotice,
    weather: weatherState.weather,
    weatherError: weatherState.weatherError,
    weatherModalOpen: weatherState.weatherModalOpen,
    setWeatherModalOpen: weatherState.setWeatherModalOpen,
    form: editorState.form,
    setForm: editorState.setForm,
    editing: editorState.editing,
    title: editorState.title,
    setTitle: editorState.setTitle,
    content: editorState.content,
    setContent: editorState.setContent,
    date: editorState.date,
    setDate: editorState.setDate,
    time: editorState.time,
    setTime: editorState.setTime,
    reminder: editorState.reminder,
    setReminder: editorState.setReminder,
    recurrence: editorState.recurrence,
    setRecurrence: editorState.setRecurrence,
    subscriptionDraft: editorState.subscriptionDraft,
    setSubscriptionDraft: editorState.setSubscriptionDraft,
    reminderLead: editorState.reminderLead,
    setReminderLead: editorState.setReminderLead,
    reminderDaily: editorState.reminderDaily,
    setReminderDaily: editorState.setReminderDaily,
    reminderTime: editorState.reminderTime,
    setReminderTime: editorState.setReminderTime,
    undo: editorState.undo,
    setUndo: editorState.setUndo,
    routineTab,
    setRoutineTab,
    notesTab,
    setNotesTab,
    sendTab,
    setSendTab,
    studyReminders: sync.studyReminders,
    updateStudyReminder: sync.updateStudyReminder,
    formRequestId: editorState.formRequestId,
    sending,
    inboxLoaded: sync.inboxLoaded,
    selectedFile: sendState.selectedFile,
    setSelectedFile: sendState.setSelectedFile,
    code: sync.code,
    setCode: sync.setCode,
    name: sync.name,
    setName: sync.setName,
    online: sync.online,
    push: sync.push,
    setPush: sync.setPush,
    showPostPairPush: sync.showPostPairPush,
    dismissPostPairPush: sync.dismissPostPairPush,
    isLocked: sync.isLocked,
    setIsLocked: sync.setIsLocked,
    inbox: sync.inbox,
    setInbox: sync.setInbox,
    attendance: attendanceState.attendance,
    toggleMobileStudyBlock: attendanceState.toggleMobileStudyBlock,
    markMobileStudyAttended: attendanceState.markMobileStudyAttended,
    commit: sync.commit,
    refresh: sync.refresh,
    pair: sync.pair,
    openForm: editorState.openForm,
    closeForm: editorState.closeForm,
    saveMutation: editorState.saveMutation,
    submit: editorState.submit,
    complete: editorState.complete,
    upload: sendState.upload,
    handleSendText: sendState.handleSendText,
    reorderNote: editorState.reorderNote,
  };
}
