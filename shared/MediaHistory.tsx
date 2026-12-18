import { displayTitle, displayYear } from "./movieNames";
import { useRef } from "react";
import "./taskEditor.css";
import { sameWork } from "./mediaIdentity";
import { mediaRuns, type MediaItem } from "./media";
import { applyMediaStatusChange } from "./mediaForm";
import type { MediaPeriod } from "./mediaGrouping";
import "./mediaHistory.css";

export function PeriodFilter({ value, onChange, mobile }: {
  value: MediaPeriod;
  onChange: (value: MediaPeriod) => void;
  mobile?: boolean;
}) {
  return (
    <select className={mobile ? "mobile-media-status-select" : "media-status-select"}
      aria-label="Dönem filtresi" value={value} onChange={e => onChange(e.target.value as MediaPeriod)}>
      <option value="all">Dönem: Tümü</option>
      <option value="current">{mobile ? "Güncel" : "Dönem: Güncel"}</option>
      <option value="history">{mobile ? "Geçmişten" : "Dönem: Geçmişten"}</option>
    </select>
  );
}

export function MediaHistory({ editor, savedItem, onChange, seasonAvg, mobile }: {
  editor: MediaItem;
  savedItem?: MediaItem | null;
  onChange: (item: MediaItem) => void;
  seasonAvg?: number;
  mobile?: boolean;
}) {
  const label = editor.type === "book" ? "Okuduğum yıl" : editor.type === "game" ? "Oynadığım yıl" : "İzlediğim yıl";
  const releaseYear = Number(editor.year?.trim().match(/^(\d{4})(?:$|\s*[-–—])/)?.[1]);
  const earlyYear = editor.historicalYear && editor.historicalYear >= 1000 && editor.historicalYear < releaseYear;
  const before = useRef<MediaItem | null>(null);
  function toggle() {
    if (editor.isHistorical) {
      const next = { ...editor };
      delete next.isHistorical;
      delete next.historicalYear;
      const previous = before.current;
      before.current = null;
      if (previous?.id === editor.id && previous.status !== "completed") {
        next.status = previous.status;
        next.droppedAt = previous.droppedAt;
        next.completedDate = previous.completedDate;
        next.rating = previous.rating;
      }
      onChange(next);
    } else {
      before.current = editor;
      onChange({ ...applyMediaStatusChange(editor, "completed", seasonAvg, savedItem ?? editor), isHistorical: true });
    }
  }
  return (
    <div className="collection-history">
      <label className="collection-history-toggle">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 4v5h5M3 9a9 9 0 1 1 .7 8M12 7v5l3 2" />
        </svg>
        Geçmişten ekle
        <span className="ack-switch">
          <input type="checkbox" role="switch" checked={!!editor.isHistorical} onChange={toggle} />
          <span className="ack-switch-track" />
        </span>
      </label>
      {editor.isHistorical && (
        <label className={mobile ? "ack-task-field" : "editor-field"}>
          <span className={mobile ? "ack-task-label" : undefined}>{label} (isteğe bağlı)</span>
          <input className="collection-history-year" type="number" inputMode="numeric"
            min={1000} max={new Date().getFullYear()} placeholder="Örn. 2021"
            value={editor.historicalYear ?? ""}
            onChange={e => onChange({ ...editor, historicalYear: e.target.value ? Number(e.target.value) : undefined })} />
          {earlyYear ? (
            <small role="status" style={{ color: "var(--app-warning, #e5ad54)" }}>
              Girdiğin yıl, eserin çıkış yılından ({releaseYear}) önce. Yılı kontrol et.
            </small>
          ) : null}
        </label>
      )}
    </div>
  );
}

export function MediaRunHistory({ editor }: { editor: MediaItem }) {
  if (!editor.runs || editor.runs.length < 2) return null;
  const runs = mediaRuns(editor);
  if (editor.status === "planned" && !runs[runs.length - 1].start && !runs[runs.length - 1].end) runs.pop();
  const kind = editor.type === "book" ? "Okuma" : editor.type === "game" ? "Oynama" : "İzleme";
  return (
    <details className="collection-runs">
      <summary>{kind} geçmişi ({runs.length})</summary>
      <ol>
        {runs.map((run, index) => {
          const active = index === editor.runs!.length - 1 && editor.status !== "completed";
          const date = run.end || run.start;
          const label = run.isHistorical ? run.historicalYear ?? "Geçmişte"
            : date ? date.split("-").reverse().join(".") : "Tarih yok";
          return (
            <li key={index}>
              <span>{index + 1}. {kind.toLocaleLowerCase("tr")}</span>
              <span>{label}{!run.end && run.start && !run.isHistorical ? " başlangıcı" : ""}</span>
              <strong>{active ? (editor.droppedAt ? "Yarım" : editor.status === "planned" ? "Listemde" : "Sürüyor")
                : run.rating === undefined ? "Puansız" : "★ " + run.rating.toLocaleString("tr") + "/10"}</strong>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

export function ExistingMediaHint({ item, draft, onOpen }: { item: MediaItem; draft: MediaItem; onOpen: (item: MediaItem) => void }) {
  return (
    <div className="collection-existing">
      <span>{sameWork(item, draft) ? "Bu eser zaten koleksiyonunda" : "Benzer bir kayıt var"}: <b>{displayTitle(item)}{item.year && " (" + displayYear(item.year) + ")"}</b></span>
      <button type="button" onClick={() => onOpen(item)}>Mevcut kaydı aç</button>
      {!sameWork(item, draft) && (
        <label className="collection-history-toggle">
          <input key={item.id + draft.title} type="checkbox" required />
          Bu farklı bir eser
        </label>
      )}
    </div>
  );
}
