import { PDFDocument } from "pdf-lib";

export function parsePageRanges(input: string, totalPages: number): number[] {
  const clean = input.trim();
  if (!clean) {
    throw new Error("Sayfa aralığı girin (ör. 1-3, 5).");
  }
  const indices: number[] = [];
  const seen = new Set<number>();

  for (const rawPart of clean.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part.includes("-")) {
      const [startStr, endStr, extra] = part.split("-");
      if (extra !== undefined) {
        throw new Error(`Geçersiz aralık: "${part}"`);
      }
      const start = Number(startStr.trim());
      const end = Number(endStr.trim());
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > totalPages) {
        throw new Error(`Geçersiz sayfa aralığı: "${part}" (1–${totalPages} arası olmalı).`);
      }
      for (let p = start; p <= end; p++) {
        const idx = p - 1;
        if (!seen.has(idx)) {
          seen.add(idx);
          indices.push(idx);
        }
      }
    } else {
      const page = Number(part);
      if (!Number.isInteger(page) || page < 1 || page > totalPages) {
        throw new Error(`Geçersiz sayfa numarası: "${part}" (1–${totalPages} arası olmalı).`);
      }
      const idx = page - 1;
      if (!seen.has(idx)) {
        seen.add(idx);
        indices.push(idx);
      }
    }
  }

  if (indices.length === 0) {
    throw new Error("Geçerli bir sayfa numarası bulunamadı.");
  }
  return indices;
}

export async function getPdfPageCount(file: File): Promise<number> {
  const bytes = await file.arrayBuffer();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return doc.getPageCount();
}

export async function mergePdfFiles(files: File[]): Promise<Blob> {
  if (files.length < 2) {
    throw new Error("Birleştirmek için en az 2 PDF dosyası seçin.");
  }
  const merged = await PDFDocument.create();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const copied = await merged.copyPages(doc, doc.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  const out = await merged.save();
  return new Blob([out.buffer as ArrayBuffer], { type: "application/pdf" });
}

export async function extractPdfPages(
  file: File,
  rangeText: string,
): Promise<{ blob: Blob; pageCount: number }> {
  const bytes = await file.arrayBuffer();
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const indices = parsePageRanges(rangeText, total);
  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(src, indices);
  for (const page of copied) {
    outDoc.addPage(page);
  }
  const out = await outDoc.save();
  return {
    blob: new Blob([out.buffer as ArrayBuffer], { type: "application/pdf" }),
    pageCount: indices.length,
  };
}
