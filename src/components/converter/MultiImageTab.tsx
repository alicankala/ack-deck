import { useState, type ChangeEvent, type RefObject } from "react";
import {
  convertDataUrlImage,
  formatSize,
  type ImageItem,
} from "../fileConverterEngine";

type BatchConvertedItem = {
  id: string;
  fileName: string;
  blob: Blob;
  originalSize: number;
  newSize: number;
};

type Props = {
  multiImages: ImageItem[];
  setMultiImages: (items: ImageItem[]) => void;
  multiFileInputRef: RefObject<HTMLInputElement | null>;
  handleMultiImageFiles: (e: ChangeEvent<HTMLInputElement>) => void;
  moveMultiImage: (idx: number, dir: -1 | 1) => void;
  removeMultiImage: (id: string) => void;
  generateMultiImagePdf: () => Promise<void>;
  busy: boolean;
  setBusy: (v: boolean) => void;
  progressText: string;
  setMessage: (msg: { text: string; type: "success" | "error" | "info" } | null) => void;
  downloadBlob: (blob: Blob, filename: string) => void;
};

export function MultiImageTab({
  multiImages,
  setMultiImages,
  multiFileInputRef,
  handleMultiImageFiles,
  moveMultiImage,
  removeMultiImage,
  generateMultiImagePdf,
  busy,
  setBusy,
  progressText,
  setMessage,
  downloadBlob,
}: Props) {
  const [actionMode, setActionMode] = useState<"pdf" | "batch">("pdf");
  const [batchFormat, setBatchFormat] = useState<"jpg" | "png" | "webp">("webp");
  const [batchQuality, setBatchQuality] = useState(0.85);
  const [batchResize, setBatchResize] = useState("original");
  const [batchResults, setBatchResults] = useState<BatchConvertedItem[]>([]);

  async function runBatchConvert() {
    if (multiImages.length === 0) return;
    setBusy(true);
    setMessage(null);
    setBatchResults([]);
    try {
      const done: BatchConvertedItem[] = [];
      for (const item of multiImages) {
        const res = await convertDataUrlImage(item, batchFormat, batchQuality, batchResize);
        done.push({ id: item.id, ...res });
      }
      setBatchResults(done);
      setMessage({ text: `${done.length} görsel ${batchFormat.toUpperCase()} formatına dönüştürüldü.`, type: "success" });
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : "Toplu görsel dönüştürme başarısız oldu.",
        type: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  function downloadAllBatch() {
    batchResults.forEach((item, idx) => {
      window.setTimeout(() => downloadBlob(item.blob, item.fileName), idx * 180);
    });
  }

  return (
    <div className="converter-multi-image-section">
      <div className="converter-sub-tabs" role="tablist" aria-label="Görsel işlem modu">
        <button
          type="button"
          role="tab"
          aria-selected={actionMode === "pdf"}
          className={`converter-sub-tab ${actionMode === "pdf" ? "is-active" : ""}`}
          onClick={() => setActionMode("pdf")}
        >
          Tek PDF Yap
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={actionMode === "batch"}
          className={`converter-sub-tab ${actionMode === "batch" ? "is-active" : ""}`}
          onClick={() => setActionMode("batch")}
        >
          Toplu Çevir
        </button>
      </div>

      <div
        className="multi-image-dropzone"
        onClick={() => multiFileInputRef.current?.click()}
        style={{ border: "2px dashed var(--app-border)", padding: "1.15rem", borderRadius: "0.75rem", textAlign: "center", cursor: "pointer", background: "var(--app-field)" }}
      >
        <input
          type="file"
          ref={multiFileInputRef}
          style={{ display: "none" }}
          multiple
          accept="image/*"
          onChange={(e) => {
            setBatchResults([]);
            handleMultiImageFiles(e);
          }}
        />
        <span style={{ fontSize: "1.8rem", display: "block", marginBottom: "0.25rem" }}>📸</span>
        <strong style={{ fontSize: "0.92rem", display: "block" }}>
          {actionMode === "pdf" ? "PDF'e Dönüştürülecek Görselleri Ekle" : "Toplu Çevrilecek Görselleri Ekle"}
        </strong>
        <p style={{ margin: "0.2rem 0 0", fontSize: "0.78rem", color: "var(--app-secondary)" }}>
          {actionMode === "pdf"
            ? "Birden çok görsel seçebilirsin; her biri PDF'te bir sayfa olur."
            : "Birden çok görseli tek seferde JPG, PNG veya WebP yapıp boyutunu küçült."}
        </p>
      </div>

      {multiImages.length > 0 && (
        <div style={{ marginTop: "0.85rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.55rem" }}>
            <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>
              Yüklenen Görseller ({multiImages.length} adet):
            </span>
            <button
              type="button"
              className="dashboard-text-button"
              onClick={() => { setMultiImages([]); setBatchResults([]); }}
              style={{ color: "var(--app-danger)", fontSize: "0.78rem" }}
            >
              Tümünü Temizle
            </button>
          </div>

          <div className="multi-images-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: "0.55rem", maxHeight: "210px", overflowY: "auto", padding: "0.5rem", background: "var(--app-field)", borderRadius: "0.6rem", border: "1px solid var(--app-border)" }}>
            {multiImages.map((img, idx) => (
              <div key={img.id} className="multi-img-card" style={{ position: "relative", background: "var(--app-surface)", borderRadius: "0.5rem", padding: "0.35rem", border: "1px solid var(--app-border)", textAlign: "center" }}>
                <img src={img.dataUrl} alt={img.name} style={{ width: "100%", height: "72px", objectFit: "cover", borderRadius: "0.3rem", display: "block" }} />
                <span style={{ display: "block", fontSize: "0.71rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: "0.25rem" }} title={img.name}>
                  {idx + 1}. {img.name}
                </span>
                <div style={{ display: "flex", justifyContent: "center", gap: "0.3rem", marginTop: "0.25rem" }}>
                  <button type="button" onClick={(e) => { e.stopPropagation(); moveMultiImage(idx, -1); }} disabled={idx === 0} style={{ border: "none", background: "transparent", color: "var(--app-text)", cursor: "pointer", fontSize: "0.78rem", padding: "0 0.2rem" }} title="Öne taşı">◀</button>
                  <button type="button" onClick={(e) => { e.stopPropagation(); removeMultiImage(img.id); setBatchResults([]); }} style={{ border: "none", background: "transparent", color: "var(--app-danger)", cursor: "pointer", fontSize: "0.78rem", padding: "0 0.2rem" }} title="Kaldır">✕</button>
                  <button type="button" onClick={(e) => { e.stopPropagation(); moveMultiImage(idx, 1); }} disabled={idx === multiImages.length - 1} style={{ border: "none", background: "transparent", color: "var(--app-text)", cursor: "pointer", fontSize: "0.78rem", padding: "0 0.2rem" }} title="Arkaya taşı">▶</button>
                </div>
              </div>
            ))}
          </div>

          {actionMode === "pdf" ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => void generateMultiImagePdf()}
              disabled={busy}
              style={{ width: "100%", marginTop: "0.85rem", justifyContent: "center", padding: "0.65rem", fontSize: "0.9rem" }}
            >
              {busy ? progressText || "İşleniyor..." : `📑 ${multiImages.length} Görseli Tek PDF Olarak İndir`}
            </button>
          ) : (
            <>
              <div className="converter-batch-options">
                <label className="converter-batch-field">
                  <span>Hedef Format</span>
                  <select value={batchFormat} onChange={(e) => setBatchFormat(e.target.value as "jpg" | "png" | "webp")}>
                    <option value="webp">WebP (.webp)</option>
                    <option value="jpg">JPG (.jpg)</option>
                    <option value="png">PNG (.png)</option>
                  </select>
                </label>

                {batchFormat !== "png" && (
                  <label className="converter-batch-field">
                    <span>Kalite ({Math.round(batchQuality * 100)}%)</span>
                    <input
                      type="range"
                      min="0.5"
                      max="1"
                      step="0.05"
                      value={batchQuality}
                      onChange={(e) => setBatchQuality(Number(e.target.value))}
                    />
                  </label>
                )}

                <label className="converter-batch-field">
                  <span>Maks. Genişlik</span>
                  <select value={batchResize} onChange={(e) => setBatchResize(e.target.value)}>
                    <option value="original">Orijinal</option>
                    <option value="1920">1920 px</option>
                    <option value="1280">1280 px</option>
                    <option value="800">800 px</option>
                  </select>
                </label>
              </div>

              <button
                type="button"
                className="button button-primary"
                onClick={() => void runBatchConvert()}
                disabled={busy}
                style={{ width: "100%", marginTop: "0.75rem", justifyContent: "center", padding: "0.65rem", fontSize: "0.9rem" }}
              >
                {busy ? "Dönüştürülüyor..." : `🖼️ ${multiImages.length} Görseli ${batchFormat.toUpperCase()} Olarak Çevir`}
              </button>

              {batchResults.length > 0 && (
                <div className="converter-pdf-list">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "0.8rem", fontWeight: 600 }}>Hazır Dosyalar ({batchResults.length})</span>
                    <button type="button" className="button button-secondary" onClick={downloadAllBatch} style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}>
                      Tümünü İndir
                    </button>
                  </div>
                  {batchResults.map((res) => (
                    <div key={res.id} className="converter-pdf-item">
                      <div className="converter-pdf-item-meta">
                        <strong>{res.fileName}</strong>
                        <span>{formatSize(res.originalSize)} → {formatSize(res.newSize)}</span>
                      </div>
                      <button
                        type="button"
                        className="converter-pdf-mini-btn"
                        onClick={() => downloadBlob(res.blob, res.fileName)}
                      >
                        İndir
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
