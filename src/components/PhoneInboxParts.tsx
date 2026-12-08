import {
  formatInboxSnippet,
  getInboxTypeLabel,
  type InboxItem,
  type InboxStatusTab,
  type InboxTypeFilter,
} from "../inboxHelpers";

export const TYPE_CHIP_OPTIONS: { id: InboxTypeFilter; label: string }[] = [
  { id: "all", label: "Tümü" },
  { id: "text", label: "Metin" },
  { id: "link", label: "Bağlantı" },
  { id: "audio", label: "Ses" },
  { id: "image", label: "Görsel" },
  { id: "file", label: "Dosya" },
];

type InboxSummary = {
  total: number;
  pending: number;
  handled: number;
  expiringSoon: number;
  latestItem: InboxItem | null;
  counts: Record<Exclude<InboxTypeFilter, "all">, number>;
};

export function PhoneInboxKpiCards({ summary }: { summary: InboxSummary }) {
  const textAndLinkTotal = summary.counts.text + summary.counts.link;
  const mediaAndFileTotal = summary.counts.image + summary.counts.file;

  return (
    <>
      <div className="inbox-kpi-card">
        <div className="inbox-kpi-header">
          <span className="inbox-kpi-label">Durum</span>
          <span className={`inbox-kpi-badge ${summary.pending > 0 ? "is-pending" : "is-clean"}`}>
            {summary.pending > 0 ? `${summary.pending} Bekliyor` : "Her şey işlendi ✓"}
          </span>
        </div>
        <div className="inbox-kpi-value">
          <span className="inbox-kpi-number">
            {summary.pending}
            <small>bekleyen</small>
          </span>
        </div>
        <p className="inbox-kpi-hint">
          {summary.pending > 0
            ? `Toplam ${summary.handled} tamamlanmış kayıt bulunuyor.`
            : `Toplam ${summary.handled} işlenmiş kayıt arşivde hazır.`}
        </p>
      </div>

      <div className="inbox-kpi-card">
        <div className="inbox-kpi-header">
          <span className="inbox-kpi-label">Dağılım</span>
          <span className={`inbox-kpi-badge ${summary.expiringSoon > 0 ? "is-warn" : "is-info"}`}>
            {summary.expiringSoon > 0
              ? `${summary.expiringSoon} yakında doluyor`
              : `${summary.total} Toplam`}
          </span>
        </div>
        <div className="inbox-kpi-value">
          <span className="inbox-kpi-number">
            {summary.total}
            <small>kayıt</small>
          </span>
        </div>
        <p className="inbox-kpi-hint">
          {`${textAndLinkTotal} Metin/Link · ${summary.counts.audio} Ses · ${mediaAndFileTotal} Görsel & Dosya`}
        </p>
      </div>

      <div className="inbox-kpi-card">
        <div className="inbox-kpi-header">
          <span className="inbox-kpi-label">Son Aktarım</span>
          <span className="inbox-kpi-badge is-info">
            {summary.latestItem ? getInboxTypeLabel(summary.latestItem) : "Bekleniyor"}
          </span>
        </div>
        <div className="inbox-kpi-value">
          {summary.latestItem ? (
            <span className="inbox-kpi-date-val">
              {new Date(summary.latestItem.createdAt).toLocaleString("tr-TR", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          ) : (
            <span className="inbox-kpi-empty-val">Henüz aktarım yok</span>
          )}
        </div>
        <p className="inbox-kpi-hint" title={summary.latestItem ? summary.latestItem.content || summary.latestItem.title : undefined}>
          {summary.latestItem
            ? formatInboxSnippet(summary.latestItem)
            : "Mobilden paylaştığın not, ses ve dosyalar burada görünür."}
        </p>
      </div>
    </>
  );
}

export function PhoneInboxToolbarContent({
  filter,
  summary,
  query,
  typeFilter,
  typeCounts,
  onSelectStatusTab,
  onQueryChange,
  onTypeFilterChange,
}: {
  filter: InboxStatusTab;
  summary: InboxSummary;
  query: string;
  typeFilter: InboxTypeFilter;
  typeCounts: Record<InboxTypeFilter, number>;
  onSelectStatusTab: (tab: InboxStatusTab) => void;
  onQueryChange: (value: string) => void;
  onTypeFilterChange: (value: InboxTypeFilter) => void;
}) {
  return (
    <>
      <div className="inbox-tab-group" role="tablist" aria-label="Durum filtreleri">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "pending"}
          className={`button inbox-tab-btn ${filter === "pending" ? "button-primary" : "button-secondary"}`}
          onClick={() => onSelectStatusTab("pending")}
        >
          Bekleyenler ({summary.pending})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "handled"}
          className={`button inbox-tab-btn ${filter === "handled" ? "button-primary" : "button-secondary"}`}
          onClick={() => onSelectStatusTab("handled")}
        >
          İşlenenler ({summary.handled})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          className={`button inbox-tab-btn ${filter === "all" ? "button-primary" : "button-secondary"}`}
          onClick={() => onSelectStatusTab("all")}
        >
          Tümü ({summary.total})
        </button>
      </div>

      <div className="inbox-controls-right">
        <div className="inbox-search-wrap">
          <span className="inbox-search-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <input
            type="text"
            className="inbox-search-input"
            value={query}
            onChange={e => onQueryChange(e.target.value)}
            placeholder="Ara..."
            aria-label="Gelenlerde ara"
          />
          {query && (
            <button
              type="button"
              className="inbox-search-clear"
              onClick={() => onQueryChange("")}
              aria-label="Aramayı temizle"
            >
              ×
            </button>
          )}
        </div>

        <div className="inbox-type-chips" role="group" aria-label="İçerik türü filtreleri">
          {TYPE_CHIP_OPTIONS.map(opt => {
            const count = typeCounts[opt.id];
            const isActive = typeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`inbox-type-chip ${isActive ? "is-active" : ""} ${count === 0 ? "is-empty" : ""}`}
                onClick={() => onTypeFilterChange(opt.id)}
                aria-pressed={isActive}
              >
                <span>{opt.label}</span>
                {opt.id !== "all" && <span className="inbox-chip-count">{count}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}

export function PhoneInboxEmptyState({
  hasActiveFilters,
  filter,
  total,
  onClearFilters,
  onShowAll,
}: {
  hasActiveFilters: boolean;
  filter: InboxStatusTab;
  total: number;
  onClearFilters: () => void;
  onShowAll: () => void;
}) {
  return (
    <div className="inbox-empty-card">
      <span className="inbox-empty-icon" aria-hidden="true">
        {hasActiveFilters ? "🔎" : filter === "pending" ? "✓" : "📥"}
      </span>
      <h2>
        {hasActiveFilters
          ? "Eşleşen kayıt bulunamadı"
          : filter === "pending"
          ? "Bekleyen yeni gelen içerik yok"
          : filter === "handled"
          ? "Henüz işlenmiş kayıt yok"
          : "Gelen kutusu şu an boş"}
      </h2>
      <p>
        {hasActiveFilters
          ? "Arama kelimesini veya seçili tür filtresini değiştirerek diğer kayıtları görüntüleyebilirsin."
          : filter === "pending" && total > 0
          ? `Tüm gelen içerikler gözden geçirilmiş görünüyor. Arşivdeki ${total} kayda göz atabilirsin.`
          : "Telefondaki ACKDeck mobil uygulamasından paylaştığın metin, sesli not, fotoğraf ve dosyalar burada toplanır."}
      </p>
      <div className="inbox-empty-actions">
        {hasActiveFilters && (
          <button type="button" className="button button-primary" onClick={onClearFilters}>
            Filtreleri Temizle
          </button>
        )}
        {filter === "pending" && total > 0 && !hasActiveFilters && (
          <button type="button" className="button button-primary" onClick={onShowAll}>
            Tüm Kayıtları Göster ({total})
          </button>
        )}
      </div>
    </div>
  );
}
