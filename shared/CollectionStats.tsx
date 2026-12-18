import { useMemo, useState } from "react";
import { localMediaDate, MEDIA_TYPE_ICONS, MEDIA_TYPE_LABELS, type MediaItem, type MediaType } from "./media";
import "./collectionStats.css";
import { collectionStats } from "./mediaStats";

export function CollectionStats({ items }: { items: MediaItem[] }) {
  const [showInfo, setShowInfo] = useState(false);
  const [selected, setSelected] = useState("");
  const currentMonth = localMediaDate().slice(0, 7);
  const stats = useMemo(() => collectionStats(items), [items, currentMonth]);
  const { totals, periods, year, month } = stats;
  const keys = [...new Set([year, month, ...periods.keys()])].sort().reverse();
  const period = keys.includes(selected) ? selected : "";
  const counts = period ? periods.get(period) : totals;
  function label(key: string) {
    if (key.length === 4) return key + " yılı";
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
  }
  return (
    <details className="collection-stats">
      <summary>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 20V10m8 10V4m8 16v-7" />
        </svg>
        <strong>İstatistikler</strong>
        <span>Bu ay <b>{periods.get(month)?.total ?? 0}</b></span>
        <span>Bu yıl <b>{periods.get(year)?.total ?? 0}</b></span>
      </summary>
      <div className="collection-stats-body">
        <div className="collection-stats-controls">
          <select className="media-status-select mobile-media-status-select" aria-label="İstatistik dönemi"
            value={period} onChange={event => setSelected(event.target.value)}>
            <option value="">Tüm zamanlar</option>
            {keys.map(key => <option key={key} value={key}>{label(key)}</option>)}
          </select>
          <strong aria-live="polite">{counts?.total ?? 0} bitirme</strong>
          <button type="button" aria-label="İstatistikler nasıl hesaplanır?" aria-expanded={showInfo}
            onClick={() => setShowInfo(value => !value)}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.5" />
            </svg>
          </button>
        </div>
        {showInfo && <div className="collection-stats-info">
          Tüm koleksiyon hesaba katılır. Tekrarlar ayrı sayılır. Yalnızca yılı bilinenler aylık toplamlara girmez.
          {" "}Ortalama, puan verdiğin her eserin son puanına göre hesaplanır.
          {stats.noYear > 0 && " Yılı bilinmeyen " + stats.noYear + " bitirme yalnızca genel toplama dahildir."}
        </div>}
        <div className="collection-stats-types">
          {(["movie", "series", "book", "game"] as MediaType[]).map(type => (
            <div key={type}>
              <span aria-hidden="true">{MEDIA_TYPE_ICONS[type]}</span>
              {MEDIA_TYPE_LABELS[type]} <b>{counts?.[type] ?? 0}</b>
            </div>
          ))}
        </div>
        {!period && <div className="collection-stats-meta">
          <span><b>{stats.works}</b> farklı eser</span>
          {stats.average !== undefined && <span>Ortalama puan <b>{stats.average.toLocaleString("tr", { maximumFractionDigits: 1 })}/10</b></span>}
        </div>}
      </div>
    </details>
  );
}
