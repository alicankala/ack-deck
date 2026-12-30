import { subscriptionReminder, type Subscription } from "../../shared/subscriptions";
import { computeNextTaskReminder } from "../../shared/taskReminders";
import type { PhoneTask } from "../../shared/phone";
import { validMutation, type Mutation } from "../../shared/phone";
import { ApiError, hash } from "./security";
import { recordView, type Env, type Actor, type RecordRow } from "./types";
let syncedTablesEnsured = false;
export async function ensureSyncTables(env: Env) {
  if (syncedTablesEnsured) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS prayer_logs (kind TEXT NOT NULL DEFAULT 'prayerLogs' CHECK(kind='prayerLogs'), id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(kind,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS media_items (kind TEXT NOT NULL DEFAULT 'mediaItems' CHECK(kind='mediaItems'), id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(kind,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS study_attendance (kind TEXT NOT NULL DEFAULT 'studyAttendance' CHECK(kind='studyAttendance'), id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(kind,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS scratch_photos (id TEXT PRIMARY KEY, jpeg TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS scratches (kind TEXT NOT NULL DEFAULT 'scratches' CHECK(kind='scratches'), id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(kind,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS pomodoro_logs (kind TEXT NOT NULL DEFAULT 'pomodoroLogs' CHECK(kind='pomodoroLogs'), id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT, deleted INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(kind,id))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS ai_secrets (id INTEGER PRIMARY KEY CHECK(id=1), iv TEXT NOT NULL, cipher TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS ai_threads (id TEXT PRIMARY KEY, title TEXT NOT NULL, model TEXT, messages_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)"),
  ]);
  try {
    await env.DB.prepare("ALTER TABLE desktop_state ADD COLUMN notification_preferences TEXT").run();
  } catch {}
  try {
    await env.DB.prepare("ALTER TABLE desktop_state ADD COLUMN note_order TEXT").run();
  } catch {}
  syncedTablesEnsured = true;
}
export async function mutate(env: Env, actor: Actor, input: unknown, schema = "3", photo?: string) {
  await ensureSyncTables(env);
  if (!validMutation(input)) throw new ApiError(400, "Kayıt bilgileri geçersiz.");
  if(input.kind==="subscriptions"&&!input.deleted&&(input.data as Subscription).id!==input.id)throw new ApiError(400,"Abonelik kimliği geçersiz.");
  if(input.kind==="studyPrograms"&&!input.deleted&&(input.data as {id:string}).id!==input.id)throw new ApiError(400,"Program kimliği geçersiz.");
  if(input.kind==="prayerLogs"&&!input.deleted&&(input.data as {id:string}).id!==input.id)throw new ApiError(400,"Namaz takip kimliği geçersiz.");
  if(input.kind==="mediaItems"&&!input.deleted&&(input.data as {id:string}).id!==input.id)throw new ApiError(400,"Koleksiyon kimliği geçersiz.");
  if(input.kind==="studyAttendance"&&!input.deleted&&(input.data as {id:string}).id!==input.id)throw new ApiError(400,"Ders katılım kimliği geçersiz.");
  if(input.kind==="pomodoroLogs"&&!input.deleted&&(input.data as {id:string}).id!==input.id)throw new ApiError(400,"Pomodoro geçmiş kimliği geçersiz.");
  const mutation: Mutation = {...input}, requestHash = await hash(JSON.stringify(photo ? {input, photo} : input));
  const prior = await env.DB.prepare("SELECT actor,request_hash,response FROM mutations WHERE id=?").bind(mutation.mutationId).first<{actor:string;request_hash:string;response:string}>();
  if (prior) { if (prior.actor !== actor.id || prior.request_hash !== requestHash) throw new ApiError(409, "İstek kimliği daha önce kullanılmış."); return JSON.parse(prior.response); }
  if(mutation.kind==="tasks"&&!mutation.deleted&&mutation.data&&!("recurrence" in mutation.data)&&mutation.baseVersion>0){
    const current=await env.DB.prepare("SELECT * FROM records WHERE kind='tasks' AND id=?").bind(mutation.id).first<RecordRow>();
    if(current?.data&&JSON.parse(current.data).recurrence)return {conflict:true,record:recordView(current)};
  }
  if(!["3","4","5","6","7","8"].includes(schema)&&!mutation.deleted&&["tasks","notes"].includes(mutation.kind)){const current=await env.DB.prepare("SELECT * FROM records WHERE kind=? AND id=?").bind(mutation.kind,mutation.id).first<RecordRow>();if(current?.data){const stored=JSON.parse(current.data),metadata=Object.fromEntries(Object.entries(stored).filter(([key])=>["projectId","workspaceId","sourceInboxId","checklist","reminderLeadMinutes","reminderDaily","reminderTime","attachments"].includes(key)));mutation.data={...mutation.data!,...metadata};}}
  if (mutation.kind === "scratches" && mutation.data && "photo" in mutation.data && !photo) {
    const saved = await env.DB.prepare("SELECT id FROM scratch_photos WHERE id=?").bind(mutation.id).first();
    if (!saved) throw new ApiError(400, "Fotoğraf eksik.");
  }
  const now = Date.now(), version = mutation.baseVersion + 1, data = mutation.data ? JSON.stringify(mutation.data) : null;
  if (mutation.kind === "projects") throw new ApiError(410, "Proje eşitlemesi kaldırıldı.");
  const table=mutation.kind==="scratches"?"scratches":mutation.kind==="pomodoroLogs"?"pomodoro_logs":mutation.kind==="mediaItems"?"media_items":mutation.kind==="studyAttendance"?"study_attendance":mutation.kind==="prayerLogs"?"prayer_logs":mutation.kind==="studyPrograms"?"study_programs":mutation.kind==="subscriptions"?"subscriptions":"records";
  const write = mutation.baseVersion === 0
    ? env.DB.prepare(`INSERT INTO ${table}(kind,id,version,data,deleted,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(kind,id) DO NOTHING`).bind(mutation.kind,mutation.id,version,data,Number(mutation.deleted),now)
    : env.DB.prepare(`UPDATE ${table} SET version=?,data=?,deleted=?,updated_at=? WHERE kind=? AND id=? AND version=?`).bind(version,data,Number(mutation.deleted),now,mutation.kind,mutation.id,mutation.baseVersion);
  // A guarded batch gives optimistic concurrency. No last-write-wins content loss.
  const change = env.DB.prepare("INSERT INTO changes(kind,record_id,version) SELECT ?,?,? WHERE changes()=1").bind(mutation.kind,mutation.id,version);
  const statements = [write, change];
  if (mutation.kind === "tasks" || mutation.kind === "subscriptions") {
    const task=mutation.kind==="tasks"?mutation.data as PhoneTask|null:null;
    const subscription=mutation.kind==="subscriptions"?mutation.data as Subscription|null:null;
    const payment=subscription?subscriptionReminder(subscription):null;
    const computedTask=task&&task.reminder&&!task.completed?computeNextTaskReminder(task,now,null,task.reminderDaily?15*60000:Number.MAX_SAFE_INTEGER):null;
    const active=!mutation.deleted&&(task?!!computedTask:!!payment);
    const occurrence=task?.occurrenceAt??task?.dueAt??payment?.paymentAt??0;
    const reminderId=mutation.kind==="subscriptions"?"subscription:"+mutation.id:mutation.id;
    const scheduledAt=computedTask?.at??payment?.at??0;
    const generation=task?.recurrence?mutation.id+":occ:"+occurrence+(task.snoozedUntil?":snooze:"+task.snoozedUntil:""):task?.reminderDaily&&computedTask?mutation.id+":daily:"+computedTask.at:subscription?reminderId+":occ:"+occurrence:mutation.id+":at:"+scheduledAt;
    statements.push(env.DB.prepare("INSERT INTO reminders(task_id,generation,due_at,timezone,active,kind,occurrence_at) SELECT ?,?,?,?,?,?,? WHERE changes()=1 ON CONFLICT(task_id) DO UPDATE SET generation=excluded.generation,due_at=excluded.due_at,timezone=excluded.timezone,active=excluded.active,kind=excluded.kind,occurrence_at=excluded.occurrence_at").bind(reminderId,generation,scheduledAt,task?.timezone??subscription?.timezone??"UTC",Number(active),mutation.kind,occurrence));
  }
  const response = { record: { kind: mutation.kind, id: mutation.id, version, data: mutation.data, deleted: mutation.deleted, updatedAt: now } };
  statements.push(env.DB.prepare("INSERT INTO mutations(id,actor,request_hash,response,created_at) SELECT ?,?,?,?,? WHERE changes()=1").bind(mutation.mutationId,actor.id,requestHash,JSON.stringify(response),now));
  // The guarded mutation and the photo commit together, including on retry.
  if (photo) {
    statements.push(env.DB.prepare("INSERT INTO scratch_photos(id,jpeg) SELECT ?,? WHERE changes()=1").bind(mutation.id, photo));
  }
  const results = await env.DB.batch(statements);
  if (!results[0].meta.changes) {
    const retry = await env.DB.prepare("SELECT actor,request_hash,response FROM mutations WHERE id=?").bind(mutation.mutationId).first<{actor:string;request_hash:string;response:string}>();
    if (retry?.actor === actor.id && retry.request_hash === requestHash) return JSON.parse(retry.response);
    const current = await env.DB.prepare(`SELECT * FROM ${table} WHERE kind=? AND id=?`).bind(mutation.kind,mutation.id).first<RecordRow>();
    return { conflict: true, record: current ? recordView(current) : null };
  }
  return response;
}
