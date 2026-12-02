import type { ReactNode } from "react";

type BrandSpec = {
  id: string;
  match: RegExp;
  bg: string;
  fg: string;
  glyph?: string;
  svg?: ReactNode;
};

const ICON_PROPS = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "currentColor",
  style: { display: "block" } as const,
};

const BRANDS: BrandSpec[] = [
  {
    id: "spotify",
    match: /\bspotify\b/i,
    bg: "#1DB954",
    fg: "#0B1610",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <path d="M5.5 9.2c4.3-1.3 9.4-1 13.2 1" />
        <path d="M6.8 13c3.5-1 7.6-.8 10.7.8" />
        <path d="M8.1 16.5c2.7-.7 5.8-.5 8.2.7" />
      </svg>
    ),
  },
  {
    id: "youtube",
    match: /\byoutube\b|\byt\s*premium\b/i,
    bg: "#FF0000",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M9.5 7.5v9l7.5-4.5-7.5-4.5z" />
      </svg>
    ),
  },
  {
    id: "gemini",
    match: /\bgemini\b/i,
    bg: "linear-gradient(135deg, #4285F4 0%, #8B5CF6 55%, #EC4899 100%)",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M12 2.5C12.7 7.8 16.2 11.3 21.5 12c-5.3.7-8.8 4.2-9.5 9.5-.7-5.3-4.2-8.8-9.5-9.5 5.3-.7 8.8-4.2 9.5-9.5z" />
      </svg>
    ),
  },
  {
    id: "netflix",
    match: /\bnetflix\b/i,
    bg: "#141414",
    fg: "#E50914",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M6.5 4h3.2l4.6 11.5V4h3.2v16h-3.2L9.7 8.5V20H6.5V4z" />
      </svg>
    ),
  },
  {
    id: "chatgpt",
    match: /\bchatgpt\b|\bopenai\b/i,
    bg: "#10A37F",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3.5a4.2 4.2 0 0 1 3.7 2.2A4.2 4.2 0 0 1 19.5 12a4.2 4.2 0 0 1-3.8 6.3A4.2 4.2 0 0 1 12 20.5a4.2 4.2 0 0 1-3.7-2.2A4.2 4.2 0 0 1 4.5 12a4.2 4.2 0 0 1 3.8-6.3A4.2 4.2 0 0 1 12 3.5z" />
      </svg>
    ),
  },
  {
    id: "claude",
    match: /\bclaude\b|\banthropic\b/i,
    bg: "#D97757",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M12 3.5v17M3.5 12h17M5.9 5.9l12.2 12.2M18.1 5.9L5.9 18.1" />
      </svg>
    ),
  },
  {
    id: "apple",
    match: /\bapple\b|\bicloud\b/i,
    bg: "#1F242D",
    fg: "#F8FAFC",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M15.8 12.6c0-2 1.6-3 1.7-3.1-1-1.4-2.4-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.6 0-1.6-.7-2.7-.7-1.4 0-2.7.8-3.4 2-1.5 2.5-.4 6.2 1 8.2.7 1 1.5 2.1 2.6 2 1 0 1.4-.7 2.7-.7 1.3 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0-.1-2.1-.8-2.1-3.3zM13.8 6.4c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2z" />
      </svg>
    ),
  },
  {
    id: "disney",
    match: /\bdisney\b/i,
    bg: "linear-gradient(135deg, #0E2A8A 0%, #1E56E8 100%)",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4.5 11.5c2.2-3.4 6-5.2 10-4.8 2.2.2 4 1.2 5 2.6" />
        <path d="M7.5 16.5h4.2c2.4 0 4.3-1.7 4.3-3.8s-1.9-3.7-4.3-3.7H7.5v7.5z" />
        <path d="M18.5 13v4M16.5 15h4" />
      </svg>
    ),
  },
  {
    id: "amazon",
    match: /\bamazon\b|\bprime\b/i,
    bg: "#00A8E1",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4.5 13.5c4.2 3.2 10.6 3.2 14.8 0" />
        <path d="M17.2 12.6l2.3.8-.8 2.3" />
        <path d="M9.5 9.8c0-1.5 1.1-2.4 2.6-2.4 1.4 0 2.4.8 2.4 2.2v2.4" />
      </svg>
    ),
  },
  {
    id: "discord",
    match: /\bdiscord\b|\bnitro\b/i,
    bg: "#5865F2",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M18.9 6.2a14 14 0 0 0-3.5-1.1l-.4.9a12.5 12.5 0 0 0-6 0l-.4-.9a14 14 0 0 0-3.5 1.1C3 9.4 2.4 12.5 2.7 15.6a14.2 14.2 0 0 0 4.3 2.2l.9-1.5c-.5-.2-1-.4-1.4-.7l.3-.2a10 10 0 0 0 10.4 0l.3.2c-.4.3-.9.5-1.4.7l.9 1.5a14.2 14.2 0 0 0 4.3-2.2c.4-3.6-.6-6.7-2.4-9.4zM9.2 13.7c-.8 0-1.5-.8-1.5-1.7s.6-1.7 1.5-1.7 1.5.8 1.5 1.7-.7 1.7-1.5 1.7zm5.6 0c-.8 0-1.5-.8-1.5-1.7s.6-1.7 1.5-1.7 1.5.8 1.5 1.7-.7 1.7-1.5 1.7z" />
      </svg>
    ),
  },
  {
    id: "github",
    match: /\bgithub\b|\bcopilot\b/i,
    bg: "#24292F",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M12 2.5a9.5 9.5 0 0 0-3 18.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.6 0 0 .8-.3 2.7 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.7-1 2.7-1 .5 1.3.2 2.3.1 2.6.7.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A9.5 9.5 0 0 0 12 2.5z" />
      </svg>
    ),
  },
  {
    id: "steam",
    match: /\bsteam\b/i,
    bg: "linear-gradient(135deg, #171A21 0%, #1B4965 100%)",
    fg: "#66C0F4",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="15" cy="9" r="3" />
        <circle cx="9.5" cy="15.5" r="2.2" />
        <path d="M12.7 11l-2 2.7M4 13l3.5 1.6" />
      </svg>
    ),
  },
  {
    id: "twitch",
    match: /\btwitch\b/i,
    bg: "#9146FF",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M5 3.5L3.5 7v11.5h4V21l2.5-2.5h3.5L19.5 13V3.5H5zm12.5 8.5l-2.5 2.5h-4L8.5 17v-2.5h-3V5.5h12V12zM14.5 7.5h-1.5v4h1.5v-4zm-4 0H9v4h1.5v-4z" />
      </svg>
    ),
  },
  {
    id: "vercel",
    match: /\bvercel\b/i,
    bg: "#111827",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M12 4.5l8.5 14.5h-17L12 4.5z" />
      </svg>
    ),
  },
  {
    id: "google",
    match: /\bgoogle\s*one\b|\bgoogle\b/i,
    bg: "#2563EB",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M12.2 10.6v3.1h4.4c-.2 1.4-1.5 3.4-4.4 3.4a5.1 5.1 0 1 1 0-10.2c1.5 0 2.5.6 3.1 1.2l2.1-2A8 8 0 1 0 12.2 20c4.6 0 7.7-3.2 7.7-7.8 0-.5-.1-1-.1-1.6h-7.6z" />
      </svg>
    ),
  },
  {
    id: "microsoft",
    match: /\bmicrosoft\b|\boffice\b|\bonedrive\b/i,
    bg: "#0078D4",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M4 4h7.3v7.3H4V4zm8.7 0H20v7.3h-7.3V4zM4 12.7h7.3V20H4v-7.3zm8.7 0H20V20h-7.3v-7.3z" />
      </svg>
    ),
  },
  {
    id: "xbox",
    match: /\bxbox\b|\bgame\s*pass\b/i,
    bg: "#107C10",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <circle cx="12" cy="12" r="8" />
        <path d="M7.5 7.5c3 1.8 6 4.8 9 9M16.5 7.5c-3 1.8-6 4.8-9 9" />
      </svg>
    ),
  },
  {
    id: "telegram",
    match: /\btelegram\b/i,
    bg: "#229ED9",
    fg: "#FFFFFF",
    svg: (
      <svg {...ICON_PROPS}>
        <path d="M20.5 4.8L3.7 11.3c-1.1.4-1.1 1.1-.2 1.4l4.3 1.3 1.7 5.2c.2.6.4.8.9.8.5 0 .8-.2 1.1-.5l2.1-2 4.3 3.2c.8.4 1.4.2 1.6-.7l2.9-13.8c.3-1.2-.5-1.8-1.9-1.4z" />
      </svg>
    ),
  },
  { id: "max", match: /\bblutv\b|\bhbo\b|\bmax\b/i, bg: "#002BE7", fg: "#FFFFFF", glyph: "max" },
  { id: "exxen", match: /\bexxen\b/i, bg: "#FACC15", fg: "#111827", glyph: "EX" },
  { id: "gain", match: /\bgain\b/i, bg: "#E11D48", fg: "#FFFFFF", glyph: "G" },
  { id: "mubi", match: /\bmubi\b/i, bg: "#1E293B", fg: "#F8FAFC", glyph: "MU" },
  { id: "tod", match: /\btod\b|\bbein\b/i, bg: "#6D28D9", fg: "#FFFFFF", glyph: "T" },
  { id: "ssport", match: /\bs\s*sport\b/i, bg: "#DC2626", fg: "#FFFFFF", glyph: "S+" },
  { id: "cursor", match: /\bcursor\b/i, bg: "#0EA5E9", fg: "#FFFFFF", glyph: "Cu" },
  { id: "cloudflare", match: /\bcloudflare\b/i, bg: "#F38020", fg: "#FFFFFF", glyph: "CF" },
  { id: "notion", match: /\bnotion\b/i, bg: "#1F2937", fg: "#FFFFFF", glyph: "N" },
  { id: "figma", match: /\bfigma\b/i, bg: "#A259FF", fg: "#FFFFFF", glyph: "F" },
  { id: "adobe", match: /\badobe\b|\bphotoshop\b|\bcreative\s*cloud\b/i, bg: "#ED2224", fg: "#FFFFFF", glyph: "Ad" },
  { id: "canva", match: /\bcanva\b/i, bg: "#00C4CC", fg: "#FFFFFF", glyph: "C" },
  { id: "dropbox", match: /\bdropbox\b/i, bg: "#0061FF", fg: "#FFFFFF", glyph: "Db" },
  { id: "playstation", match: /\bplaystation\b|\bps\s*plus\b|\bpsn\b/i, bg: "#0070D1", fg: "#FFFFFF", glyph: "PS" },
  { id: "x", match: /\btwitter\b|\bx\s*premium\b/i, bg: "#111827", fg: "#FFFFFF", glyph: "𝕏" },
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
          fontSize: brand.glyph && brand.glyph.length > 1 ? "0.7rem" : "0.88rem",
          letterSpacing: brand.glyph && brand.glyph.length > 1 ? "-0.03em" : undefined,
        }}
        aria-hidden="true"
      >
        {brand.svg ?? brand.glyph}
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
