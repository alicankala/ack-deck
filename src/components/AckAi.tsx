import { desktopRecordQuery } from "../desktopAiRecords";
import { MarkdownText } from "./MarkdownText";
import { buildIntelligenceContext,localIntelligenceAnswer } from "../productIntelligence";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type KeyboardEvent, type SetStateAction } from "react";
import { getSavedAiModel, saveAiModel } from "../aiModelPreference";
import {
  aiErrorMessage,
  getGeminiKeyStatus,
  sendGeminiMessage,
  type AiMessage,
  type AiModel,
} from "../geminiClient";
import { chooseAiAttachment, attachmentError, previewAiImage, pasteAiImage, releaseAiAttachment, type AiAttachment } from "../aiAttachments";
import { localAiDestination } from "../localAiRouting";
import { Icon } from "./Icon";
import { collectAckContext, contextReferences, redactSecrets, SOURCE_LABELS } from "../ackIntegration";
import type { NavigationTarget } from "../navigation";
import { takeDashboardPrompt, type AiPromptHandoff } from "../aiPromptHandoff";
import { getAiQuotaUsage, type QuotaInfo } from "../aiQuotaStore";
import { AiQuotaMeter } from "./AiQuotaMeter";

type Props = {
  prefill?: { id: string; text: string; attachment?: AiAttachment };
  onPrefillConsumed?: () => void;
  blocked?: boolean;
  hidePageHeading?: boolean;
  onNewChat?: () => void;
  onBusyChange?: (busy: boolean) => void;
  messages: AiMessage[];
  onMessagesChange: Dispatch<SetStateAction<AiMessage[]>>;
  onOpenSettings: () => void;
  onNavigate: (target: NavigationTarget) => void;
  initialPrompt?: AiPromptHandoff;
  onPromptConsumed: (id: string) => void;
};

const starters = [
  { icon: "check", title: "Günümü planla", text: "Bugünkü görevlerim neler?", hint: "Görevlerine birlikte bakalım" },
  { icon: "spark", title: "Ders programım", text: "Bu haftaki ders programım nasıl?", hint: "Haftalık planını incele" },
  { icon: "layers", title: "Koleksiyonum", text: "Koleksiyonumda en yüksek puan verdiğim filmler hangileri?", hint: "Favorilerini keşfet" },
  { icon: "note", title: "Notlarımı bul", text: "Notlarımı listele.", hint: "Kayıtlarından devam et" },
] as const;

export function AckAi({ messages, onMessagesChange, onOpenSettings, onNavigate, initialPrompt, onPromptConsumed, onNewChat, onBusyChange, blocked = false, hidePageHeading = false, prefill, onPrefillConsumed }: Props) {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [draft, setDraft] = useState(prefill?.text ?? initialPrompt?.text ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [model, setModel] = useState<AiModel>(getSavedAiModel);
  const [attachment, setAttachment] = useState<AiAttachment | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState("");
  const [attaching, setAttaching] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo>(getAiQuotaUsage);
  useEffect(() => {
    const updateQuota = () => setQuota(getAiQuotaUsage());
    window.addEventListener("ack-ai-quota-changed", updateQuota);
    return () => window.removeEventListener("ack-ai-quota-changed", updateQuota);
  }, []);
  const attachmentRef = useRef<AiAttachment | null>(null);
  attachmentRef.current = attachment;
  useEffect(() => { if (prefill) {
    setDraft(prefill.text);
    if (prefill.attachment) {
      if (attachmentRef.current && attachmentRef.current.id !== prefill.attachment.id) void releaseAiAttachment(attachmentRef.current.id).catch(() => {});
      setAttachment(prefill.attachment); setAttachmentPreview("");
    }
    onPrefillConsumed?.();
  } }, [prefill?.id]);
  useEffect(() => () => { if (attachmentRef.current) void releaseAiAttachment(attachmentRef.current.id).catch(() => {}); }, []);
  async function addAttachment(file?: File) {
    if (sending || attaching) return; setAttaching(true);
    const requestId = generation.current;
    try { const next = file ? await pasteAiImage(file) : await chooseAiAttachment(); if (next) { if (requestId !== generation.current) { await releaseAiAttachment(next.id); return; } if (attachmentRef.current) await releaseAiAttachment(attachmentRef.current.id); setAttachment(next); setAttachmentPreview(""); if (next.mime.startsWith("image/")) { const preview = await previewAiImage(next.id).catch(() => ""); if (requestId === generation.current) setAttachmentPreview(preview); } } }
    catch (reason) { setError(attachmentError(reason)); } finally { setAttaching(false); }
  }
  function removeAttachment() { if (attachment) void releaseAiAttachment(attachment.id).catch(() => {}); setAttachment(null); setAttachmentPreview(""); }
  const sendBusy = useRef(false);
  const generation = useRef(0);
  const messagesRef = useRef<HTMLDivElement>(null);
  const consumedPrompt = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const preview = import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "1";
    (preview ? Promise.resolve(false) : getGeminiKeyStatus())
      .then((saved) => { if (active) setHasKey(saved); })
      .catch((reason: unknown) => { if (active) setError(aiErrorMessage(reason)); });
    return () => { active = false; generation.current++; };
  }, []);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);
  function isLocal(text: string) { try { return !!desktopRecordQuery(text)?.answer || !!localIntelligenceAnswer(text) || !!localAiDestination(text); } catch { return false; } }
  useEffect(() => {
    if (sendBusy.current) return;
    const text = takeDashboardPrompt(initialPrompt, hasKey || !!(initialPrompt && isLocal(initialPrompt.text)), consumedPrompt);
    if (text !== null) { onPromptConsumed(initialPrompt!.id); void sendText(text); }
  }, [hasKey, initialPrompt?.id]);

  useEffect(() => { onBusyChange?.(sending || attaching); return () => onBusyChange?.(false); }, [sending, attaching, onBusyChange]);

  function newChat() {
    generation.current += 1;
    if (onNewChat) onNewChat(); else onMessagesChange([]);
    setDraft("");
    removeAttachment();
    setError("");
    setSending(false);
    sendBusy.current = false;
    if (initialPrompt) { consumedPrompt.current = initialPrompt.id; onPromptConsumed(initialPrompt.id); }
  }

  function chooseModel(choice: AiModel) {
    setModel(choice);
    saveAiModel(choice);
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (initialPrompt) { consumedPrompt.current = initialPrompt.id; onPromptConsumed(initialPrompt.id); }
    await sendText(draft.trim() || (attachment ? "Bu ekteki içeriği incele." : ""));
  }
  async function sendText(text: string) {
    if (!text || sendBusy.current || attaching || blocked) return;
    const requestId = generation.current;
    const next: AiMessage[] = [...messages, { role: "user", text: redactSecrets(text), ...(attachment ? { attachments: [{ name: attachment.name, mime: attachment.mime, size: attachment.size }] } : {}) }];
    onMessagesChange(next);
    setDraft("");
    setError("");
    sendBusy.current = true;
    setSending(true);
    try {
      const destination = !attachment ? localAiDestination(text) : null;
      if (destination) { onMessagesChange([...next, { role: "model", text: "Yerel komut: ilgili sayfa açıldı." }]); onNavigate(destination); return; }
      const prevUserText = [...messages].reverse().find((m) => m.role === "user")?.text;
      const records = desktopRecordQuery(text, prevUserText);
      if (!attachment && records?.answer) {
        onMessagesChange([...next, { role: "model", text: records.answer, sources: records.sources, references: records.references }]);
        return;
      }
      const localAnswer=!attachment && !records?localIntelligenceAnswer(text):null;if(localAnswer){onMessagesChange([...next,{role:"model",text:localAnswer.answer,references:localAnswer.records}]);if(localAnswer.warnings.length)setError(localAnswer.warnings.join(" · "));return;}
      if (!hasKey) { setError("Gemini API anahtarını Ayarlar bölümünden ekleyin."); return; }
      const { context, warnings } = await collectAckContext(text, undefined, prevUserText, records?.evidence);
      if (requestId !== generation.current) return;
      const intelligence=!attachment?buildIntelligenceContext(text):null;
      const reply = await sendGeminiMessage(next, model, context, attachment ? [attachment.id] : []);
      if (requestId === generation.current) {
        removeAttachment();
        const bubbleText = redactSecrets(reply.text.trim());
        if (bubbleText) {
          onMessagesChange((current) => [...current, { role: "model", text: bubbleText, references:records?.references ?? intelligence?.records ?? contextReferences(context), sources: records?.sources.length ? records.sources : [...new Set(context.map((item) => item.source))] }]);
        }
        if (warnings.length) setError(warnings.join(" "));
      }
    } catch (reason) {
      if (requestId === generation.current) {
        const rawMsg = reason instanceof Error ? reason.message : aiErrorMessage(reason);
        if (/429|quota|resource_exhausted|rate\s*limit/i.test(rawMsg)) {
          setError(`⚠️ Google Gemini kullanım limitine ulaşıldı (${model === "fast" ? "Hızlı model: ~500/gün, 15/dk" : "Güçlü model: ~20/gün, 5/dk"}). Lütfen birkaç dakika bekleyin veya diğer modeli deneyin.`);
        } else if (rawMsg === "Mesaj çok uzun. Daha kısa bir mesaj yazın.") {
          setError(rawMsg);
        } else {
          setError(aiErrorMessage(reason));
        }
      }
    } finally {
      if (requestId === generation.current) { setSending(false); sendBusy.current = false; }
    }
  }


  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  const composerEl = (
    <div className="ai-composer-dock ai-capsule-dock">
      {(model === "fast" ? quota.fastRemaining <= 0 : quota.powerfulRemaining <= 0) && (
        <div className="ai-quota-alert-banner" role="alert">
          <Icon name="info" size={17} />
          <span>Seçili <strong>{model === "fast" ? "Hızlı" : "Güçlü"}</strong> modelin tahmini günlük ücretsiz kullanım kotası tükendi. Diğer modele geçebilirsiniz.</span>
        </div>
      )}
      {error && <div className="ai-error" role="alert"><Icon name="info" size={17} />{error}</div>}
      <form className="ai-composer ai-capsule-form" onSubmit={send}>
        {attachment && (
          <div className="ai-capsule-attachment" role="status">
            {attachmentPreview && <img className="ai-attachment-preview" src={attachmentPreview} alt="Gönderilecek görüntünün önizlemesi" />}
            <span className="ai-capsule-attachment-name">{attachment.name} · {Math.ceil(attachment.size / 1024)} KB</span>
            <button type="button" className="ai-capsule-attachment-remove" disabled={sending} onClick={removeAttachment} aria-label="Dosyayı kaldır">✕</button>
          </div>
        )}
        <label className="sr-only" htmlFor="ai-prompt">ACK AI mesajı</label>
        <textarea
          id="ai-prompt"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onPaste={event => {
            const file = Array.from(event.clipboardData.files).find(item => item.type.startsWith("image/"));
            if (file) { event.preventDefault(); void addAttachment(file); }
          }}
          onKeyDown={handleKeyDown}
          placeholder={hasKey ? "ACK AI'a sor..." : "Yerel komut yaz veya Ayarlar'dan Gemini anahtarı ekle..."}
          maxLength={8000}
          rows={2}
          disabled={sending}
        />
        <div className="ai-capsule-bottom">
          <button
            className="ai-capsule-attach-btn"
            type="button"
            disabled={blocked || sending || attaching}
            onClick={() => void addAttachment()}
            title="Dosya ekle (PNG, JPEG, WebP, PDF, TXT · maks 8 MB)"
            aria-label="Dosya ekle"
          >
            {attaching ? "…" : "+"}
          </button>
          <div className="ai-capsule-right">
            <label className="ai-capsule-model">
              <span className="sr-only">Yanıt modeli</span>
              <select value={model} onChange={event => chooseModel(event.target.value as AiModel)} disabled={sending || blocked}>
                <option value="fast">⚡ Hızlı</option>
                <option value="powerful">🧠 Güçlü</option>
              </select>
            </label>
            <button
              className="ai-capsule-send-btn"
              type="submit"
              disabled={blocked || sending || attaching || (!draft.trim() && !attachment)}
              aria-label="Gönder"
              title="Gönder (Enter)"
            >
              ↑
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  return <div className="ai-page ai-minimal-page">
    {!hidePageHeading && (
      <header className="feature-heading ai-heading">
        <div className="ai-page-title"><span className="ai-page-mark"><Icon name="spark" size={24}/></span><div><h1>ACK AI</h1><p>Düşün, planla, harekete geç.</p></div></div>
        <div className="ai-heading-tools" style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <AiQuotaMeter />
          {!onNewChat && <button className="button button-secondary" type="button" onClick={newChat} disabled={blocked || attaching || (messages.length === 0 && !draft && !error)}>
            <Icon name="plus" size={17} /> Yeni sohbet
          </button>}
        </div>
      </header>
    )}
    <section className={`ai-panel ai-minimal-panel ${messages.length === 0 ? "is-empty-chat" : ""}`} aria-label="ACK AI sohbeti">
      {messages.length === 0 ? (
        <div className="ai-hero-center">
          <div className="ai-hero-heading">
            <span className="ai-hero-mark" aria-hidden="true"><Icon name="spark" size={24} /></span>
            <h2>Nereden başlayalım?</h2>
          </div>
          {composerEl}
          <div className="ai-starter-pills">
            {starters.map(starter => (
              <button
                type="button"
                className="ai-starter-pill"
                key={starter.title}
                disabled={blocked || sending || attaching}
                onClick={() => { setDraft(starter.text); document.getElementById("ai-prompt")?.focus(); }}
              >
                <Icon name={starter.icon} size={15} />
                <span>{starter.title}</span>
              </button>
            ))}
          </div>
          {hasKey === false && (
            <div className="ai-connect-pill">
              <span>Yerel komutlar hazır · Serbest sohbet için</span>
              <button type="button" onClick={onOpenSettings}>Gemini anahtarını bağla</button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="ai-messages ai-minimal-messages" ref={messagesRef} aria-live="polite">
            <div className="ai-messages-inner">
              {messages.map((message, index) => <div className={"ai-message " + message.role} key={index}>
                <span className="ai-avatar">{message.role === "user" ? "S" : <Icon name="spark" size={16} />}</span>
                <div className="ai-message-body"><span className="ai-message-label">{message.role === "user" ? "Sen" : "ACK AI"}</span><div className="ai-bubble">{message.role === "user" ? message.text : <MarkdownText text={message.text}/>}</div>{message.attachments?.map((file, i) => <small className="ai-source" key={i}>Ek: {file.name} · {file.mime} · {Math.ceil(file.size / 1024)} KB</small>)}{!!message.sources?.length && <small className="ai-source">ACKDeck verileri kullanıldı: {message.sources.map((source) => SOURCE_LABELS[source]).join(", ")}</small>}{!!message.references?.length&&<div className="ai-record-links">{message.references.map(ref=><button key={ref.source+ref.id} type="button" onClick={()=>onNavigate({page:ref.source as NavigationTarget["page"],id:ref.id})}>{ref.label}</button>)}</div>}</div>
              </div>)}
              {sending && <div className="ai-message model"><span className="ai-avatar"><Icon name="spark" size={16} /></span><div className="ai-message-body"><span className="ai-message-label">ACK AI</span><div className="ai-bubble ai-loading" role="status">Yanıt hazırlanıyor<span className="loading-dots">...</span></div></div></div>}
            </div>
          </div>
          {composerEl}
        </>
      )}
    </section>
  </div>;
}
