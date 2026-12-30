import { MobileAiChat, type ChatNavigate } from "./MobileAiChat";
import { getMobileDevPreviewAiMessages, isDevPreviewEnabled } from "./devPreview";
import type { MobileState } from "./store";
export type SendTabId = "media" | "ai";

interface MobileEvrenViewProps {
  onNavigate:ChatNavigate;
  sendTab: SendTabId;
  setSendTab: (tab: SendTabId) => void;
  state: MobileState;
  collection: React.ReactNode;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function MobileEvrenView({
  onNavigate,
  sendTab,
  setSendTab,
  state,
  collection,
  onNotice,
  onError,
}: MobileEvrenViewProps) {
  return (
    <section
      className={`phone-send-view${sendTab === "ai" ? " is-ai-tab" : ""}`}
      aria-label={sendTab === "media" ? "Koleksiyon" : "ACK AI"}
    >
      <div className="mobile-segmented-bar plan-toggle-bar">
        <button
          type="button"
          className={`segment-btn ${sendTab === "media" ? "is-active" : ""}`}
          onClick={() => setSendTab("media")}
        >
          Koleksiyon
        </button>
        <button
          type="button"
          className={`segment-btn ${sendTab === "ai" ? "is-active" : ""}`}
          onClick={() => setSendTab("ai")}
        >
          ACK AI
        </button>
      </div>

      {sendTab === "media" ? collection : (
        <MobileAiChat
          onNavigate={onNavigate}
          state={state}
          onNotice={onNotice}
          onError={onError}
          previewMessages={isDevPreviewEnabled() ? getMobileDevPreviewAiMessages() : undefined}
        />
      )}
    </section>
  );
}
