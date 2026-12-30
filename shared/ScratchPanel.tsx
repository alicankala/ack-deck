import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { validScratch, type Scratch } from "./phone";
import { jpegBlobUrl, jpegUrl, localPhoto, preparePhoto } from "./scratchPhotos";
import "./scratch.css";

type Props = {
  entries: Scratch[];
  mobile?: boolean;
  locked?: boolean;
  onOpen?: () => void;
  save: (id: string, data: Scratch | null) => void | Promise<void>;
  fetchPhoto: (id: string) => Promise<{ photo: string }>;
};

const preview = import.meta.env.DEV && new URLSearchParams(location.search).get("preview") === "1";
const created = (row: Scratch) => row.createdAt ?? row.updatedAt;
const stamp = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Photo({ id, fetchPhoto, show }: Pick<Props, "fetchPhoto"> & { id: string; show: (src: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const fetchRef = useRef(fetchPhoto);
  fetchRef.current = fetchPhoto;
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    async function load() {
      try {
        let photo = await localPhoto(id, preview).catch(() => undefined);
        if (!photo) {
          if (preview) throw new Error();
          photo = (await fetchRef.current(id)).photo;
          if (!photo.startsWith("/9j/")) throw new Error();
          void localPhoto(id, false, photo).catch(() => {});
        }
        const url = jpegBlobUrl(photo);
        if (!active) {
          if (url.startsWith("blob:")) URL.revokeObjectURL(url);
          return;
        }
        if (url.startsWith("blob:")) objectUrl = url;
        setSrc(url);
      } catch { if (active) setFailed(true); }
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void load();
    }, { rootMargin: "200px" });
    observer.observe(ref.current!);
    return () => {
      active = false;
      observer.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, attempt]);
  return <button type="button" ref={ref} className="scratch-photo"
    aria-label={failed ? "Fotoğrafı yeniden yükle" : "Fotoğrafı büyüt"}
    onClick={() => {
      if (failed) { setFailed(false); setSrc(""); setAttempt(n => n + 1); }
      else if (src) show(src);
    }}>
    {failed ? "Fotoğraf yüklenemedi · Tekrar dene" : src
      ? <img src={src} alt="Mesaj fotoğrafı" onError={() => setFailed(true)} />
      : "Fotoğraf yükleniyor…"}
  </button>;
}

export function ScratchPanel({ entries, mobile, locked, save, onOpen, fetchPhoto }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const hold = useRef<number | undefined>(undefined);
  const holdOpened = useRef(false);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [photo, setPhoto] = useState("");
  const [full, setFull] = useState("");
  const [picker, setPicker] = useState(false);
  const [limit, setLimit] = useState(50);
  const [menu, setMenu] = useState("");
  const [editing, setEditing] = useState<Scratch>();
  const [undo, setUndo] = useState<Scratch>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const sender = mobile ? "mobile" : "desktop";
  const rows = [...entries].sort((a,b) => created(a) - created(b));
  const hiddenCount = Math.max(0, rows.length - limit);
  const visibleRows = hiddenCount > 0 ? rows.slice(hiddenCount) : rows;
  const stick = useRef(true);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 1800);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  useLayoutEffect(() => {
    if (open && list.current && stick.current) list.current.scrollTop = list.current.scrollHeight;
  }, [open, expanded, rows[rows.length - 1]?.id, photo, editing]);

  useEffect(() => {
    if (!open) return;
    function position() {
      const view = window.visualViewport;
      const panel = dialog.current!;
      panel.style.setProperty("--chat-height", (view?.height ?? innerHeight) + "px");
      panel.style.setProperty("--chat-top", (view?.offsetTop ?? 0) + "px");
      if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight;
    }
    position();
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      window.clearTimeout(hold.current);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [open]);

  function reset() {
    setDraft("");
    setPhoto("");
    setEditing(undefined);
    setPicker(false);
    setError("");
  }

  function show(src: string) {
    setFull(src);
    viewer.current?.showModal();
  }

  async function attach(file?: File) {
    if (!file || busy || locked || editing) return;
    setPicker(false);
    setError("");
    setBusy(true);
    try { setPhoto(await preparePhoto(file)); }
    catch (e) { setError(e instanceof Error ? e.message : "Fotoğraf eklenemedi."); }
    finally { setBusy(false); }
  }

  async function commit(action: "save" | "delete" | "undo", row?: Scratch) {
    if (busy || locked) return;
    const id = row?.id ?? crypto.randomUUID();
    const current = entries.find(entry => entry.id === id);
    if (row && (action === "undo" ? current : current?.updatedAt !== row.updatedAt || current.text !== row.text)) {
      setError("Mesaj değişti. Güncel kaydı kontrol et.");
      return;
    }
    const now = Date.now();
    const data: Scratch | null = action === "delete" ? null : action === "undo" ? row! : {
      ...(row ?? { sender }), id, text: draft.trim(), updatedAt: now, createdAt: row ? created(row) : now,
      ...(photo ? { photo: true } : {}),
    };
    if (data && !validScratch(data)) { setError("Bu mesaj kaydedilemiyor."); return; }
    setBusy(true);
    setMenu("");
    setError("");
    const adding = action === "save" && !row && !!photo;
    try {
      if (adding) await localPhoto(id, preview, photo);
      if (action !== "delete") stick.current = true;
      await save(id, data);
      if (action === "delete") setUndo(row);
      if (action === "undo") setUndo(undefined);
      if (action === "save") { reset(); if (!mobile) input.current?.focus(); }
    } catch (e) {
      if (adding) void localPhoto(id, preview, null).catch(() => {});
      setError(e instanceof Error ? e.message : "Mesaj kaydedilemedi. Tekrar dene.");
    } finally { setBusy(false); }
  }

  function edit(row: Scratch) {
    if (busy || locked || draft || photo || editing) return;
    setMenu("");
    setPicker(false);
    setEditing(row);
    setDraft(row.text);
    input.current?.focus();
  }

  function stopHold() { window.clearTimeout(hold.current); }

  return <>
    <button className="scratch-trigger" type="button" title="Yaz Dostum" aria-label="Yaz Dostum"
      aria-haspopup="dialog" aria-expanded={open} onClick={() => {
        onOpen?.();
        stick.current = true;
        dialog.current!.showModal();
        setOpen(true);
        if (!mobile) input.current?.focus();
      }}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 11.5a9 9 0 0 1-12.5 8.3L3 21l1.4-5.3A9 9 0 1 1 21 11.5Z"/><path d="M8 10h8m-8 4h5"/>
      </svg>
      {entries.length > 0 && <span className="scratch-dot" />}
    </button>
    {createPortal(<dialog className={"scratch-panel" + (mobile ? " scratch-sheet" : "") + (expanded ? " is-expanded" : "")}
      ref={dialog} aria-label="Yaz Dostum" onClose={() => { setOpen(false); setMenu(""); setPicker(false); setExpanded(false); setLimit(50); }}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void attach(e.dataTransfer.files[0]); }}
      onPaste={e => { const file = e.clipboardData.files[0]; if (file) { e.preventDefault(); void attach(file); } }}>
      <div className="scratch-inner">
        <header className="scratch-line scratch-top">
          <strong>Yaz Dostum</strong>
          <button type="button" aria-label={expanded ? "Küçült" : "Büyüt"} onClick={() => setExpanded(!expanded)}>
            <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2">
              <path d={expanded ? "M9 3v6H3m12 12v-6h6M3 9l6-6m6 18 6-6" : "M3 10V3h7m4 18h7v-7M3 3l7 7m4 4 7 7"}/>
            </svg>
          </button>
          <button type="button" aria-label="Yaz Dostum panelini kapat" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <div className="scratch-list" ref={list} role="log" aria-label="Mesajlar" onScroll={e => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 52;
        }}>
          {!rows.length && <div className="scratch-empty"><strong>Kendine bir mesaj bırak</strong>
            <span>Metin ve fotoğrafların bağlı cihazların arasında eşitlenir.</span></div>}
          {open && hiddenCount > 0 && <button type="button" className="scratch-more" onClick={() => {
            const el = list.current;
            const prevHeight = el?.scrollHeight ?? 0;
            stick.current = false;
            setLimit(n => n + 50);
            requestAnimationFrame(() => { if (el) el.scrollTop += el.scrollHeight - prevHeight; });
          }}>Daha eski mesajları göster ({hiddenCount})</button>}
          {open && visibleRows.map(row => <div key={row.id} className={"scratch-message" + (row.sender === sender ? " mine" : "")}
            onPointerDown={e => {
              stopHold();
              holdOpened.current = false;
              if (e.pointerType === "touch") hold.current = window.setTimeout(() => {
                holdOpened.current = true;
                setMenu(row.id);
              }, 480);
            }} onPointerUp={stopHold} onPointerCancel={stopHold} onPointerMove={stopHold}
            onClickCapture={e => {
              if (holdOpened.current) { e.stopPropagation(); holdOpened.current = false; }
            }}
            onContextMenu={e => { e.preventDefault(); setMenu(row.id); }}>
            <div className="scratch-meta">
              {row.sender === "mobile" ? "Telefon" : row.sender === "desktop" ? "Bilgisayar" : "Kayıt"}
              {" · "}{stamp.format(created(row))}
              <button type="button" aria-label="Mesaj seçenekleri" aria-expanded={menu === row.id}
                onClick={() => setMenu(menu === row.id ? "" : row.id)}>•••</button>
            </div>
            <div className="scratch-bubble">
              {row.photo && <Photo id={row.id} fetchPhoto={fetchPhoto} show={show} />}
              {row.text && <button type="button" className="scratch-text" onClick={() => edit(row)}>{row.text}</button>}
            </div>
            {menu === row.id && <div className="scratch-actions">
              {row.photo && <button type="button" onClick={e => {
                const src = e.currentTarget.closest(".scratch-message")?.querySelector("img")?.src;
                if (src) {
                  const link = document.createElement("a");
                  link.href = src;
                  link.download = "Yaz-Dostum.jpg";
                  link.click();
                  setMenu("");
                } else setError("Fotoğraf yüklenince tekrar dene.");
              }}>İndir</button>}
              {row.text && <button type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(row.text); setFeedback("Metin kopyalandı"); setMenu(""); }
                catch { setError("Panoya kopyalanamadı."); }
              }}>Kopyala</button>}
              <button type="button" disabled={!!(draft || editing || photo || busy || locked)} onClick={() => edit(row)}>Düzenle</button>
              <button type="button" aria-label="Kaydı sil" disabled={busy || locked || editing?.id === row.id}
                onClick={() => void commit("delete", row)}>Sil</button>
            </div>}
          </div>)}
        </div>
        {(error || locked) && <small role="alert">{locked ? "Yaz Dostum kayıtları okunamadı. Kayıtlar korunuyor." : error}</small>}
        {feedback && <small role="status">{feedback}</small>}
        {undo && <div className="scratch-line scratch-feedback" role="status">Mesaj silindi
          <button type="button" disabled={busy} onClick={() => void commit("undo", undo)}>Geri al</button>
        </div>}
        {(photo || editing) && <div className="scratch-line scratch-preview">
          {photo && <button type="button" onClick={() => show(jpegUrl(photo))}><img alt="Fotoğraf önizlemesi" src={jpegUrl(photo)} /></button>}
          <span>{editing ? "Mesaj düzenleniyor" : "Fotoğraf hazır"}</span>
          <button type="button" disabled={busy} onClick={() => editing ? reset() : setPhoto("")} aria-label="Vazgeç">×</button>
        </div>}
        {picker && <div className="scratch-actions">
          {mobile && <button type="button" onClick={() => camera.current?.click()}>Fotoğraf çek</button>}
          <button type="button" onClick={() => gallery.current?.click()}>{mobile ? "Galeriden seç" : "Fotoğraf seç"}</button>
        </div>}
        <form className="scratch-line scratch-compose" onSubmit={e => { e.preventDefault(); void commit("save", editing); }}>
          <button type="button" disabled={busy || locked || !!editing} aria-label="Fotoğraf ekle" aria-expanded={picker}
            onClick={() => mobile ? setPicker(!picker) : gallery.current?.click()}>+</button>
          <input ref={input} aria-label="Yaz Dostum metni" placeholder={photo ? "Açıklama ekle…" : "Bir şeyler yaz…"} maxLength={500}
            value={draft} readOnly={busy || locked} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (editing && e.key === "Escape") { e.preventDefault(); reset(); } }} />
          <button type="submit" disabled={busy || locked || !(draft.trim() || photo || editing?.photo)}
            aria-label={editing ? "Değişikliği kaydet" : "Gönder"}>
            {editing ? "✓" : <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinejoin="round">
              <path d="m3 3 18 9-18 9 3-9zM6 12h15"/></svg>}
          </button>
        </form>
        <input hidden type="file" ref={gallery} accept="image/*" onChange={e => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
        {mobile && <input hidden type="file" ref={camera} accept="image/*" capture="environment"
          onChange={e => { void attach(e.target.files?.[0]); e.target.value = ""; }} />}
      </div>
    </dialog>, document.body)}
    {createPortal(<dialog ref={viewer} className="scratch-viewer" aria-label="Fotoğraf" onClose={() => setFull("")}
      onClick={e => { if (e.target === e.currentTarget) viewer.current?.close(); }}>
      {full && <><img src={full} alt="Tam boy fotoğraf" /><div>
        <a href={full} download="Yaz-Dostum.jpg">İndir</a>
        <button type="button" onClick={() => viewer.current?.close()}>Kapat</button>
      </div></>}
    </dialog>, document.body)}
  </>;
}
