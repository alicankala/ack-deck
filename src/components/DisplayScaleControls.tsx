import { useState } from "react";
import { useDisplayScale } from "../DisplayScale";
import { DISPLAY_SCALES } from "../displayScaleStore";

export function DisplayScaleControls() {
  const display = useDisplayScale();
  const [feedback, setFeedback] = useState("");
  const minScale = DISPLAY_SCALES[0];
  const maxScale = DISPLAY_SCALES[DISPLAY_SCALES.length - 1];

  function notify(msg: string) {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(""), 2400);
  }

  return (
    <div className="display-scale-embedded">
      <div className="display-scale-row">
        <div className="display-scale-head">
          <strong>Arayüz Ölçeği</strong>
          <small>
            Geçerli ekran: {display.label || "Birincil Ekran"} · Ctrl + Tekerlek
          </small>
        </div>
        <div className="display-scale-controls">
          <div className="display-scale-stepper" role="group" aria-label="Arayüz ölçeği ayarı">
            <button
              type="button"
              className="button button-secondary display-scale-step-btn"
              disabled={!display.key || display.scale <= minScale}
              onClick={() => notify(display.step(-1) ? "Ekran ölçeği güncellendi." : "Ölçek değiştirilemedi.")}
              aria-label="Ölçeği küçült"
              title="Küçült"
            >
              −
            </button>
            <span className="display-scale-readout" aria-live="polite">%{display.scale}</span>
            <button
              type="button"
              className="button button-secondary display-scale-step-btn"
              disabled={!display.key || display.scale >= maxScale}
              onClick={() => notify(display.step(1) ? "Ekran ölçeği güncellendi." : "Ölçek değiştirilemedi.")}
              aria-label="Ölçeği büyüt"
              title="Büyüt"
            >
              +
            </button>
          </div>
          <button
            className="button button-secondary display-scale-reset-btn"
            type="button"
            disabled={!display.key || display.scale === 100}
            onClick={() => notify(display.change(null) ? "Varsayılan ölçeğe (%100) dönüldü." : "Ölçek sıfırlanamadı.")}
          >
            Sıfırla
          </button>
        </div>
      </div>
      {feedback && <p role="status" className="feedback display-scale-feedback">{feedback}</p>}
    </div>
  );
}
