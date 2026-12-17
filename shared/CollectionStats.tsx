import { useMemo, useState } from "react";
import { localMediaDate, MEDIA_TYPE_LABELS, type MediaItem, type MediaType } from "./media";
import { collectionStats } from "./mediaStats";

export function CollectionStats({ items }: { items: MediaItem[] }) {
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
        <strong>İstatistikler</strong>
        <span>Bu ay <b>{periods.get(month)?.total ?? 0}</b></span>
        <span>Bu yıl <b>{periods.get(year)?.total ?? 0}</b></span>
      </summary>
      <div className="collection-stats-body">
        <div>
          <select aria-label="İstatistik dönemi" value={period} onChange={event => setSelected(event.target.value)}>
            <option value="">Tüm zamanlar</option>
            {keys.map(key => <option key={key} value={key}>{label(key)}</option>)}
          </select>
          <strong>{counts?.total ?? 0} bitirme</strong>
        </div>
        <div className="collection-stats-types">
          {(["movie", "series", "book", "game"] as MediaType[]).map(type => (
            <span key={type}>{MEDIA_TYPE_LABELS[type]} <b>{counts?.[type] ?? 0}</b></span>
          ))}
        </div>
        {!period && <span>{stats.works} farklı eser{stats.average !== undefined &&
          " · Ortalama puan " + stats.average.toLocaleString("tr", { maximumFractionDigits: 1 }) + "/10"}</span>}
        <small>Tüm koleksiyon · Tekrarlar ayrı sayılır. Yalnızca yılı bilinenler aylara dağıtılmaz.
          {stats.noYear > 0 && " Yılı bilinmeyen " + stats.noYear + " bitirme genel toplama dahil."}</small>
      </div>
    </details>
  );
}
