import { useRef, useState, type ChangeEvent } from "react";
import { formatSize } from "../fileConverterEngine";
import { extractPdfPages, getPdfPageCount, mergePdfFiles } from "./pdfToolsEngine";

type PdfEntry = { id: string; file: File };

type Props = {
  busy: boolean;
  setBusy: (v: boolean) => void;
  setMessage: (msg: { text: string; type: "success" | "error" | "info" } | null) => void;
  downloadBlob: (blob: Blob, filename: string) => void;
};

export function PdfToolsTab({ busy, setBusy, setMessage, downloadBlob }: Props) {
  const [subMode, setSubMode] = useState<"merge" | "split">("merge");
  const [mergeFiles, setMergeFiles] = useState<PdfEntry[]>([]);
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitPageCount, setSplitPageCount] = useState<number | null>(null);
  const [rangeText, setRangeText] = useState("1-2");
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const splitInputRef = useRef<HTMLInputElement>(null);

  function handleMergeSelect(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []).filter((f) =>
      f.name.toLowerCase().endsWith(".pdf") || f.type === "application/pdf",
    );
    if (picked.length > 0) {
      setMergeFiles((prev) => [
        ...prev,
        ...picked.map((file) => ({ id: crypto.randomUUID(), file })),
      ]);
      setMessage(null);
    }
    e.target.value = "";
  }

  function moveMergeFile(idx: number, dir: -1 | 1) {
    const next = idx + dir;
    if (next < 0 || next >= mergeFiles.length) return;
    const copy = [...mergeFiles];
    const [item] = copy.splice(idx, 1);
    copy.splice(next, 0, item);
    setMergeFiles(copy);
  }

  async function runMerge() {
    if (mergeFiles.length < 2) {
      setMessage({ text: "Birleştirmek için en az 2 PDF seçin.", type: "error" });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const blob = await mergePdfFiles(mergeFiles.map((x) => x.file));
      downloadBlob(blob, "birlesik-belge.pdf");
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : "PDF birleştirme başarısız oldu.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSplitSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setSplitFile(file);
    setSplitPageCount(null);
    setMessage(null);
    try {
      const count = await getPdfPageCount(file);
      setSplitPageCount(count);
      setRangeText(count > 1 ? `1-${Math.min(2, count)}` : "1");
    } catch {
      setMessage({ text: "PDF okunamadı. Şifreli veya bozuk olabilir.", type: "error" });
    }
  }

  async function runSplit() {
    if (!splitFile) return;
    setBusy(true);
    setMessage(null);
    try {
      const { blob, pageCount } = await extractPdfPages(splitFile, rangeText);
      const base = splitFile.name.replace(/\.pdf$/i, "");
      downloadBlob(blob, `${base}-sayfalar.pdf`);
      setMessage({ text: `${pageCount} sayfa ayrılıp indirildi.`, type: "success" });
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : "Sayfa ayırma başarısız oldu.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="converter-pdf-section">
      <div className="converter-sub-tabs" role="tablist" aria-label="PDF işlemleri">
        <button
          type="button"
          role="tab"
          aria-selected={subMode === "merge"}
          className={`converter-sub-tab ${subMode === "merge" ? "is-active" : ""}`}
          onClick={() => { setSubMode("merge"); setMessage(null); }}
        >
          PDF Birleştir
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subMode === "split"}
          className={`converter-sub-tab ${subMode === "split" ? "is-active" : ""}`}
          onClick={() => { setSubMode("split"); setMessage(null); }}
        >
          Sayfa Ayır
        </button>
      </div>

      {subMode === "merge" ? (
        <div>
          <div
            className="converter-dropzone"
            onClick={() => mergeInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") mergeInputRef.current?.click(); }}
          >
            <input
              ref={mergeInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              style={{ display: "none" }}
              onChange={handleMergeSelect}
            />
            <div className="dropzone-empty">
              <span className="dropzone-icon">📄</span>
              <strong>Birleştirilecek PDF dosyalarını seç</strong>
              <p>Birden fazla PDF ekleyip sırasını ayarlayarak tek dosya oluştur.</p>
              <span className="dropzone-btn">PDF Ekle</span>
            </div>
          </div>

          {mergeFiles.length > 0 && (
            <div className="converter-pdf-list">
              {mergeFiles.map((item, idx) => (
                <div key={item.id} className="converter-pdf-item">
                  <div className="converter-pdf-item-meta">
                    <strong>{idx + 1}. {item.file.name}</strong>
                    <span>{formatSize(item.file.size)}</span>
                  </div>
                  <div className="converter-pdf-item-actions">
                    <button
                      type="button"
                      className="converter-pdf-mini-btn"
                      disabled={idx === 0}
                      onClick={() => moveMergeFile(idx, -1)}
                      title="Yukarı taşı"
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      className="converter-pdf-mini-btn"
                      disabled={idx === mergeFiles.length - 1}
                      onClick={() => moveMergeFile(idx, 1)}
                      title="Aşağı taşı"
                    >
                      ▼
                    </button>
                    <button
                      type="button"
                      className="converter-pdf-mini-btn"
                      onClick={() => setMergeFiles((prev) => prev.filter((x) => x.id !== item.id))}
                      title="Kaldır"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="button button-primary"
                disabled={busy || mergeFiles.length < 2}
                onClick={() => void runMerge()}
                style={{ width: "100%", marginTop: "0.45rem", justifyContent: "center" }}
              >
                {busy ? "Birleştiriliyor..." : `${mergeFiles.length} PDF'i Birleştir ve İndir`}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div>
          <div
            className="converter-dropzone"
            onClick={() => splitInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") splitInputRef.current?.click(); }}
          >
            <input
              ref={splitInputRef}
              type="file"
              accept=".pdf,application/pdf"
              style={{ display: "none" }}
              onChange={(e) => void handleSplitSelect(e)}
            />
            <div className="dropzone-empty">
              <span className="dropzone-icon">✂️</span>
              <strong>{splitFile ? splitFile.name : "Sayfa ayrılacak PDF dosyasını seç"}</strong>
              <p>
                {splitFile
                  ? `${formatSize(splitFile.size)}${splitPageCount ? ` · Toplam ${splitPageCount} sayfa` : ""}`
                  : "İstediğin sayfaları seçip ayrı bir PDF olarak indir."}
              </p>
              <span className="dropzone-btn">{splitFile ? "Başka PDF Seç" : "PDF Seç"}</span>
            </div>
          </div>

          {splitFile && (
            <div className="converter-batch-options">
              <label className="converter-batch-field" style={{ flex: 1, minWidth: "180px" }}>
                <span>Alınacak sayfalar (ör. 1-3, 5)</span>
                <input
                  type="text"
                  value={rangeText}
                  onChange={(e) => setRangeText(e.target.value)}
                  placeholder="1-3, 5"
                />
              </label>
              <button
                type="button"
                className="button button-primary"
                disabled={busy || !rangeText.trim()}
                onClick={() => void runSplit()}
              >
                {busy ? "Ayrılıyor..." : "Sayfaları İndir"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
