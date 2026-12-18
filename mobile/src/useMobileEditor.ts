import { useEffect, useRef, useState, type FormEvent } from "react";
import { moveBy } from "../../shared/reorder";
import { applyNoteOrderToList } from "../../shared/noteOrder";
import type { CloudRecord, Mutation, PhoneNote, PhoneTask } from "../../shared/phone";
import { productMetadata } from "../../shared/productivity";
import { completeOccurrence, finishRecurringSeries, isOccurrenceCompleted, uncompleteOccurrence, type Recurrence } from "../../shared/recurrence";
import type { Subscription } from "../../shared/subscriptions";
import { buildSnoozedTaskData, buildTaskMutationData } from "./mobileAppHelpers";
import { isDevPreviewEnabled } from "./devPreview";
import { pushMobileNoteOrder } from "./noteOrderSync";
import { api, enqueue, json, readState, type MobileState } from "./store";

type UseMobileEditorParams = {
  state: MobileState;
  stateRef: { current: MobileState };
  lockedRef: { current: boolean };
  sendingRef: { current: boolean };
  ready: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  setError: (error: string) => void;
  setNotice: (notice: string) => void;
  commit: (value: MobileState) => Promise<void>;
  refresh: (value?: MobileState, silent?: boolean) => Promise<void>;
  setPage: (page: string) => void;
};

/** Form/modal editing, optimistic conflict checks, task/note mutations, undo, and deep-link handling. */
export function useMobileEditor({
  state,
  stateRef,
  lockedRef,
  sendingRef,
  ready,
  busy,
  setBusy,
  setError,
  setNotice,
  commit,
  refresh,
  setPage,
}: UseMobileEditorParams) {
  const [form, setForm] = useState<"task" | "note" | "text" | "link" | null>(null);
  const [editing, setEditing] = useState<CloudRecord | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [taskDraft, setTaskDraft] = useState({ date: "", time: "", reminder: false, recurrence: null as Recurrence | null, projectId: "", reminderLead: 0, reminderDaily: false, reminderTime: null as string | null });
  const { date, time, reminder, recurrence, projectId, reminderLead, reminderDaily, reminderTime } = taskDraft;
  const patchTask = <K extends keyof typeof taskDraft>(k: K, v: (typeof taskDraft)[K]) => setTaskDraft(d => ({ ...d, [k]: v }));
  const setDate = (v: string) => patchTask("date", v), setTime = (v: string) => patchTask("time", v), setReminder = (v: boolean) => patchTask("reminder", v);
  const setRecurrence = (v: Recurrence | null) => patchTask("recurrence", v), setProjectId = (v: string) => patchTask("projectId", v);
  const setReminderLead = (v: number) => patchTask("reminderLead", v), setReminderDaily = (v: boolean) => patchTask("reminderDaily", v), setReminderTime = (v: string | null) => patchTask("reminderTime", v);
  const [subscriptionDraft, setSubscriptionDraft] = useState<Subscription | null>(null);
  const [undo, setUndo] = useState<{ row: CloudRecord; expires: number } | null>(null);
  const [notificationTask, setNotificationTask] = useState(() => new URLSearchParams(location.hash.slice(1)).get("task"));
  const scratchSync = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(scratchSync.current), []);
  const formRequestId = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), Math.max(0, undo.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [undo]);

  function openForm(kind: NonNullable<typeof form>, row: CloudRecord | null = null) {
    const task = row?.kind === "tasks" ? (row.data as PhoneTask) : null;
    setTaskDraft({
      projectId: (row?.data as PhoneNote | PhoneTask | undefined)?.projectId ?? "",
      reminderLead: task?.reminderLeadMinutes ?? 0,
      reminderDaily: task?.reminderDaily ?? false,
      reminderTime: task?.reminderTime ?? null,
      date: task?.dueDate ?? "",
      time: task?.dueTime ?? "",
      reminder: task?.reminder ?? false,
      recurrence: task?.recurrence ?? null,
    });
    setError("");
    formRequestId.current = crypto.randomUUID();
    setForm(kind);
    setEditing(row);
    setTitle(row?.kind === "notes" ? (row.data as PhoneNote).title : task?.text ?? "");
    setContent(row?.kind === "notes" ? (row.data as PhoneNote).content : "");
  }

  useEffect(() => {
    const taskId = notificationTask;
    if (!taskId || !ready) return;
    const row = state.records.find((item) => item.kind === "tasks" && item.id === taskId && !item.deleted);
    if (row) {
      setPage("today");
      openForm("task", row);
      history.replaceState(null, "", location.pathname);
      setNotificationTask(null);
    }
  }, [ready, state.records, notificationTask]);

  async function saveMutation(mutation: Mutation) {
    if (lockedRef.current) throw new Error("Eşitleme sürüyor. Biraz sonra deneyin.");
    if (form && editing && mutation.kind === editing.kind && mutation.id === editing.id) {
      const latest = stateRef.current.records.find((r) => r.kind === editing.kind && r.id === editing.id);
      if (!latest || latest.deleted || latest.version !== editing.version) {
        throw new Error("Kayıt başka bir cihazda değişti. Taslağın burada; güncel kaydı yeniden açıp kontrol et.");
      }
    }
    lockedRef.current = true;
    let next: MobileState;
    try {
      next = enqueue(stateRef.current, mutation);
      await commit(next);
    } finally {
      lockedRef.current = false;
    }
    if (mutation.kind === "scratches") {
      // Save locally first and group rapid edits before taking the sync lock.
      window.clearTimeout(scratchSync.current);
      scratchSync.current = window.setTimeout(() => void refresh(undefined, true), mutation.deleted ? 6200 : 1200);
      return;
    }
    setNotice(navigator.onLine ? "Kaydedildi; eşitleniyor…" : "Çevrimdışı — bağlantı gelince eşitlenecek.");
    void refresh(next);
  }

  function closeForm() {
    if (busy || sendingRef.current) return;
    const previous = editing?.data as PhoneNote | undefined;
    if (
      form === "note" &&
      (title !== (previous?.title ?? "") || content !== (previous?.content ?? "")) &&
      !confirm("Kaydedilmemiş değişikliklerden vazgeçilsin mi? Kaydet düğmesiyle kaydedebilirsin.")
    ) {
      return;
    }
    if (form && !["note", "task"].includes(form) && content.trim() && !confirm("Gönderilmemiş içerikten vazgeçilsin mi?")) {
      return;
    }
    setForm(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sendingRef.current || busy) return;
    sendingRef.current = true;
    const isSend = form !== "task" && form !== "note";
    let sent = false;
    if (isSend) setBusy(true);
    setError("");
    try {
      if (form === "task") {
        const taskData = buildTaskMutationData({
          editing,
          title,
          date,
          time,
          reminder,
          reminderLead,
          reminderDaily,
          reminderTime,
          projectId,
          recurrence,
        });
        await saveMutation({
          mutationId: crypto.randomUUID(),
          kind: "tasks",
          id: editing?.id ?? crypto.randomUUID(),
          baseVersion: editing?.version ?? 0,
          deleted: false,
          data: taskData,
        });
      } else if (form === "note") {
        await saveMutation({
          mutationId: crypto.randomUUID(),
          kind: "notes",
          id: editing?.id ?? crypto.randomUUID(),
          baseVersion: editing?.version ?? 0,
          deleted: false,
          data: {
            ...productMetadata((editing?.data as Record<string, unknown>) ?? {}),
            projectId: projectId || null,
            title: title.trim() || content.trim().slice(0, 60),
            content: content.trim(),
            ...((editing?.data as PhoneNote | undefined)?.attachments
              ? { attachments: (editing!.data as PhoneNote).attachments }
              : {}),
            updatedAt: Date.now(),
          },
        });
      } else {
        if (!navigator.onLine) throw new Error("Bu gönderi için internet gerekir. Metniniz burada korunuyor.");
        await api(
          stateRef.current,
          "inbox",
          json({ id: formRequestId.current, kind: form, title: title.trim() || content.slice(0, 60), content: content.trim() })
        );
        sent = true;
        setNotice("Gönderildi.");
      }
      setForm(null);
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kaydedilemedi.");
    } finally {
      sendingRef.current = false;
      if (isSend) {
        setBusy(false);
        if (sent) void refresh(undefined, true);
      }
    }
  }

  async function complete(row: CloudRecord, finishSeries = false) {
    const task = row.data as PhoneTask;
    const isCompleted = isOccurrenceCompleted(task);
    const nextData = finishSeries
      ? finishRecurringSeries(task)
      : isCompleted
        ? uncompleteOccurrence(task)
        : completeOccurrence(task);
    try {
      await saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "tasks",
        id: row.id,
        baseVersion: row.version,
        deleted: false,
        data: nextData,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Görev kaydedilemedi.");
    }
  }

  async function snooze(row: CloudRecord, minutes: number) {
    try {
      await saveMutation({
        mutationId: crypto.randomUUID(),
        kind: "tasks",
        id: row.id,
        baseVersion: row.version,
        deleted: false,
        data: buildSnoozedTaskData(row.data as PhoneTask, minutes),
      });
    } catch {
      setError("Hatırlatma ertelenemedi.");
    }
  }

  async function reorderNote(id: string, direction: number) {
    const current = stateRef.current;
    const rawNotes = current.records.filter((r) => r.kind === "notes" && !r.deleted && r.data);
    const sorted = applyNoteOrderToList(rawNotes, current.noteOrder);
    const ordered = moveBy(sorted, id, direction).map((row) => row.id);
    const now = Date.now();
    const isDevPreview = import.meta.env.DEV && isDevPreviewEnabled();
    try {
      const latest = !isDevPreview && current.token ? await readState() : current;
      const next: MobileState = {
        ...latest,
        noteOrder: ordered,
        noteOrderUpdatedAt: now,
        noteOrderPending: !isDevPreview && Boolean(latest.token),
      };
      await commit(next);
      if (next.token && !isDevPreview) {
        pushMobileNoteOrder(next, ordered, now, commit);
      }
    } catch {
      setError("Not sırası kaydedilemedi.");
    }
  }

  return {
    form,
    setForm,
    editing,
    title,
    setTitle,
    content,
    setContent,
    date,
    setDate,
    time,
    setTime,
    reminder,
    setReminder,
    recurrence,
    setRecurrence,
    subscriptionDraft,
    setSubscriptionDraft,
    reminderLead,
    setReminderLead,
    reminderDaily,
    setReminderDaily,
    reminderTime,
    setReminderTime,
    undo,
    setUndo,
    setNotificationTask,
    formRequestId,
    openForm,
    closeForm,
    saveMutation,
    submit,
    complete,
    snooze,
    reorderNote,
  };
}
