import { planChat, type ChatPlan, type ChatSource } from "../../shared/aiChatPlan";
import { type AiRecords } from "../../shared/aiRecordQuery";
import { loadWeatherCache } from "../../shared/weather";
import { loadMarketRatesCache } from "../../shared/marketRates";
import type { CloudRecord, Kind } from "../../shared/phone";

const kinds: Record<keyof AiRecords,Kind> = {
  media:"mediaItems", tasks:"tasks", notes:"notes", projects:"projects", subscriptions:"subscriptions",
  studyprograms:"studyPrograms", attendance:"studyAttendance", prayer:"prayerLogs", pomodoro:"pomodoroLogs", scratches:"scratches",
};

// Use the synced snapshot, including local edits that haven't reached D1 yet.
export function mobileRecordQuery(text:string, records:CloudRecord[], previous?:string):ChatPlan | undefined {
  const local = planChat(text, key => records
    .filter(r => r.kind === kinds[key] && !r.deleted && r.data)
    .map(r => ({...r.data,id:r.id})) as unknown as AiRecords[typeof key], previous);
  const sources: ChatSource[] = [...(local?.sources ?? [])];
  const extra: string[] = [];
  if (sources.includes("weather")) {
    const w = loadWeatherCache();
    extra.push(w ? "Son hava verisi · "+w.city+" "+w.temperature+" °C "+w.desc : "Hava verisi mevcut değil.");
  }
  if (sources.includes("rates")) {
    const r = loadMarketRatesCache();
    extra.push(r ? "Son piyasa verisi · "+r.date+"\n"+r.rates.map(v=>v.code+" alış "+v.buying+", satış "+v.selling).join("\n") : "Piyasa verisi mevcut değil.");
  }
  return extra.length ? { sources, references:local?.references??[], evidence: [...extra,local?.evidence].filter(Boolean).join("\n").slice(0,12000) } : local;
}
