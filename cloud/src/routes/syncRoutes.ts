import { mergeStudyReminders, mergeNotificationSettings, validStudyReminders, matchFields } from "../../../shared/reminderSync";
import {saveDesktopUsage} from "../aiUsage";
import { validNoteOrder, type NoteOrderState } from "../../../shared/noteOrder";
import { exact, id, object, text, validMutation } from "../../../shared/phone";
import { DESKTOP_ONLINE_THRESHOLD_MS, owner, rate, type RouteContext } from "../http";
import { hasEncryptedGeminiKey } from "../mobileAi";
import { sendNotification } from "../reminders";
import { ApiError, hash, jsonBody, pushEndpoint, randomPairingCode, reply } from "../security";
import { ensureSyncTables, mutate } from "../sync";
import { recordView, type Actor, type RecordRow } from "../types";

function parseJsonSafe<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function tableNameForKind(kind: string): string {
  switch (kind) {
    case "scratches":
      return "scratches";
    case "pomodoroLogs":
      return "pomodoro_logs";
    case "mediaItems":
      return "media_items";
    case "studyAttendance":
      return "study_attendance";
    case "prayerLogs":
      return "prayer_logs";
    case "studyPrograms":
      return "study_programs";
    case "subscriptions":
      return "subscriptions";
    default:
      return "records";
  }
}

export async function handleSyncRoutes(ctx: RouteContext, actor: Actor): Promise<Response | null> {
  const { request, url, path, now, env } = ctx;

  if (path === "/api/status" && request.method === "GET") {
    let pc: {
      last_seen: number;
      prayer_config?: string | null;
      study_reminders?: string | null;
      notification_preferences?: string | null;
      note_order?: string | null;
    } | null = null;
    try {
      pc = await env.DB.prepare(
        "SELECT last_seen, prayer_config, study_reminders, notification_preferences, note_order FROM desktop_state WHERE id=1",
      ).first();
    } catch {
      try {
        pc = await env.DB.prepare(
          "SELECT last_seen, prayer_config, study_reminders, notification_preferences FROM desktop_state WHERE id=1",
        ).first();
      } catch {
        try {
          pc = await env.DB.prepare("SELECT last_seen, prayer_config, study_reminders FROM desktop_state WHERE id=1").first();
        } catch {
          pc = await env.DB.prepare("SELECT last_seen, prayer_config FROM desktop_state WHERE id=1").first();
        }
      }
    }
    const notification = actor.owner
      ? null
      : await env.DB.prepare("SELECT active FROM push_subscriptions WHERE device_id=?").bind(actor.id).first<{ active: number }>();
    let cloudAiUsage = null;
    try {
      const usageRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key='ai_cloud_usage'").first<{ value: string }>();
      cloudAiUsage = parseJsonSafe(usageRow?.value);
    } catch {}
    const aiConfigured = await hasEncryptedGeminiKey(env);
    return reply({
      online: now - (pc?.last_seen ?? 0) < DESKTOP_ONLINE_THRESHOLD_MS,
      notifications: !!notification?.active,
      vapidPublicKey: env.VAPID_PUBLIC_KEY ?? "",
      prayerConfig: parseJsonSafe(pc?.prayer_config),
      studyReminders: parseJsonSafe(pc?.study_reminders),
      notificationPreferences: parseJsonSafe(pc?.notification_preferences),
      noteOrder: parseJsonSafe<NoteOrderState>(pc?.note_order),
      cloudAiUsage,
      aiConfigured,
      now,
    });
  }

  if (path === "/api/pair" && request.method === "POST") {
    owner(actor);
    const code = randomPairingCode();
    await env.DB.prepare("INSERT INTO pairing_codes(hash,expires_at) VALUES(?,?)").bind(await hash(code), now + 300000).run();
    return reply({ url: `${url.origin}/#pair=${code}`, code, expiresAt: now + 300000 });
  }

  if (path === "/api/devices" && request.method === "GET") {
    owner(actor);
    return reply({
      devices: (
        await env.DB.prepare(
          "SELECT d.id,d.name,d.last_seen AS lastSeen,p.active AS notifications FROM devices d LEFT JOIN push_subscriptions p ON p.device_id=d.id WHERE d.revoked_at IS NULL ORDER BY d.created_at",
        ).all()
      ).results,
    });
  }

  if (path === "/api/revoke" && request.method === "POST") {
    const body = await jsonBody(request);
    if (!object(body) || !exact(body, ["deviceId"]) || !id(body.deviceId) || (!actor.owner && body.deviceId !== actor.id)) {
      throw new ApiError(400, "Cihaz bilgisi geçersiz.");
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE devices SET revoked_at=? WHERE id=?").bind(now, body.deviceId),
      env.DB.prepare("DELETE FROM push_subscriptions WHERE device_id=?").bind(body.deviceId),
    ]);
    return reply({ ok: true });
  }

  if (path === "/api/me" && request.method === "GET") {
    if (actor.owner) return reply({ name: "ACKDeck" });
    return reply(await env.DB.prepare("SELECT name,id FROM devices WHERE id=?").bind(actor.id).first());
  }

  if (path === "/api/me" && request.method === "POST") {
    const body = await jsonBody(request);
    if (actor.owner || !object(body) || !exact(body, ["name"]) || !text(body.name, 80, true)) {
      throw new ApiError(400, "Cihaz adı geçersiz.");
    }
    await env.DB.prepare("UPDATE devices SET name=? WHERE id=?").bind(body.name, actor.id).run();
    return reply({ ok: true });
  }

  if (path === "/api/push" && request.method === "POST") {
    if (actor.owner) throw new ApiError(403, "Bildirimler telefondan açılır.");
    const body = await jsonBody(request);
    if (
      !object(body) ||
      !exact(body, ["endpoint", "expirationTime", "keys"]) ||
      !text(body.endpoint, 4096, true) ||
      !pushEndpoint(body.endpoint) ||
      !object(body.keys) ||
      !exact(body.keys, ["p256dh", "auth"]) ||
      !text(body.keys.p256dh, 150, true) ||
      !/^[\w-]{87}$/.test(body.keys.p256dh) ||
      !text(body.keys.auth, 40, true) ||
      !/^[\w-]{22}$/.test(body.keys.auth) ||
      (body.expirationTime !== null && typeof body.expirationTime !== "number")
    ) {
      throw new ApiError(400, "Bildirim aboneliği geçersiz.");
    }
    await env.DB.prepare(
      "INSERT INTO push_subscriptions(device_id,subscription,active,updated_at) VALUES(?,?,1,?) ON CONFLICT(device_id) DO UPDATE SET subscription=excluded.subscription,active=1,updated_at=excluded.updated_at",
    )
      .bind(actor.id, JSON.stringify(body), now)
      .run();
    return reply({ ok: true });
  }

  if (path === "/api/push" && request.method === "DELETE") {
    if (actor.owner) throw new ApiError(403, "Bildirimler telefondan kapatılır.");
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE device_id=?").bind(actor.id).run();
    return reply({ ok: true });
  }

  if (["/api/push/test", "/api/push/test-device"].includes(path) && request.method === "POST") {
    let target = actor.id;
    if (path.endsWith("test-device")) {
      owner(actor);
      const body = await jsonBody(request);
      if (!object(body) || !exact(body, ["deviceId"]) || !id(body.deviceId)) {
        throw new ApiError(400, "Cihaz bilgisi geçersiz.");
      }
      target = body.deviceId;
    } else if (actor.owner) {
      throw new ApiError(403, "Test telefondan başlatılır.");
    }
    await rate(env, `push-test:${target}`, 2, 60);
    const sub = await env.DB.prepare(
      "SELECT p.subscription FROM push_subscriptions p JOIN devices d ON d.id=p.device_id WHERE p.device_id=? AND p.active=1 AND d.revoked_at IS NULL",
    )
      .bind(target)
      .first<{ subscription: string }>();
    if (!sub) {
      return reply({ error: "Push aboneliği bulunamadı. Bildirimleri Aç düğmesini kullanın.", code: "PUSH_SUBSCRIPTION_MISSING" }, 400);
    }
    const result = await sendNotification(env, sub.subscription, {
      title: "ACKDeck",
      body: "Telefon bildirimleri hazır.",
      url: "/",
      tag: crypto.randomUUID(),
    });
    if (!result.ok) {
      console.warn(JSON.stringify({ event: "push_rejected", status: result.status }));
      if ([404, 410].includes(result.status)) {
        await env.DB.prepare("UPDATE push_subscriptions SET active=0 WHERE device_id=?").bind(target).run();
        return reply(
          { error: "Bildirim aboneliğinin süresi dolmuş. Bildirimleri yeniden açın.", code: "PUSH_SUBSCRIPTION_EXPIRED" },
          410,
        );
      }
      return reply(
        { error: "Bildirim sunucuya gönderilemedi. Biraz sonra tekrar deneyin.", code: "PUSH_SERVICE_REJECTED" },
        502,
      );
    }
    return reply({ ok: true });
  }

  if (path === "/api/sync" && request.method === "GET") {
    await ensureSyncTables(env);
    const cursor = Number(url.searchParams.get("cursor") ?? "0");
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new ApiError(400, "Eşitleme bilgisi geçersiz.");
    const changes = await env.DB.prepare("SELECT seq,kind,record_id FROM changes WHERE seq>? ORDER BY seq LIMIT 40")
      .bind(cursor)
      .all<{ seq: number; kind: string; record_id: string }>();
    const unique = new Map(changes.results.filter(change => change.kind !== "projects").map((change) => [`${change.kind}:${change.record_id}`, change]));
    const records = await Promise.all(
      [...unique.values()].map((change) =>
        env.DB.prepare(`SELECT * FROM ${tableNameForKind(change.kind)} WHERE kind=? AND id=?`)
          .bind(change.kind, change.record_id)
          .first<RecordRow>(),
      ),
    );
    const allViews = records.filter((row): row is RecordRow => !!row).map(recordView);
    // Installed 1.0 clients have an exact task/note schema. Keep their original
    // records usable until the user opens the 1.1 desktop/PWA; never flatten a
    // recurring series into a one-shot task or return an unknown record kind.
    const schema = request.headers.get("X-ACKDeck-Schema");
    const views = schema === "8" ? allViews : allViews.filter(row =>
      row.kind !== "scratches" || (schema === "7" && !(row.data && "photo" in row.data))
    ).map(row => {
      if (row.kind !== "scratches" || !row.data) return row;
      const { id, text, updatedAt } = row.data as import("../../../shared/phone").Scratch;
      return { ...row, data: { id, text, updatedAt } };
    });
    const stripped = views
      .filter(
        (row) =>
          row.kind !== "projects" &&
          row.kind !== "studyPrograms" &&
          row.kind !== "prayerLogs" &&
          row.kind !== "mediaItems" &&
          row.kind !== "studyAttendance" &&
          row.kind !== "pomodoroLogs",
      )
      .map((row) => {
        if (row.deleted || row.kind === "subscriptions") return row;
        const { projectId: _project, workspaceId: _space, sourceInboxId: _source, checklist: _checklist, reminderLeadMinutes: _lead, reminderDaily: _daily, reminderTime: _rtime, attachments: _attachments, ...data } =
          row.data;
        return { ...row, data };
      });
    const compatible =
      schema === "8" || schema === "7" || schema === "6"
        ? views
        : schema === "5"
          ? views.filter((row) => row.kind !== "pomodoroLogs")
          : schema === "4"
            ? views.filter((row) => row.kind !== "mediaItems" && row.kind !== "studyAttendance" && row.kind !== "pomodoroLogs")
            : schema === "3"
              ? views.filter(
                  (row) =>
                    row.kind !== "studyPrograms" &&
                    row.kind !== "prayerLogs" &&
                    row.kind !== "mediaItems" &&
                    row.kind !== "studyAttendance" &&
                    row.kind !== "pomodoroLogs",
                )
              : schema === "2"
                ? stripped
                : stripped
                    .filter((row) => row.kind !== "subscriptions" && (row.deleted || row.kind !== "tasks" || !row.data?.recurrence))
                    .map((row) => {
                      if (row.kind !== "tasks" || row.deleted) return row;
                      const { recurrence: _rule, occurrenceAt: _occurrence, lastCompletedAt: _completed, snoozedUntil: _snooze, ...data } =
                        row.data;
                      return { ...row, data };
                    });
    return reply({ records: compatible, cursor: changes.results.at(-1)?.seq ?? cursor, more: changes.results.length === 40 });
  }

  if (path === "/api/scratch-photos" && request.method === "POST") {
    const body = await jsonBody(request, 1_500_000);
    if (!object(body) || !exact(body, ["mutation", "photo"]) || !validMutation(body.mutation)
        || body.mutation.kind !== "scratches" || body.mutation.baseVersion !== 0
        || !body.mutation.data || !("photo" in body.mutation.data) || !body.mutation.data.photo
        || typeof body.photo !== "string" || body.photo.length > 1_400_000
        || !body.photo.startsWith("/9j/") || !/^[a-zA-Z0-9+/]+={0,2}$/.test(body.photo)
        || body.photo.length % 4 || !atob(body.photo).endsWith("\xff\xd9")) {
      throw new ApiError(400, "Fotoğraf veya mesaj geçersiz.");
    }
    return reply(await mutate(env, actor, body.mutation, "8", body.photo));
  }

  const photoId = path.match(/^\/api\/scratch-photos\/([\w.-]{1,128})$/)?.[1];
  if (photoId && request.method === "GET") {
    await ensureSyncTables(env);
    const row = await env.DB.prepare(
      "SELECT p.jpeg FROM scratch_photos p JOIN scratches s ON s.id=p.id WHERE p.id=? AND s.deleted=0 AND json_extract(s.data,'$.photo')=1"
    ).bind(photoId).first<{jpeg:string}>();
    if (!row) throw new ApiError(404, "Fotoğraf bulunamadı.");
    return reply({photo: row.jpeg});
  }

  if (path === "/api/mutations" && request.method === "POST") {
    const schemaHeader = request.headers.get("X-ACKDeck-Schema");
    const result = await mutate(env, actor, await jsonBody(request), schemaHeader ?? "1");
    if (!["3", "4", "5", "6", "7", "8"].includes(schemaHeader ?? "") && result.record?.data && ["tasks", "notes"].includes(result.record.kind)) {
      const { projectId: _p, workspaceId: _w, sourceInboxId: _s, checklist: _c, reminderLeadMinutes: _r, reminderDaily: _rd, reminderTime: _rt, attachments: _a, ...data } =
        result.record.data as Record<string, unknown>;
      return reply({ ...result, record: { ...result.record, data } });
    }
    return reply(result);
  }

  if (path === "/api/heartbeat" && request.method === "POST") {
    owner(actor);
    const body = await jsonBody(request).catch(() => null);
    if (body && typeof body === "object" && (body as Record<string, unknown>).offline === true) {
      await env.DB.prepare("UPDATE desktop_state SET last_seen=0 WHERE id=1").run();
      return reply({ ok: true });
    }
    if (body && typeof body==="object" && "desktopUsage" in body) await saveDesktopUsage(env,body.desktopUsage);
    const hasPrayer = body && typeof body === "object" && "prayerConfig" in body && (body as any).prayerConfig;
    const hasStudy = body && typeof body === "object" && "studyReminders" in body && Array.isArray((body as any).studyReminders);
    const hasNotif = body && typeof body === "object" && "notificationPreferences" in body && (body as any).notificationPreferences;
    const hasNoteOrder = body && typeof body === "object" && "noteOrder" in body && validNoteOrder((body as any).noteOrder);

    let effectivePrayerObj: Record<string, unknown> | null = null;
    let effectiveNoteOrder: NoteOrderState | null = null;
    try {
      const existingRow = await env.DB.prepare("SELECT prayer_config, note_order FROM desktop_state WHERE id=1").first<{
        prayer_config?: string | null;
        note_order?: string | null;
      }>();
      const parsed = parseJsonSafe<Record<string, unknown>>(existingRow?.prayer_config);
      if (parsed && typeof parsed === "object") effectivePrayerObj = parsed;
      const parsedOrder = parseJsonSafe<NoteOrderState>(existingRow?.note_order);
      if (validNoteOrder(parsedOrder)) effectiveNoteOrder = parsedOrder;
    } catch {
      try {
        const existingRow = await env.DB.prepare("SELECT prayer_config FROM desktop_state WHERE id=1").first<{
          prayer_config?: string | null;
        }>();
        const parsed = parseJsonSafe<Record<string, unknown>>(existingRow?.prayer_config);
        if (parsed && typeof parsed === "object") effectivePrayerObj = parsed;
      } catch {}
    }

    let noteOrderToWrite: string | null = null;
    if (hasNoteOrder) {
      const incomingOrder = (body as { noteOrder: NoteOrderState }).noteOrder;
      const storedOrderTs = effectiveNoteOrder?.updatedAt ?? 0;
      const incomingOrderTs = incomingOrder.updatedAt;
      if (storedOrderTs > incomingOrderTs) {
        noteOrderToWrite = null;
      } else if (
        effectiveNoteOrder &&
        storedOrderTs === incomingOrderTs &&
        JSON.stringify(effectiveNoteOrder.ids) === JSON.stringify(incomingOrder.ids)
      ) {
        noteOrderToWrite = null;
      } else {
        effectiveNoteOrder = { ids: incomingOrder.ids, updatedAt: incomingOrderTs || now };
        noteOrderToWrite = JSON.stringify(effectiveNoteOrder);
      }
    }

    let prayerConfigToWrite: string | null = null;
    if (hasPrayer && typeof (body as any).prayerConfig === "object") {
      const incoming = (body as any).prayerConfig as Record<string, unknown>;
      const storedTs = typeof effectivePrayerObj?.updatedAt === "number" ? effectivePrayerObj.updatedAt : 0;
      const incomingTs = typeof incoming.updatedAt === "number" ? incoming.updatedAt : 0;
      if (storedTs > incomingTs) {
        // Cloud (ör. mobil) daha yeni: masaüstünün eski ayarıyla üzerine yazma
        prayerConfigToWrite = null;
      } else {
        effectivePrayerObj = { ...incoming, updatedAt: incomingTs || now };
        prayerConfigToWrite = JSON.stringify(effectivePrayerObj);
      }
    }

    if (prayerConfigToWrite) {
      await env.DB.prepare("UPDATE desktop_state SET last_seen=?, prayer_config=? WHERE id=1").bind(now, prayerConfigToWrite).run();
    } else {
      await env.DB.prepare("UPDATE desktop_state SET last_seen=? WHERE id=1").bind(now).run();
    }
    const preferences = object(body) ? body : {};
    const base = object(preferences.preferenceBase) ? preferences.preferenceBase : {};
    let effectiveStudy: unknown;
    let effectiveNotif: unknown;
    // Compare the exact D1 values before writing. A simultaneous phone edit wins.
    for (let attempt = 0; attempt < 3; attempt++) {
      const readPreferences = () => env.DB.prepare("SELECT study_reminders, notification_preferences FROM desktop_state WHERE id=1")
        .first<{ study_reminders: string | null; notification_preferences: string | null }>();
      const stored = await readPreferences().catch(async error => {
        if (!String(error).includes("no such column: notification_preferences")) throw error;
        await ensureSyncTables(env);
        return readPreferences();
      });
      if (!stored) break;
      const study = parseJsonSafe(stored.study_reminders);
      const notif = parseJsonSafe(stored.notification_preferences);
      effectiveStudy = study;
      effectiveNotif = notif;
      if (hasStudy && validStudyReminders(preferences.studyReminders)) {
        const merged = validStudyReminders(study)
          ? mergeStudyReminders(preferences.studyReminders, study, base.studyReminders)
          : preferences.studyReminders;
        if (merged.length > 200) throw new ApiError(409, "Ders hatırlatma sınırı aşıldı.");
        if (JSON.stringify(merged) !== stored.study_reminders) {
          const result = await env.DB.prepare("UPDATE desktop_state SET study_reminders=? WHERE id=1 AND study_reminders IS ?")
            .bind(JSON.stringify(merged), stored.study_reminders ?? null).run();
          if (result.meta?.changes === 0) {
            if (attempt === 2) throw new ApiError(409, "Tercihler değişti. Eşitlemeyi tekrar deneyin.");
            continue;
          }
          effectiveStudy = merged;
        }
      }
      if (hasNotif && object(preferences.notificationPreferences)) {
        const merged = mergeNotificationSettings(preferences.notificationPreferences, object(notif) ? notif : {}, base.notificationPreferences);
        if (JSON.stringify(merged) !== stored.notification_preferences) {
          const result = await env.DB.prepare("UPDATE desktop_state SET notification_preferences=? WHERE id=1 AND notification_preferences IS ?")
            .bind(JSON.stringify(merged), stored.notification_preferences ?? null).run();
          if (result.meta?.changes === 0) {
            if (attempt === 2) throw new ApiError(409, "Tercihler değişti. Eşitlemeyi tekrar deneyin.");
            continue;
          }
          effectiveNotif = merged;
        }
      }
      break;
    }
    if (noteOrderToWrite) {
      try {
        await env.DB.prepare("UPDATE desktop_state SET note_order=? WHERE id=1").bind(noteOrderToWrite).run();
      } catch {
        try {
          await ensureSyncTables(env);
          await env.DB.prepare("UPDATE desktop_state SET note_order=? WHERE id=1").bind(noteOrderToWrite).run();
        } catch {}
      }
    }
    let cloudAiUsage = null;
    try {
      const usageRow = await env.DB.prepare("SELECT value FROM app_settings WHERE key='ai_cloud_usage'").first<{ value: string }>();
      cloudAiUsage = parseJsonSafe(usageRow?.value);
    } catch {}
    return reply({
      ok: true,
      cloudAiUsage,
      studyReminders: effectiveStudy, notificationPreferences: effectiveNotif,
      ...(effectivePrayerObj ? { prayerConfig: effectivePrayerObj } : {}),
      ...(effectiveNoteOrder ? { noteOrder: effectiveNoteOrder } : {}),
    });
  }

  if (path === "/api/study-reminders" && request.method === "POST") {
    const body = await jsonBody(request);
    if (!object(body) || !exact(body, ["studyReminders"]) || !Array.isArray(body.studyReminders) || body.studyReminders.length > 200) {
      throw new ApiError(400, "Ders hatırlatma ayarları geçersiz.");
    }
    const valid = validStudyReminders(body.studyReminders);
    if (!valid) throw new ApiError(400, "Ders hatırlatma ayarları geçersiz.");
    await env.DB.prepare("UPDATE desktop_state SET study_reminders=? WHERE id=1").bind(JSON.stringify(body.studyReminders)).run();
    return reply({ ok: true });
  }

  if (path === "/api/prayer-config" && request.method === "POST") {
    const body = await jsonBody(request);
    if (
      !object(body) ||
      !exact(body, ["prayerConfig"]) ||
      !object(body.prayerConfig) ||
      typeof body.prayerConfig.city !== "string" ||
      typeof body.prayerConfig.latitude !== "number" ||
      typeof body.prayerConfig.longitude !== "number"
    ) {
      throw new ApiError(400, "Namaz ayarları geçersiz.");
    }
    const nextPrayerConfig = {
      ...body.prayerConfig,
      updatedAt: typeof body.prayerConfig.updatedAt === "number" ? body.prayerConfig.updatedAt : Date.now(),
    };
    await env.DB.prepare("UPDATE desktop_state SET prayer_config=? WHERE id=1").bind(JSON.stringify(nextPrayerConfig)).run();
    return reply({ ok: true });
  }

  if (path === "/api/note-order" && request.method === "POST") {
    const body = await jsonBody(request);
    if (!object(body) || !exact(body, ["noteOrder"]) || !validNoteOrder(body.noteOrder)) {
      throw new ApiError(400, "Not sırası geçersiz.");
    }
    let existing: NoteOrderState | null = null;
    try {
      const row = await env.DB.prepare("SELECT note_order FROM desktop_state WHERE id=1").first<{
        note_order?: string | null;
      }>();
      const parsed = parseJsonSafe<NoteOrderState>(row?.note_order);
      if (validNoteOrder(parsed)) existing = parsed;
    } catch {
      await ensureSyncTables(env);
    }
    const incoming = body.noteOrder;
    const storedTs = existing?.updatedAt ?? 0;
    if (storedTs > incoming.updatedAt && existing) {
      return reply({ ok: true, noteOrder: existing });
    }
    const nextOrder: NoteOrderState = { ids: incoming.ids, updatedAt: incoming.updatedAt || now };
    try {
      await env.DB.prepare("UPDATE desktop_state SET note_order=? WHERE id=1").bind(JSON.stringify(nextOrder)).run();
    } catch {
      await ensureSyncTables(env);
      await env.DB.prepare("UPDATE desktop_state SET note_order=? WHERE id=1").bind(JSON.stringify(nextOrder)).run();
    }
    return reply({ ok: true, noteOrder: nextOrder });
  }

  if (path === "/api/match-preferences" && request.method === "POST") {
    const body = await jsonBody(request);
    if (!object(body)) throw new ApiError(400, "Maç bildirim tercihleri geçersiz.");
    const allowedKeys: readonly string[] = matchFields;
    if (!Object.keys(body).every((k) => allowedKeys.includes(k))) throw new ApiError(400, "Geçersiz tercih alanı.");
    if (body.mobileMatches !== undefined && typeof body.mobileMatches !== "boolean") throw new ApiError(400, "Geçersiz değer.");
    if (body.matchTeamGalatasaray !== undefined && typeof body.matchTeamGalatasaray !== "boolean") throw new ApiError(400, "Geçersiz değer.");
    if (body.matchTeamTurkey !== undefined && typeof body.matchTeamTurkey !== "boolean") throw new ApiError(400, "Geçersiz değer.");
    if (body.matchTeamF1 !== undefined && typeof body.matchTeamF1 !== "boolean") throw new ApiError(400, "Geçersiz değer.");
    if (body.matchLeadMinutes !== undefined && (typeof body.matchLeadMinutes !== "number" || ![15, 30, 60].includes(body.matchLeadMinutes))) {
      throw new ApiError(400, "Geçersiz erken uyarı süresi.");
    }
    const cur = await env.DB.prepare("SELECT notification_preferences FROM desktop_state WHERE id=1")
      .first<{ notification_preferences?: string | null }>()
      .catch(() => null);
    const existing = parseJsonSafe<Record<string, unknown>>(cur?.notification_preferences) ?? {};
    const merged = { ...existing, ...body };
    await env.DB.prepare("UPDATE desktop_state SET notification_preferences=? WHERE id=1").bind(JSON.stringify(merged)).run();
    return reply({ ok: true, notificationPreferences: merged });
  }

  return null;
}
