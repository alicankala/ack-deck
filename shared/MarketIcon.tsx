import type { MarketRateCode, MarketRateDef } from "./marketRates";
import "./marketIcon.css";

type Props = {
  code: MarketRateCode;
  type?: MarketRateDef["type"];
  variant?: "badge" | "inline";
  className?: string;
};

function toneFor(code: MarketRateCode, type?: MarketRateDef["type"]): MarketRateDef["type"] {
  if (type) return type;
  if (code === "GRA") return "gold";
  if (code === "BTC" || code === "ETH") return "crypto";
  if (code === "XU100") return "stock";
  return "fiat";
}

function MarketGlyph({ code }: { code: MarketRateCode }) {
  switch (code) {
    case "USD":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2.75v18.5" />
          <path d="M16.25 7.4c0-1.65-1.9-2.9-4.25-2.9s-4.25 1.2-4.25 2.9c0 4.1 8.5 2.05 8.5 6.7 0 1.8-1.9 3-4.25 3s-4.25-1.2-4.25-3" />
        </svg>
      );
    case "EUR":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17.2 6.8A6.3 6.3 0 0 0 6.9 11.4v1.2a6.3 6.3 0 0 0 10.3 4.6" />
          <path d="M4.5 10.1h9" />
          <path d="M4.5 13.9h7.8" />
        </svg>
      );
    case "GBP":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16.4 7.4a3.85 3.85 0 0 0-7.4 1.55v7.05c0 1.35-.6 2.35-2 3h10.4" />
          <path d="M6.4 12.6h7.2" />
        </svg>
      );
    case "GRA":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.5 18.5h15l-2.1-7H6.6l-2.1 7Z" />
          <path d="M8.7 14.7h6.6" />
          <path d="M12 4.5v2.8" />
          <path d="M7.8 6.4l1.4 1.9" />
          <path d="M16.2 6.4l-1.4 1.9" />
        </svg>
      );
    case "BTC":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7.5 5.5h5.7a3.2 3.2 0 0 1 0 6.4H7.5V5.5Z" />
          <path d="M7.5 11.9h6.5a3.3 3.3 0 0 1 0 6.6H7.5v-6.6Z" />
          <path d="M10 3v2.5M13.3 3v2.5M10 18.5V21M13.3 18.5V21" />
        </svg>
      );
    case "ETH":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2.75 6.4 12.1 12 15.35l5.6-3.25L12 2.75Z" />
          <path d="M6.6 14.3 12 21.25l5.4-6.95L12 17.55 6.6 14.3Z" />
        </svg>
      );
    case "XU100":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 19.5h16" />
          <path d="M6.5 16.5v-3.5" />
          <path d="M10.5 16.5v-6.5" />
          <path d="M14.5 16.5v-4.5" />
          <path d="M18.5 16.5v-9.5" />
        </svg>
      );
  }
}

export function MarketIcon({ code, type, variant = "badge", className = "" }: Props) {
  const tone = toneFor(code, type);
  return (
    <span
      className={`ack-market-icon is-${variant} is-${tone}${className ? ` ${className}` : ""}`}
      aria-hidden="true"
    >
      <MarketGlyph code={code} />
    </span>
  );
}
