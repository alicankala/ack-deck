export type SharedAiActionType =
  | "create_task"
  | "complete_task"
  | "delete_task"
  | "create_note"
  | "create_media_item"
  | "update_media_item"
  | "create_study_program"
  | "delete_study_program"
  | "set_prayer_status"
  | "set_study_attendance"
  | "create_subscription"
  | "batch";

export type SharedAiAction = {
  type: SharedAiActionType;
  [key: string]: unknown;
};

export type SharedAiActionBadge = {
  icon: string;
  label: string;
  tone: "accent" | "success" | "warning" | "danger";
};

const PRAYER_NAMES: Record<string, string> = {
  fajr: "Sabah",
  dhuhr: "Öğle",
  asr: "İkindi",
  maghrib: "Akşam",
  isha: "Yatsı",
};

const MEDIA_TYPES: Record<string, string> = {
  movie: "Film",
  series: "Dizi",
  book: "Kitap",
  game: "Oyun",
};

export function badgeForAiAction(type: string): SharedAiActionBadge {
  switch (type) {
    case "create_task":
    case "update_task":
    case "complete_task":
    case "create_tasks":
      return { icon: "✓", label: "Görev", tone: "accent" };
    case "delete_task":
    case "delete_note":
    case "delete_archive":
    case "delete_study_program":
    case "delete_subscription":
    case "delete_media_item":
      return { icon: "🗑", label: "Silme", tone: "danger" };
    case "create_note":
    case "update_note":
      return { icon: "📝", label: "Not", tone: "accent" };
    case "create_media_item":
    case "update_media_item":
      return { icon: "🎬", label: "Koleksiyon", tone: "accent" };
    case "create_study_program":
    case "update_study_program":
      return { icon: "📅", label: "Ders Programı", tone: "accent" };
    case "set_study_attendance":
      return { icon: "📚", label: "Ders Yoklaması", tone: "success" };
    case "set_prayer_status":
      return { icon: "🕌", label: "Namaz", tone: "success" };
    case "create_subscription":
    case "update_subscription":
    case "mark_subscription_paid":
      return { icon: "💳", label: "Abonelik", tone: "accent" };
    case "control_pomodoro":
      return { icon: "⏱", label: "Pomodoro", tone: "accent" };
    case "open_project":
    case "open_workspace":
    case "open_shortcut":
      return { icon: "↗", label: "Kısayol", tone: "accent" };
    case "start_speed_test":
      return { icon: "⚡", label: "Hız Testi", tone: "accent" };
    case "batch":
      return { icon: "✦", label: "Toplu İşlem", tone: "accent" };
    default:
      return { icon: "✦", label: "İşlem", tone: "accent" };
  }
}

export function formatSharedActionQuestion(action: SharedAiAction): string {
  switch (action.type) {
    case "create_task": {
      const text = String(action.text ?? "").trim();
      const parts = [action.dueDate, action.dueTime].filter(Boolean).join(" · ");
      return parts ? `"${text}" (${parts}) görev olarak eklensin mi?` : `"${text}" görev olarak eklensin mi?`;
    }
    case "complete_task":
      return `"${String(action.taskTitle ?? action.taskId ?? "Seçili görev")}" tamamlandı olarak işaretlensin mi?`;
    case "delete_task":
      return `"${String(action.taskTitle ?? action.taskId ?? "Seçili görev")}" görevi silinsin mi?`;
    case "create_note":
      return `"${String(action.title ?? "Yeni not")}" not olarak kaydedilsin mi?`;
    case "create_media_item": {
      const kind = MEDIA_TYPES[String(action.mediaType ?? "")] ?? "Kayıt";
      const year = action.year ? ` (${String(action.year)})` : "";
      return `"${String(action.title ?? "")}"${year} (${kind}) Koleksiyon'a eklensin mi?`;
    }
    case "update_media_item":
      return `"${String(action.title ?? action.mediaId ?? "Koleksiyon kaydı")}" güncellensin mi?`;
    case "create_study_program": {
      const sessions = Array.isArray(action.sessions) ? action.sessions.length : 0;
      return `"${String(action.name ?? "Ders Programı")}" (${sessions} ders bloğu) eklensin mi?`;
    }
    case "delete_study_program":
      return `"${String(action.name ?? action.programId ?? "Ders programı")}" silinsin mi?`;
    case "set_prayer_status": {
      const prayer = PRAYER_NAMES[String(action.prayer ?? "")] ?? String(action.prayer ?? "Namaz");
      const status =
        action.status === "prayed" ? "Kılındı" : action.status === "missed" ? "Kaza" : "İşaretsiz";
      return `${String(action.date ?? "Bugün")} · ${prayer} namazı "${status}" olarak işaretlensin mi?`;
    }
    case "set_study_attendance": {
      const status =
        action.status === "attended"
          ? "Çalışıldı"
          : action.status === "skipped"
            ? "Çalışılmadı"
            : "Bekliyor";
      return `${String(action.label ?? action.blockId ?? "Ders bloğu")} "${status}" olarak işaretlensin mi?`;
    }
    case "create_subscription":
      return `"${String(action.name ?? "Abonelik")}" (${String(action.amount ?? "")} ${String(action.currency ?? "TRY")}) aboneliklere eklensin mi?`;
    case "batch": {
      const list = Array.isArray(action.actions) ? (action.actions as SharedAiAction[]) : [];
      return `${list.length} işlem onaylandığında sırayla uygulansın mı?`;
    }
    default:
      return "Bu işlem uygulansın mı?";
  }
}

export const CLOUD_AI_TOOL_DECLARATIONS = [
  {
    name: "create_task",
    description: "Kullanıcı onayıyla yeni görev ekle.",
    parameters: {
      type: "OBJECT",
      properties: {
        text: { type: "STRING", description: "Görev başlığı" },
        dueDate: { type: "STRING", description: "YYYY-MM-DD (isteğe bağlı)" },
        dueTime: { type: "STRING", description: "HH:MM (isteğe bağlı)" },
        priority: { type: "STRING", enum: ["normal", "important"] },
        reminder: { type: "BOOLEAN" },
      },
      required: ["text"],
    },
  },
  {
    name: "complete_task",
    description: "Mevcut bir görevi tamamlandı olarak işaretle.",
    parameters: {
      type: "OBJECT",
      properties: {
        taskId: { type: "STRING", description: "Görevin tam id değeri" },
        taskTitle: { type: "STRING", description: "Görevin başlığı" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "delete_task",
    description: "Mevcut bir görevi sil.",
    parameters: {
      type: "OBJECT",
      properties: {
        taskId: { type: "STRING", description: "Görevin tam id değeri" },
        taskTitle: { type: "STRING", description: "Görevin başlığı" },
      },
      required: ["taskId"],
    },
  },
  {
    name: "create_note",
    description: "Kullanıcı onayıyla yeni not oluştur.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        content: { type: "STRING" },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "create_media_item",
    description: "Koleksiyon'a film, dizi, kitap veya oyun ekle.",
    parameters: {
      type: "OBJECT",
      properties: {
        mediaType: { type: "STRING", enum: ["movie", "series", "book", "game"] },
        title: { type: "STRING" },
        mediaStatus: { type: "STRING", enum: ["planned", "in_progress", "completed"] },
        rating: { type: "INTEGER", minimum: 1, maximum: 10 },
        year: { type: "STRING" },
        creator: { type: "STRING" },
        review: { type: "STRING" },
      },
      required: ["mediaType", "title"],
    },
  },
  {
    name: "update_media_item",
    description: "Koleksiyon'daki mevcut bir kaydın durumunu, puanını veya yorumunu güncelle.",
    parameters: {
      type: "OBJECT",
      properties: {
        mediaId: { type: "STRING" },
        title: { type: "STRING" },
        mediaStatus: { type: "STRING", enum: ["planned", "in_progress", "completed"] },
        rating: { type: "INTEGER", minimum: 1, maximum: 10 },
        review: { type: "STRING" },
      },
      required: ["mediaId"],
    },
  },
  {
    name: "create_study_program",
    description: "Haftalık ders programı oluştur.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        startDate: { type: "STRING", description: "YYYY-MM-DD" },
        endDate: { type: "STRING", description: "YYYY-MM-DD (isteğe bağlı)" },
        sessions: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              subject: { type: "STRING" },
              topic: { type: "STRING" },
              weekdays: { type: "ARRAY", items: { type: "INTEGER" } },
              time: { type: "STRING", description: "HH:MM" },
              minutes: { type: "INTEGER", minimum: 10, maximum: 240 },
            },
            required: ["subject", "weekdays", "time", "minutes"],
          },
        },
      },
      required: ["name", "sessions"],
    },
  },
  {
    name: "delete_study_program",
    description: "Mevcut bir ders programını sil.",
    parameters: {
      type: "OBJECT",
      properties: {
        programId: { type: "STRING" },
        name: { type: "STRING" },
      },
      required: ["programId"],
    },
  },
  {
    name: "set_prayer_status",
    description: "Belirli bir gün ve vakit için namaz durumunu işaretle.",
    parameters: {
      type: "OBJECT",
      properties: {
        date: { type: "STRING", description: "YYYY-MM-DD" },
        prayer: { type: "STRING", enum: ["fajr", "dhuhr", "asr", "maghrib", "isha"] },
        status: { type: "STRING", enum: ["prayed", "missed", "none"] },
      },
      required: ["date", "prayer", "status"],
    },
  },
  {
    name: "set_study_attendance",
    description: "Bu haftaki bir ders bloğunun çalışma durumunu işaretle.",
    parameters: {
      type: "OBJECT",
      properties: {
        blockId: { type: "STRING" },
        label: { type: "STRING" },
        status: { type: "STRING", enum: ["attended", "skipped", "pending"] },
      },
      required: ["blockId", "status"],
    },
  },
  {
    name: "create_subscription",
    description: "Yeni abonelik ekle.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        amount: { type: "NUMBER" },
        currency: { type: "STRING", enum: ["TRY", "USD", "EUR"] },
        cycle: { type: "STRING", enum: ["monthly", "yearly", "weekly"] },
        nextPayment: { type: "STRING", description: "YYYY-MM-DD" },
      },
      required: ["name", "amount", "currency", "cycle", "nextPayment"],
    },
  },
  {
    name: "plan_actions",
    description: "Birden fazla işlemi (en fazla 8) tek onay kartında topla.",
    parameters: {
      type: "OBJECT",
      properties: {
        actions: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              type: { type: "STRING" },
            },
            required: ["type"],
          },
        },
      },
      required: ["actions"],
    },
  },
] as const;

const ALLOWED_SHARED_TYPES = new Set<string>([
  "create_task",
  "complete_task",
  "delete_task",
  "create_note",
  "create_media_item",
  "update_media_item",
  "create_study_program",
  "delete_study_program",
  "set_prayer_status",
  "set_study_attendance",
  "create_subscription",
  "batch",
]);

export function parseSharedAiToolCall(name: string, args: unknown): SharedAiAction | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const raw = args as Record<string, unknown>;
  if (name === "plan_actions") {
    if (!Array.isArray(raw.actions) || raw.actions.length === 0 || raw.actions.length > 8) return null;
    const valid = raw.actions
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && !Array.isArray(item)))
      .map((item) => {
        const type = String(item.type ?? "");
        return ALLOWED_SHARED_TYPES.has(type) && type !== "batch" ? ({ ...item, type } as SharedAiAction) : null;
      })
      .filter((item): item is SharedAiAction => item !== null);
    return valid.length > 0 ? { type: "batch", actions: valid } : null;
  }
  if (!ALLOWED_SHARED_TYPES.has(name) || name === "batch") return null;
  return { ...raw, type: name as SharedAiActionType };
}

export const RELAY_ENVELOPE_PREFIX = "__ACK_RELAY_V2__:";

export function encodeRelayEnvelope(payload: { reply: string; action?: SharedAiAction; question?: string }): string {
  return RELAY_ENVELOPE_PREFIX + JSON.stringify(payload);
}

export function decodeRelayEnvelope(raw: string): { reply: string; action?: SharedAiAction; question?: string } {
  if (!raw.startsWith(RELAY_ENVELOPE_PREFIX)) return { reply: raw };
  try {
    const parsed = JSON.parse(raw.slice(RELAY_ENVELOPE_PREFIX.length)) as {
      reply?: unknown;
      action?: unknown;
      question?: unknown;
    };
    return {
      reply: typeof parsed.reply === "string" ? parsed.reply : "",
      action:
        parsed.action && typeof parsed.action === "object" && !Array.isArray(parsed.action)
          ? (parsed.action as SharedAiAction)
          : undefined,
      question: typeof parsed.question === "string" ? parsed.question : undefined,
    };
  } catch {
    return { reply: raw };
  }
}
