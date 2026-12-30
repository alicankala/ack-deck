import type { RouteContext } from "../http";
import { ApiError, reply, secure } from "../security";

export async function handleAttachmentRoutes(ctx: RouteContext): Promise<Response | null> {
  const { request, path, now, env } = ctx;

  // Read-only compatibility for attachments already linked to notes.
  const download = path.match(/^\/api\/attachments\/([\w.-]{1,128})$/);
  if (download && request.method === "GET") {
    const row = await env.DB.prepare(`
      SELECT title,mime,kv_key,expires_at FROM inbox_items
      WHERE id=? AND kv_key IS NOT NULL AND EXISTS (
        SELECT 1 FROM records n, json_each(n.data,'$.attachments') a
        WHERE n.kind='notes' AND n.deleted=0 AND json_extract(a.value,'$.id')=inbox_items.id
      )`)
      .bind(download[1])
      .first<{ title: string; mime: string; kv_key: string; expires_at: number }>();
    if (!row || row.expires_at <= now) throw new ApiError(410, "Dosyanın saklama süresi dolmuş.");
    const bytes = await env.ATTACHMENTS.get(row.kv_key, "arrayBuffer");
    if (!bytes) throw new ApiError(410, "Dosya henüz erişilebilir değil veya saklama süresi dolmuş.");
    return secure(
      new Response(bytes, {
        headers: {
          "Content-Type": row.mime,
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.title)}`,
        },
      }),
    );
  }

  return null;
}
