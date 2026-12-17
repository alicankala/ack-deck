import { isDailyBriefingQuery, normalizeTurkishAiText } from "./dailyBriefing";
export const chatSources = {
  media:"Koleksiyon", tasks:"Görevler", notes:"Notlar", subscriptions:"Abonelikler",
  projects:"Projeler", studyprograms:"Ders programları", prayer:"Namaz", pomodoro:"Odak",
  scratches:"Karalamalar", weather:"Hava durumu", rates:"Piyasa", activity:"Günlük özet",
  matches:"Maç takvimi", standings:"Puan durumu", dorm_menu:"Yemek menüsü"
};
export type ChatSource = keyof typeof chatSources;
export type LinkSource = "media"|"tasks"|"notes"|"subscriptions";
export type ChatLink = { source:LinkSource; id:string; label:string };

export function externalSources(text:string) {
  const q=normalizeTurkishAiText(text);
  const daily=isDailyBriefingQuery(text);
  const sources: ("matches"|"standings"|"dorm_menu"|"weather"|"rates")[]=[];
  if (daily || /\bmac(?:i|im|lar|lari|imiz|a)?\b|galatasaray|\bgs\b|cimbom|milli takim|fikstur|derbi|hangi kanal|\bf1\b|formula|grand prix|yaris|ilk 11|ilk on bir|kadro/.test(q)) sources.push("matches");
  if (/puan durumu|kacinci sira|lider kim|lig.*tablo/.test(q)) sources.push("standings");
  if (daily || /yemek|menu|yurt|altinkalem|corba/.test(q)) sources.push("dorm_menu");
  if (daily || /hava durumu|hava nasil|sicaklik|yagmur|kac derece/.test(q)) sources.push("weather");
  if (/dolar|euro|sterlin|altin|bitcoin|\bbtc\b|\beth\b|bist|doviz|borsa|\bkur(?:lar|u)?\b/.test(q)) sources.push("rates");
  return sources;
}

const chatRoutes = [
  [/^(notlari ac|notlara git)$/, "notes"],
  [/^(koleksiyonu ac|koleksiyona git)$/, "media"],
  [/^(ayarlari ac|ayarlara git)$/, "settings"],
  [/^(gorevleri ac|gorevlere git)$/, "tasks"],
  [/^(abonelikleri ac|aboneliklere git)$/, "subscriptions"],
  [/^(?:haftalik plan(?:i|a)?|ders program(?:i|lari|ina|ini)?|takvim(?:i|e)?) (?:ac|git)$/, "calendar"],
] as const;

export function chatDestination(text: string) {
  const q = normalizeTurkishAiText(text).replace(/[’'.!?]/g, "").trim().replace(/\s+/g, " ");
  return chatRoutes.find(([pattern]) => pattern.test(q))?.[1];
}
