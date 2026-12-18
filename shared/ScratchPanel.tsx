import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { validScratch, type Scratch } from "./phone";
import "./scratch.css";

type Props = {
  entries: Scratch[];
  mobile?: boolean;
  locked?: boolean;
  onOpen?: () => void;
  save: (id: string, data: Scratch | null) => void | Promise<void>;
};

export function ScratchPanel({ entries, mobile, locked, save, onOpen }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<Scratch>();
  const [undo, setUndo] = useState<Scratch>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  function position() {
    const panel = dialog.current!;
    const rect = trigger.current!.getBoundingClientRect();
    const view = window.visualViewport;
    const height = view?.height ?? window.innerHeight;
    if (mobile) {
      panel.style.bottom = Math.max(0, window.innerHeight - height - (view?.offsetTop ?? 0)) + "px";
      panel.style.maxHeight = Math.floor(height * 0.86) + "px";
    } else {
      panel.style.left = Math.max(12, Math.min(rect.right - 172, innerWidth - 356)) + "px";
      const above = height - rect.bottom < 370 && rect.top > height - rect.bottom;
      panel.style.top = above ? "auto" : rect.bottom + 8 + "px";
      panel.style.bottom = above ? height - rect.top + 8 + "px" : "auto";
      panel.style.maxHeight = Math.min(420, (above ? rect.top : height - rect.bottom) - 20) + "px";
    }
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [open, mobile]);

  function reset() {
    setDraft("");
    setEditing(undefined);
    setError("");
  }

  async function commit(action: "save" | "delete" | "undo", row?: Scratch) {
    if (busy || locked) return;
    const id = row?.id ?? crypto.randomUUID();
    const current = entries.find(entry => entry.id === id);
    if (row && (action === "undo" ? current : current?.updatedAt !== row.updatedAt || current.text !== row.text)) {
      setError("Kayıt değişti. Güncel kaydı kontrol et.");
      return;
    }
    const data = action === "delete" ? null : action === "undo" ? row! : { id, text: draft.trim(), updatedAt: Date.now() };
    if (data && !validScratch(data)) {
      setError("Bu metin kaydedilemiyor.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save(id, data);
      if (action === "delete") setUndo(row);
      if (action === "undo") setUndo(undefined);
      if (action === "save" || editing?.id === id) reset();
      if (action === "save") {
        if (list.current) list.current.scrollTop = 0;
        input.current?.focus();
      }
    } catch (e) {
      setError(mobile && e instanceof Error ? e.message : "Kayıt kaydedilemedi. Tekrar dene.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button ref={trigger} className="scratch-trigger" type="button" title="Yaz Dostum" aria-label="Yaz Dostum"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => {
        onOpen?.();
        position();
        dialog.current!.showModal();
        setOpen(true);
        if (!mobile) input.current?.focus();
      }}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6"/>
        <path d="M10 11 18 3a2.12 2.12 0 0 1 3 3l-8 8-4 1z"/>
      </svg>
      {entries.length > 0 && <span className="scratch-dot" />}
    </button>
    {createPortal(<dialog className={"scratch-panel" + (mobile ? " scratch-sheet" : "")} ref={dialog}
      aria-label="Yaz Dostum" onClose={() => setOpen(false)}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div className="scratch-inner">
        <div className="scratch-line scratch-top">
          <strong>Yaz Dostum</strong>
          <button type="button" aria-label="Yaz Dostum panelini kapat" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <form className="scratch-line" onSubmit={e => { e.preventDefault(); void commit("save", editing); }}>
          <input ref={input} aria-label="Yaz Dostum metni" placeholder="Aklından geçeni yaz…" maxLength={500}
            value={draft} readOnly={busy || locked} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (editing && e.key === "Escape") { e.preventDefault(); reset(); } }} />
          {editing && <button type="button" disabled={busy} onClick={reset} aria-label="Düzenlemeden vazgeç">×</button>}
          <button type="submit" disabled={busy || locked || !draft.trim()} aria-label={editing ? "Değişikliği kaydet" : "Kayıt ekle"}>{editing ? "✓" : "+"}</button>
        </form>
        {(error || locked) && <small role="alert">{locked ? "Yaz Dostum kayıtları okunamadı. Kayıtlar korunuyor." : error}</small>}
        {undo && <div className="scratch-line scratch-feedback" role="status">Kayıt silindi
          <button type="button" disabled={busy} onClick={() => void commit("undo", undo)}>Geri al</button>
        </div>}
        <div className="scratch-list" ref={list}>
          {[...entries].sort((a,b) => b.updatedAt - a.updatedAt).map(row =>
            <div key={row.id} className="scratch-line">
              <button type="button" className="scratch-text" disabled={busy || (!!(draft || editing) && row.id !== editing?.id)}
                onClick={() => {
                  if (!editing) { setEditing(row); setDraft(row.text); }
                  input.current?.focus();
                }}>{row.text}</button>
              <button type="button" aria-label="Kaydı sil" disabled={busy || editing?.id === row.id} onClick={() => void commit("delete", row)}>×</button>
            </div>
          )}
        </div>
      </div>
    </dialog>, document.body)}
  </>;
}
