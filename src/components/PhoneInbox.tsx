import { useEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ConfirmDialog } from "../../shared/ConfirmDialog";
import { saveInboxIndex } from "../productIntelligence";
import { recordActivity } from "../activityStore";
import { downloadPhoneFile, phoneRequest } from "../phoneClient";
import { DESKTOP_WIDGETS_REFRESH_EVENT, type DesktopRefreshDetail } from "../desktopRefresh";
import type { NoteAttachment } from "../notesStore";
import { validUrl } from "../../shared/phone";
import {
  filterInboxItems,
  formatInboxFileSize,
  getInboxTypeCategory,
  getInboxTypeLabel,
  isAudioInboxItem,
  resolveInitialInboxTab,
  summarizeInboxItems,
  type InboxItem,
  type InboxStatusTab,
  type InboxTypeFilter,
} from "../inboxHelpers";
import { PhoneMedia } from "./PhoneMedia";
import {
  PhoneInboxEmptyState,
  PhoneInboxKpiCards,
  PhoneInboxToolbarContent,
} from "./PhoneInboxParts";
import "./phoneInbox.css";

const KIND_ICONS: Record<Exclude<InboxTypeFilter, "all">, string> = {
  text: "💬",
  link: "🔗",
  audio: "🎙️",
  image: "🖼️",
  file: "📎",
};

const fileInfo = (item: InboxItem): NoteAttachment => ({
  id: item.id,
  name: item.title,
  mime: item.mime ?? "",
  size: item.size ?? 0,
});

const formatInboxTimestamp = (ms: number): string =>
  new Date(ms).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function ExpandableInboxText({
  text,
  expanded,
  onToggle,
}: {
  text: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    const measure = () => {
      setOverflowing(el.scrollHeight > el.clientHeight + 2);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="inbox-card-body">
      <p
        ref={textRef}
        className={`phone-inbox-content ${expanded ? "is-expanded" : "is-clamped"}`}
      >
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          className="inbox-expand-btn"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          {expanded ? "Daralt ▴" : "Devamını gör ▾"}
        </button>
      )}
    </div>
  );
}

export function PhoneInbox({
  onAiDraft: _onAiDraft,
  initialId,
}: {
  onAiDraft?: (text: string, attachment?: import("../aiAttachments").AiAttachment) => void;
  initialId?: string;
}) {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<InboxStatusTab>("pending");
  const [typeFilter, setTypeFilter] = useState<InboxTypeFilter>("all");
  const [query, setQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<InboxItem | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<
    | { kind: "single"; item: InboxItem }
    | { kind: "clear-handled"; count: number }
    | null
  >(null);

  const operation = useRef(false);
  const hasUserSelectedTab = useRef(false);
  const hasAppliedInitialTab = useRef(false);
  const handledInitialIdRef = useRef<string | undefined>(undefined);
  const copyTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 3000);
    return () => window.clearTimeout(t);
  }, [notice]);

  async function refresh() {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    try {
      const rows = (await phoneRequest<{ items: InboxItem[] }>("inbox")).items;
      setItems(rows);
      saveInboxIndex(rows);
      if (!hasAppliedInitialTab.current && !hasUserSelectedTab.current) {
        hasAppliedInitialTab.current = true;
        setFilter(resolveInitialInboxTab(rows, initialId));
      }
      setError("");
    } catch {
      setError("Telefon gelenleri alınamadı. Entegrasyonu ve internet bağlantısını kontrol edin.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh();
    const onForceRefresh = (event: Event) => {
      const task = refresh();
      (event as CustomEvent<DesktopRefreshDetail>).detail?.register?.(task);
    };
    window.addEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
    return () => window.removeEventListener(DESKTOP_WIDGETS_REFRESH_EVENT, onForceRefresh);
  }, []);

  useEffect(() => {
    if (!initialId || !items.length || handledInitialIdRef.current === initialId) return;
    handledInitialIdRef.current = initialId;
    const target = items.find(i => i.id === initialId);
    if (target) {
      setFilter(target.handled ? "all" : "pending");
      setTypeFilter("all");
      setQuery("");
      setHighlightedId(initialId);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightedId(null);
      }, 2600);
    }
    requestAnimationFrame(() => {
      document.getElementById("inbox-" + initialId)?.scrollIntoView({ block: "center" });
    });
  }, [initialId, items]);

  async function action(fn: () => Promise<unknown>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (reason) {
      setError(typeof reason === "string" ? reason : reason instanceof Error ? reason.message : "İşlem tamamlanamadı.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  function selectStatusTab(nextTab: InboxStatusTab) {
    hasUserSelectedTab.current = true;
    setHighlightedId(null);
    setFilter(nextTab);
  }

  async function toggleHandled(item: InboxItem) {
    const nextHandled = item.handled ? 0 : 1;
    setHighlightedId(prev => (prev === item.id ? null : prev));
    await action(async () => {
      const res = await phoneRequest<{ handledAt?: number | null }>("handled", { id: item.id, handled: nextHandled });
      const nextHandledAt = nextHandled ? (res?.handledAt ?? Date.now()) : null;
      setItems(rows => {
        const next = rows.map(r => (r.id === item.id ? { ...r, handled: nextHandled, handledAt: nextHandledAt } : r));
        saveInboxIndex(next);
        return next;
      });
      recordActivity({
        source: "inbox",
        recordId: item.id,
        label: item.title,
        kind: nextHandled ? "processed" : "updated",
      });
      setNotice(nextHandled ? "İşlendi olarak işaretlendi." : "Bekliyor durumuna alındı.");
    });
  }

  async function markAllHandled() {
    const unhandled = items.filter(i => !i.handled);
    if (!unhandled.length) return;
    await action(async () => {
      const markedTimes = new Map<string, number>();
      for (const item of unhandled) {
        try {
          const res = await phoneRequest<{ handledAt?: number | null }>("handled", { id: item.id, handled: 1 });
          markedTimes.set(item.id, res?.handledAt ?? Date.now());
        } catch {
          // Kısmi başarısızlıklarda kalanlar korunur
        }
      }
      if (!markedTimes.size) {
        throw new Error("Öğeler işlendi olarak işaretlenemedi. Bağlantıyı kontrol edin.");
      }
      setItems(rows => {
        const next = rows.map(r => (markedTimes.has(r.id) ? { ...r, handled: 1, handledAt: markedTimes.get(r.id) ?? Date.now() } : r));
        saveInboxIndex(next);
        return next;
      });
      setNotice(
        markedTimes.size === unhandled.length
          ? `${markedTimes.size} öğe işlendi olarak işaretlendi.`
          : `${markedTimes.size}/${unhandled.length} öğe işlendi; kalanlar için tekrar deneyin.`,
      );
    });
  }

  function clearHandledItems() {
    const handledList = items.filter(i => !!i.handled);
    if (!handledList.length) return;
    setConfirmState({ kind: "clear-handled", count: handledList.length });
  }

  async function executeClearHandledItems() {
    const handledList = items.filter(i => !!i.handled);
    setConfirmState(null);
    if (!handledList.length) return;
    await action(async () => {
      const deletedIds = new Set<string>();
      for (const item of handledList) {
        try {
          await phoneRequest("delete_inbox", { id: item.id });
          deletedIds.add(item.id);
        } catch {
          // Kısmi başarısızlıklarda kalanlar korunur
        }
      }
      if (!deletedIds.size) {
        throw new Error("İşlenmiş kayıtlar silinemedi. Bağlantıyı kontrol edin.");
      }
      setItems(rows => {
        const next = rows.filter(r => !deletedIds.has(r.id));
        saveInboxIndex(next);
        return next;
      });
      if (preview && deletedIds.has(preview.id)) setPreview(null);
      setNotice(
        deletedIds.size === handledList.length
          ? `${deletedIds.size} işlenmiş kayıt temizlendi.`
          : `${deletedIds.size}/${handledList.length} kayıt temizlendi; kalanlar için tekrar deneyin.`,
      );
    });
  }

  function deleteInboxItem(item: InboxItem) {
    setConfirmState({ kind: "single", item });
  }

  async function executeDeleteInboxItem(item: InboxItem) {
    setConfirmState(null);
    await action(async () => {
      await phoneRequest("delete_inbox", { id: item.id });
      setItems(rows => {
        const next = rows.filter(r => r.id !== item.id);
        saveInboxIndex(next);
        return next;
      });
      if (preview?.id === item.id) setPreview(null);
      setNotice("Kayıt silindi.");
    });
  }

  async function copyItemText(item: InboxItem) {
    const payload = (item.content || item.title || "").trim();
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setError("");
      setCopiedId(item.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(current => (current === item.id ? null : current));
        copyTimerRef.current = null;
      }, 1500);
    } catch {
      setError("Panoya kopyalama başarısız oldu.");
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds(prev => ({ ...prev, [id]: !prev[id] }));
  }

  const summary = useMemo(() => summarizeInboxItems(items), [items]);
  const { typeCounts, filteredItems } = useMemo(
    () => filterInboxItems(items, filter, typeFilter, query),
    [items, filter, typeFilter, query],
  );

  const hasActiveFilters = typeFilter !== "all" || query.trim().length > 0;

  return (
    <section className="hub-page inbox-page" data-navigation-dirty={busy ? "true" : undefined}>
      <header className="feature-heading page-header inbox-page-header">
        <div>
          <h1>Gelenler</h1>
          <p>Telefondan gönderdiğin sesli notlar, mesajlar ve dosyaları görüntüle ve yönet.</p>
        </div>
        <div className="inbox-header-actions">
          {summary.pending > 0 && (
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => void markAllHandled()}>
              Tümünü İşlendi Yap
            </button>
          )}
          {summary.handled > 0 && (
            <button
              type="button"
              className="button button-secondary inbox-clear-handled-btn"
              disabled={busy}
              onClick={() => void clearHandledItems()}
            >
              İşlenenleri Temizle ({summary.handled})
            </button>
          )}
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => void refresh()}>
            Yenile
          </button>
        </div>
      </header>

      {/* Üstte 3'lü Kompakt Durum Şeridi */}
      <div className="inbox-kpi-grid" aria-label="Gelen kutusu özeti">
        <PhoneInboxKpiCards summary={summary} />
      </div>

      {/* Tek Satırlık Kontrol Barı */}
      <div className="inbox-toolbar">
        <PhoneInboxToolbarContent
          filter={filter}
          summary={summary}
          query={query}
          typeFilter={typeFilter}
          typeCounts={typeCounts}
          onSelectStatusTab={selectStatusTab}
          onQueryChange={setQuery}
          onTypeFilterChange={setTypeFilter}
        />
      </div>

      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: "2.5rem",
            right: "2.5rem",
            background: "rgba(15, 23, 42, 0.95)",
            border: "1px solid rgba(56, 189, 248, 0.4)",
            color: "#f8fafc",
            padding: "0.75rem 1.25rem",
            borderRadius: "0.75rem",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5)",
            fontSize: "0.88rem",
            fontWeight: 500,
            display: "flex",
            alignItems: "center",
            gap: "0.6rem",
            zIndex: 9999,
            backdropFilter: "blur(8px)",
            animation: "livePulse 0.3s ease-out",
          }}
        >
          <span style={{ color: "#38bdf8" }}>✓</span>
          <span>{notice}</span>
        </div>
      )}

      {!filteredItems.length && !error && (
        <PhoneInboxEmptyState
          hasActiveFilters={hasActiveFilters}
          filter={filter}
          total={summary.total}
          onClearFilters={() => {
            setTypeFilter("all");
            setQuery("");
          }}
          onShowAll={() => selectStatusTab("all")}
        />
      )}

      {filteredItems.length > 0 && (
        <div className="inbox-grid">
          {filteredItems.map(item => {
            const expired = !!item.expiresAt && item.expiresAt < Date.now();
            const category = getInboxTypeCategory(item);
            const isExpanded = !!expandedIds[item.id];
            const isCopied = copiedId === item.id;
            const titleStr = (item.title || "").trim();
            const contentStr = (item.content || "").trim();
            const isSnippet =
              !titleStr ||
              !contentStr ||
              titleStr === contentStr ||
              contentStr.startsWith(titleStr.replace(/\.{2,}$/, "").trim());
            const showTitle = item.kind === "file" || item.kind === "link" || !isSnippet;
            const sizeLabel = formatInboxFileSize(item.size);

            return (
              <article
                id={"inbox-" + item.id}
                className={`surface hub-card inbox-card ${highlightedId === item.id ? "record-highlight" : ""} ${item.handled ? "is-handled" : "is-pending"}`}
                key={item.id}
              >
                <div className="inbox-card-heading">
                  <span className="inbox-kind-pill">
                    <span aria-hidden="true">{KIND_ICONS[category]}</span>
                    <span>{getInboxTypeLabel(item)}</span>
                  </span>
                  <span className={`inbox-status-pill ${item.handled ? "is-handled" : "is-pending"}`}>
                    {item.handled ? "✓ İşlendi" : "Bekliyor"}
                  </span>
                </div>

                {showTitle && <h2 className="inbox-card-title">{item.title}</h2>}

                <div className="inbox-card-times">
                  <time className="inbox-card-time">
                    {item.handled && item.handledAt ? "Gönderildi: " : ""}
                    {formatInboxTimestamp(item.createdAt)}
                  </time>
                  {item.handled && item.handledAt ? (
                    <time className="inbox-card-time is-handled-time">
                      İşlendi: {formatInboxTimestamp(item.handledAt)}
                    </time>
                  ) : null}
                </div>

                {item.kind === "file" ? (
                  <p className={`inbox-file-meta ${expired ? "is-expired" : ""}`}>
                    {sizeLabel ? `${sizeLabel} · ` : ""}
                    {expired ? "Buluttaki saklama süresi dolmuş." : "Bulutta 30 gün saklanır."}
                  </p>
                ) : (
                  <ExpandableInboxText
                    text={item.content || item.title}
                    expanded={isExpanded}
                    onToggle={() => toggleExpanded(item.id)}
                  />
                )}

                {preview?.id === item.id && <PhoneMedia file={fileInfo(item)} />}

                <div className="hub-actions">
                  <button
                    type="button"
                    className={`button ${item.handled ? "button-secondary" : "button-primary"}`}
                    disabled={busy}
                    onClick={() => void toggleHandled(item)}
                    title={item.handled ? "Bekliyor durumuna geri al" : "İşlendi olarak işaretle"}
                  >
                    {item.handled ? "Geri Al" : "✓ İşlendi"}
                  </button>

                  {item.kind === "file" && (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() => setPreview(preview?.id === item.id ? null : item)}
                    >
                      {preview?.id === item.id ? "Kapat" : isAudioInboxItem(item) ? "Dinle" : "Önizle"}
                    </button>
                  )}

                  {item.kind === "file" && !expired && (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          if (await downloadPhoneFile(item.id, item.title)) {
                            setNotice("Dosya bilgisayara indirildi.");
                          }
                        })
                      }
                    >
                      İndir
                    </button>
                  )}

                  {item.kind === "link" && (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={busy || !validUrl(item.content)}
                      onClick={() => void action(() => openUrl(item.content))}
                    >
                      Bağlantıyı Aç
                    </button>
                  )}

                  {item.kind !== "file" && (
                    <button
                      type="button"
                      className={`button button-secondary inbox-copy-btn ${isCopied ? "is-copied" : ""}`}
                      onClick={() => void copyItemText(item)}
                    >
                      {isCopied ? "✓ Kopyalandı" : "Kopyala"}
                    </button>
                  )}

                  <button
                    type="button"
                    className="button button-secondary inbox-delete-btn"
                    disabled={busy}
                    onClick={() => void deleteInboxItem(item)}
                    title="Bulut kaydını sil"
                  >
                    Sil
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.kind === "clear-handled" ? "İşlenmiş kayıtları temizle" : "Gelen kaydı sil"}
        itemName={
          confirmState?.kind === "single"
            ? (confirmState.item.title || confirmState.item.content || getInboxTypeLabel(confirmState.item)).slice(0, 80)
            : undefined
        }
        description={
          confirmState?.kind === "clear-handled"
            ? `${confirmState.count} işlenmiş kayıt buluttan kalıcı olarak silinecek. Notlara veya görevlere eklenmiş veriler silinmez.`
            : "buluttan silinecek. Notlara veya görevlere eklenmiş kayıtlar silinmez."
        }
        confirmLabel={confirmState?.kind === "clear-handled" ? "Tümünü Sil" : "Sil"}
        busy={busy}
        onConfirm={() => {
          if (!confirmState) return;
          if (confirmState.kind === "clear-handled") {
            void executeClearHandledItems();
          } else {
            void executeDeleteInboxItem(confirmState.item);
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
    </section>
  );
}
