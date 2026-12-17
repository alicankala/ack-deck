import {calculatePrayerTimes,loadPrayerConfig} from "./prayerTimes";
import { chatLinks, queryRecords, type AiReader, type AiRecords } from "./aiRecordQuery";
import { externalSources } from "./aiChatSources";
import {studyBlocks} from "./studyPrograms";
import { partitionTasksForBriefing,selectTodayStudyBlocks,selectUpcomingSubscriptions,isDailyBriefingQuery, normalizeTurkishAiText } from "./dailyBriefing";
import { scrubPrivateText } from "./privacy";
import { weekDates } from "./weeklyPlan";
import { localMediaDate } from "./media";
import { isOccurrenceCompleted } from "./recurrence";

export {chatSources, type ChatLink, type ChatSource} from "./aiChatSources";
import type { ChatLink,ChatSource } from "./aiChatSources";
export type ChatPlan = { answer?:string; evidence:string; sources:ChatSource[]; references:ChatLink[] };

const routes = [
  [/^(notlari ac|notlara git)$/, "notes"],
  [/^(koleksiyonu ac|koleksiyona git)$/, "media"],
  [/^(ayarlari ac|ayarlara git)$/, "settings"],
  [/^(gorevleri ac|gorevlere git)$/, "tasks"],
  [/^(abonelikleri ac|aboneliklere git)$/, "subscriptions"],
  [/^(?:haftalik plan(?:i|a)?|ders program(?:i|lari|ina|ini)?|takvim(?:i|e)?) (?:ac|git)$/, "calendar"],
] as const;
export function chatDestination(text:string) {
  const q = normalizeTurkishAiText(text).replace(/[’'.!?]/g,"").trim().replace(/\s+/g," ");
  return routes.find(([pattern])=>pattern.test(q))?.[1];
}

function prayerTimes(now:Date) {
  try {
    const c=loadPrayerConfig();
    const info=calculatePrayerTimes(c.latitude,c.longitude,now,c.city);
    return {city:info.city, date:localMediaDate(now),times:info.items.map(p=>[p.label,p.time]),
      next:info.nextPrayer?.label,kerahat:info.kerahat.inKerahat};
  } catch {return undefined;}
}

function recap(q:string, read:AiReader, now:Date) {
  const weekly = /bu hafta ne(ler)? yapt|bu hafta(mi)? ozetle|haftalik degerlendirme/.test(q);
  if (/izle|dizi|film|kitap|oyun|koleksiyon/.test(q)) return;
  if (!weekly && !/ner(?:e|ede|de).*kal|proj.*(?:ne kaldi|ne var)/.test(q)) return;
  const days = weekDates(now);
  const inWeek = (time?:number|null) => !!time && time<=now.getTime() && days.includes(localMediaDate(new Date(time)));
  const project = read("projects").find(p=>normalizeTurkishAiText(p.name) && q.includes(normalizeTurkishAiText(p.name)));
  const tasks = read("tasks").filter(t=>!project || t.projectId===project.id);
  const notes = read("notes").filter(n=>!project || n.projectId===project.id);
  const lines:string[] = [];
  const references:ChatLink[]=[];
  if (project) lines.push(project.name, project.nextStep ? "Sonraki adım · "+project.nextStep : project.description);
  if (weekly) {
    const done = tasks.filter(t=>inWeek(t.lastCompletedAt));
    references.push(...chatLinks("tasks",done));
    lines.push("Bu hafta · "+done.length+" görevin son tamamlanma tarihi bu haftaya denk geliyor",...done.slice(0,5).map(t=>"- "+t.text));
    if (!project) {
      const minutes = read("pomodoro").filter(d=>days.includes(d.date)).reduce((n,d)=>n+d.minutes,0);
      const attended = read("attendance").filter(d=>days.includes(d.date)).flatMap(d=>Object.values(d.entries)).filter(e=>e.status==="attended").length;
      lines.push(minutes+" dakika odak · "+attended+" ders çalışıldı");
    }
  } else {
    if (!project) lines.push(...read("projects").filter(p=>p.nextStep).slice(0,3).map(p=>p.name+" → "+p.nextStep));
    const open = tasks.filter(t=>!isOccurrenceCompleted(t,now.getTime()));
    references.push(...chatLinks("tasks",open));
    lines.push(open.length+" açık görev", ...open.slice(0,6).map(t=>"- "+t.text));
  }
  const recent = notes.filter(n=>!weekly || inWeek(n.updatedAt)).sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0));
  lines.push(recent.length+" not"+(weekly?" güncellendi":""), ...recent.slice(0,4).map(n=>"- "+n.title));
  const evidence = scrubPrivateText(lines.filter(Boolean).join("\n").slice(0,6000));
  references.push(...chatLinks("notes",recent));
  return {evidence,references:references.slice(0,5),answer:/analiz|yorumla|oner|nasil/.test(q)?undefined:evidence};
}

export function planChat(text:string, reader:AiReader, previous="", now=new Date()): ChatPlan|undefined {
  const q = normalizeTurkishAiText(text);
  const extras = externalSources(text);
  const cache = new Map<keyof AiRecords,AiRecords[keyof AiRecords]>();
  const read:AiReader = <K extends keyof AiRecords>(key:K) => {
    if (!cache.has(key)) cache.set(key,reader(key));
    return cache.get(key) as AiRecords[K];
  };
  if (isDailyBriefingQuery(text)) {
    const today = localMediaDate(now);
    const tasks = partitionTasksForBriefing(read("tasks"),today);
    const focus = [...tasks.overdue.slice(0,10),...tasks.todayOpen.slice(0,15),...tasks.importantUndated.slice(0,5)];
    const attendance = read("attendance").find(day=>day.date===today)?.entries ?? {};
    const briefing = {
      today, overdueCount:tasks.overdue.length, todayCount:tasks.todayOpen.length,completedToday:tasks.completedTodayCount,
      tasks:focus.map(t=>[t.text.slice(0,120),t.dueDate,t.dueTime,t.priority]),
      lessons:selectTodayStudyBlocks(studyBlocks(read("studyprograms"),now,[today]),today,attendance),
      subscriptions:selectUpcomingSubscriptions(read("subscriptions"),now.getTime(),7).slice(0,10),
      times:prayerTimes(now),
      prayer:read("prayer").find(day=>day.date===today)?.prayers,
      focus:read("pomodoro").find(day=>day.date===today)
    };
    return {sources:["tasks","studyprograms","subscriptions","prayer","pomodoro",...extras],
      evidence:scrubPrivateText(JSON.stringify(briefing)).slice(0,9500),references:chatLinks("tasks",focus)};
  }
  const follow = !!previous && /^(peki\b|bunlar|onlar|buna gore|bunu\b|onun\b|ilk izleyis|ya (ilk|son))/.test(q);
  const prompt = follow ? previous+" "+text : text;
  const result = recap(q,read,now) ?? queryRecords(prompt,read,now);
  if (/namaz|imsak|ezan|kerahat|yatsi|ikindi/.test(q) && !/kild|kilin|kaza|takip/.test(q)) {
    const day = new Date(now);
    if (/yarin/.test(q)) day.setDate(day.getDate()+1);
    const times = prayerTimes(day);
    return {evidence:[result?.evidence, times ? JSON.stringify(times) : "Namaz vakitleri alınamadı."].filter(Boolean).join("\n"),
      references:result?.references??[],sources:[...new Set<ChatSource>(["prayer",...extras])]};
  }
  if (!result) return extras.length ? {sources:extras,evidence:"Güncel veriler",references:[]} : undefined;
  const sources = new Set<ChatSource>();
  const references = result.references ?? [];
  for (const key of cache.keys()) {
    if (key==="media" && !/bitiriş/.test(result.evidence)) continue;
    sources.add(key==="attendance" ? "studyprograms" : key);
  }
  extras.forEach(key=>sources.add(key));
  return {evidence:result.evidence,answer:follow || extras.length ? undefined : result.answer,sources:[...sources],references};
}
