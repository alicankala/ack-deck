import type { Note } from "../notesStore";
import { Icon } from "./Icon";
import { PhoneMedia } from "./PhoneMedia";

export const noteDateFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function countNoteMetrics(content: string): { words: number; chars: number; lines: number } {
  const trimmed = content.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = content ? content.split(/\r\n|\r|\n/).length : 0;
  return { words, chars: content.length, lines };
}

export function NotesDraftRow({
  draftTitle,
  draftContent,
  words,
}: {
  draftTitle: string;
  draftContent: string;
  words: number;
}) {
  return (
    <div className="note-list-row active">
      <button className="note-list-item active" type="button">
        <strong>{draftTitle.trim() || "Yeni not (taslak)"}</strong>
        <span className="note-card-excerpt">{draftContent.trim() || "Henüz kaydedilmedi..."}</span>
        <div className="note-card-meta">
          <span>Taslak</span>
          {words > 0 && (
            <span className="note-card-badges">
              <span>{words} kelime</span>
            </span>
          )}
        </div>
      </button>
    </div>
  );
}

export function NotesEmptyListBox({
  search,
  filterType,
  onClear,
}: {
  search: string;
  filterType: "all" | "attachments";
  onClear: () => void;
}) {
  return (
    <div className="notes-empty-list-box">
      <p>{search ? "Aramayla eşleşen not yok." : "Bu görünümde not yok."}</p>
      {(search || filterType !== "all") && (
        <button type="button" className="button button-secondary" onClick={onClear}>
          Filtreyi Temizle
        </button>
      )}
    </div>
  );
}

export function NotesUnsavedConfirm({
  onSaveAndSwitch,
  onDiscardAndSwitch,
  onCancel,
}: {
  onSaveAndSwitch: () => void;
  onDiscardAndSwitch: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="notes-unsaved-confirm" role="alert">
      <span>Kaydedilmemiş değişiklikler var.</span>
      <button type="button" className="button button-primary" onClick={onSaveAndSwitch}>
        Kaydet ve Geç
      </button>
      <button type="button" className="button button-secondary" onClick={onDiscardAndSwitch}>
        Kaydetmeden Geç
      </button>
      <button type="button" className="button button-secondary" onClick={onCancel}>
        İptal
      </button>
    </div>
  );
}

export function NotesAttachmentsSection({ note }: { note: Note }) {
  if (!(note.attachments?.length ?? 0)) return null;
  return (
    <div className="notes-attachments-section">
      {note.attachments!.map((file) => (
        <section className="note-attachment" key={file.id}>
          <strong>{file.name}</strong>
          <PhoneMedia file={file} cached />
        </section>
      ))}
    </div>
  );
}

export function NotesEmptyEditor({
  disabled,
  onCreate,
}: {
  disabled: boolean;
  onCreate: () => void;
}) {
  return (
    <div className="notes-empty-editor">
      <span className="feature-icon">
        <Icon name="note" size={24} />
      </span>
      <h2>Bir not seç veya yeni not oluştur</h2>
      <p>Başlık ve içerik yazdıktan sonra Kaydet tuşuyla notunu kaydedebilirsin.</p>
      <button
        type="button"
        className="button button-primary"
        onClick={onCreate}
        disabled={disabled}
      >
        <Icon name="plus" size={16} /> Yeni Not Oluştur
      </button>
    </div>
  );
}
