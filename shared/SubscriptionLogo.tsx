import { useState } from "react";

type BrandSpec = {
  id: string;
  match: RegExp;
  bg: string;
  fg: string;
  glyph: string;
};

const BRANDS: BrandSpec[] = [
  { id: "netflix", match: /\bnetflix\b/i, bg: "#E50914", fg: "#FFFFFF", glyph: "N" },
  { id: "youtube", match: /\byoutube\b|\byt\s*premium\b/i, bg: "#FF0000", fg: "#FFFFFF", glyph: "▶" },
  { id: "spotify", match: /\bspotify\b/i, bg: "#1DB954", fg: "#0A1410", glyph: "♫" },
  { id: "disney", match: /\bdisney\b/i, bg: "#113CCF", fg: "#FFFFFF", glyph: "D+" },
  { id: "amazon", match: /\bamazon\b|\bprime\b/i, bg: "#00A8E1", fg: "#FFFFFF", glyph: "a" },
  { id: "apple", match: /\bapple\b|\bicloud\b/i, bg: "#2C2F36", fg: "#F8FAFC", glyph: "" },
  { id: "max", match: /\bblutv\b|\bhbo\b|\bmax\b/i, bg: "#002BE7", fg: "#FFFFFF", glyph: "M" },
  { id: "exxen", match: /\bexxen\b/i, bg: "#FACC15", fg: "#111827", glyph: "EX" },
  { id: "gain", match: /\bgain\b/i, bg: "#E11D48", fg: "#FFFFFF", glyph: "G" },
  { id: "mubi", match: /\bmubi\b/i, bg: "#1E293B", fg: "#F8FAFC", glyph: "MU" },
  { id: "tod", match: /\btod\b|\bbein\b/i, bg: "#6D28D9", fg: "#FFFFFF", glyph: "T" },
  { id: "ssport", match: /\bs\s*sport\b/i, bg: "#DC2626", fg: "#FFFFFF", glyph: "S+" },
  { id: "twitch", match: /\btwitch\b/i, bg: "#9146FF", fg: "#FFFFFF", glyph: "Tw" },
  { id: "chatgpt", match: /\bchatgpt\b|\bopenai\b/i, bg: "#10A37F", fg: "#FFFFFF", glyph: "AI" },
  { id: "claude", match: /\bclaude\b|\banthropic\b/i, bg: "#D97757", fg: "#FFFFFF", glyph: "Cl" },
  { id: "gemini", match: /\bgemini\b|\bgoogle\s*one\b|\bgoogle\b/i, bg: "#2563EB", fg: "#FFFFFF", glyph: "G" },
  { id: "cursor", match: /\bcursor\b/i, bg: "#0EA5E9", fg: "#FFFFFF", glyph: "Cu" },
  { id: "github", match: /\bgithub\b|\bcopilot\b/i, bg: "#24292F", fg: "#FFFFFF", glyph: "GH" },
  { id: "vercel", match: /\bvercel\b/i, bg: "#111827", fg: "#FFFFFF", glyph: "▲" },
  { id: "cloudflare", match: /\bcloudflare\b/i, bg: "#F38020", fg: "#FFFFFF", glyph: "CF" },
  { id: "notion", match: /\bnotion\b/i, bg: "#1F2937", fg: "#FFFFFF", glyph: "N" },
  { id: "figma", match: /\bfigma\b/i, bg: "#A259FF", fg: "#FFFFFF", glyph: "F" },
  { id: "adobe", match: /\badobe\b|\bphotoshop\b|\bcreative\s*cloud\b/i, bg: "#ED2224", fg: "#FFFFFF", glyph: "Ad" },
  { id: "canva", match: /\bcanva\b/i, bg: "#00C4CC", fg: "#FFFFFF", glyph: "C" },
  { id: "microsoft", match: /\bmicrosoft\b|\boffice\b|\bonedrive\b/i, bg: "#0078D4", fg: "#FFFFFF", glyph: "Ms" },
  { id: "dropbox", match: /\bdropbox\b/i, bg: "#0061FF", fg: "#FFFFFF", glyph: "Db" },
  { id: "steam", match: /\bsteam\b/i, bg: "#1B2838", fg: "#66C0F4", glyph: "St" },
  { id: "playstation", match: /\bplaystation\b|\bps\s*plus\b|\bpsn\b/i, bg: "#0070D1", fg: "#FFFFFF", glyph: "PS" },
  { id: "xbox", match: /\bxbox\b|\bgame\s*pass\b/i, bg: "#107C10", fg: "#FFFFFF", glyph: "Xb" },
  { id: "discord", match: /\bdiscord\b|\bnitro\b/i, bg: "#5865F2", fg: "#FFFFFF", glyph: "Di" },
  { id: "x", match: /\btwitter\b|\bx\s*premium\b/i, bg: "#111827", fg: "#FFFFFF", glyph: "𝕏" },
  { id: "telegram", match: /\btelegram\b/i, bg: "#229ED9", fg: "#FFFFFF", glyph: "Tg" },
  { id: "linkedin", match: /\blinkedin\b/i, bg: "#0A66C2", fg: "#FFFFFF", glyph: "in" },
  { id: "turkcell", match: /\bturkcell\b|\bsuperonline\b|\bfizy\b|\btv\+/i, bg: "#FFC900", fg: "#1E293B", glyph: "TC" },
  { id: "vodafone", match: /\bvodafone\b/i, bg: "#E60000", fg: "#FFFFFF", glyph: "Vf" },
  { id: "turktelekom", match: /\bt[uü]rk\s*telekom\b|\bttnet\b/i, bg: "#0054A6", fg: "#FFFFFF", glyph: "TT" },
  { id: "turknet", match: /\bturknet\b/i, bg: "#0066FF", fg: "#FFFFFF", glyph: "TN" },
  { id: "hepsiburada", match: /\bhepsiburada\b|\bhepsipremium\b/i, bg: "#FF6000", fg: "#FFFFFF", glyph: "HB" },
  { id: "trendyol", match: /\btrendyol\b/i, bg: "#F27A1A", fg: "#FFFFFF", glyph: "TY" },
  { id: "yemeksepeti", match: /\byemeksepeti\b/i, bg: "#FA0050", fg: "#FFFFFF", glyph: "YS" },
  { id: "getir", match: /\bgetir\b/i, bg: "#5D3EBC", fg: "#FFD300", glyph: "Ge" },
  { id: "duolingo", match: /\bduolingo\b/i, bg: "#58CC02", fg: "#FFFFFF", glyph: "Du" },
  { id: "audible", match: /\baudible\b|\bstorytel\b/i, bg: "#F97316", fg: "#FFFFFF", glyph: "Au" },
];

export function matchSubscriptionBrand(name: string, website?: string): BrandSpec | null {
  const haystack = `${name} ${website ?? ""}`;
  for (const brand of BRANDS) {
    if (brand.match.test(haystack)) return brand;
  }
  return null;
}

function resolveFaviconProxyUrl(website?: string): string | null {
  if (!website || !website.trim()) return null;
  try {
    const parsed = new URL(website.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) return null;
    const target = `https://${host}/apple-touch-icon.png`;
    const loc = (globalThis as { location?: { hostname?: string } }).location;
    const isWorkersOrigin = Boolean(loc?.hostname?.endsWith(".workers.dev"));
    return isWorkersOrigin
      ? `/api/image-proxy?url=${encodeURIComponent(target)}`
      : `https://ack-deck-phone.ack-deck-cloud.workers.dev/api/image-proxy?url=${encodeURIComponent(target)}`;
  } catch {
    return null;
  }
}

export function SubscriptionLogo({
  name,
  website,
  icon,
  className,
  fallbackColor,
}: {
  name: string;
  website?: string;
  icon?: string;
  className: string;
  fallbackColor?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const customIcon = icon?.trim();
  if (customIcon) {
    return (
      <span
        className={className}
        style={fallbackColor ? { borderColor: `${fallbackColor}44`, color: fallbackColor } : undefined}
        aria-hidden="true"
      >
        {customIcon}
      </span>
    );
  }

  const brand = matchSubscriptionBrand(name, website);
  if (brand) {
    return (
      <span
        className={className}
        style={{
          background: brand.bg,
          color: brand.fg,
          borderColor: "transparent",
          fontWeight: 700,
          fontSize: brand.glyph.length > 1 ? "0.72rem" : "0.88rem",
          letterSpacing: brand.glyph.length > 1 ? "-0.03em" : undefined,
        }}
        aria-hidden="true"
      >
        {brand.glyph}
      </span>
    );
  }

  const proxyUrl = !imgFailed ? resolveFaviconProxyUrl(website) : null;
  if (proxyUrl) {
    return (
      <span
        className={className}
        style={{
          padding: 0,
          overflow: "hidden",
          borderColor: fallbackColor ? `${fallbackColor}44` : undefined,
        }}
        aria-hidden="true"
      >
        <img
          src={proxyUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={className}
      style={fallbackColor ? { borderColor: `${fallbackColor}44`, color: fallbackColor } : undefined}
      aria-hidden="true"
    >
      {name.slice(0, 1).toLocaleUpperCase("tr")}
    </span>
  );
}
