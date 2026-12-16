import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { aiErrorMessage } from "../geminiClient";
import { recordAiUsage } from "../aiQuotaStore";
type Models = { fast: string; powerful: string };
export function GeminiModelSettings({ hasKey }: { hasKey: boolean }) {
  const [saved, setSaved] = useState<Models | null>(null), [draft, setDraft] = useState<Models | null>(null);
  const [busy, setBusy] = useState(false), [feedback, setFeedback] = useState("");
  const running = useRef(false);
  useEffect(() => { let active = true; void invoke<Models>("get_gemini_models").then(value => { if (active) { setSaved(value); setDraft(value); } }).catch(() => { if (active) setFeedback("Model ayarları okunamadı. Mevcut ayarlar korunuyor."); }); return () => { active = false; }; }, []);
  async function save() {
    if (!draft || running.current || !hasKey) return;
    running.current = true; setBusy(true); setFeedback("Modellerin gerçek yanıtı kontrol ediliyor…");
    try {
      const fastName = draft.fast.trim(), powerfulName = draft.powerful.trim();
      const tiers: Array<[string, "fast" | "powerful"]> = fastName === powerfulName ? [[fastName, "fast"]] : [[fastName, "fast"], [powerfulName, "powerful"]];
      for (const [modelName, tier] of tiers) {
        await invoke("test_gemini_model", { modelName });
        recordAiUsage(tier);
      }
      const settings = { fast: draft.fast.trim(), powerful: draft.powerful.trim() };
      await invoke("save_gemini_models", { settings }); setSaved(settings); setDraft(settings); setFeedback("İki model de yanıt verdi; model ayarları kaydedildi.");
    } catch (error) { setFeedback(aiErrorMessage(error) + " Mevcut model ayarları değiştirilmedi."); }
    finally { running.current = false; setBusy(false); }
  }
  return <div className="gemini-model-settings" style={{ marginTop: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--app-border)" }}><h3 style={{ fontSize: "1.05rem", margin: "0 0 0.5rem" }}>Model adlarını düzenle</h3><p className="task-hint">Hızlı ve Güçlü seçeneklerinin kullanacağı Gemini modelini belirle. Kaydetmeden önce kısa bir yanıt testi yapılır.</p>{draft && <div className="archive-form-grid"><label className="archive-field">Hızlı model<input value={draft.fast} maxLength={100} spellCheck={false} disabled={busy} onChange={e => setDraft({ ...draft, fast: e.target.value })} placeholder="gemini-3.5-flash-lite" /></label><label className="archive-field">Güçlü model<input value={draft.powerful} maxLength={100} spellCheck={false} disabled={busy} onChange={e => setDraft({ ...draft, powerful: e.target.value })} placeholder="gemini-3.8-flash" /></label></div>}<div className="settings-actions"><button type="button" className="button button-secondary" onClick={save} disabled={busy || !draft || !hasKey}>{busy ? "Test ediliyor…" : "Test et ve kaydet"}</button><button type="button" className="button button-secondary" disabled={busy || !saved} onClick={() => { setDraft(saved); setFeedback(""); }}>Değişiklikleri geri al</button></div>{!hasKey && <p className="task-hint">Önce Gemini API anahtarını kaydet.</p>}{feedback && <p role="status" className="feedback">{feedback}</p>}</div>;
}
