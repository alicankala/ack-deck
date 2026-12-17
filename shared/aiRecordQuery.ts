import type {ChatLink} from "./aiChatSources";
import { lastMediaRating, localMediaDate, mediaRuns, type MediaItem, type MediaType } from "./media";
import { monthlyTotals, paymentOccurrence, type Subscription } from "./subscriptions";
import { scheduleDate, isOccurrenceCompleted } from "./recurrence";
import { weekDates } from "./weeklyPlan";
import { studyBlocks, type StudyProgram } from "./studyPrograms";
import type { StudyAttendanceDay } from "./studyAttendance";
import type { PomodoroLogDay } from "./pomodoroHistory";
import type { PrayerLogDay } from "./prayerTimes";
import { scrubPrivateText } from "./privacy";

export type AiRecords = {
  media: MediaItem[];
  tasks: { id?:string; projectId?:string|null; lastCompletedAt?:number|null; text: string; completed: boolean; dueDate?: string | null; dueTime?: string | null; priority?: "normal"|"important"; checklist?: {text: string}[] }[];
  notes: { id?:string; projectId?:string|null; updatedAt?:number; title: string; content: string }[];
  projects: { id?:string; name: string; description: string; nextStep?: string }[];
  subscriptions: Subscription[];
  studyprograms: StudyProgram[];
  attendance: StudyAttendanceDay[];
  prayer: PrayerLogDay[];
  pomodoro: PomodoroLogDay[];
  scratches: { text: string }[];
};
export type AiReader = <K extends keyof AiRecords>(key: K) => AiRecords[K];
export type RecordResult = { references?:ChatLink[]; answer?: string; evidence: string };
const norm = (s: string): string => s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{M}/gu,"").replace(/ı/g,"i")
  .replace(/['’](?:da|de|ta|te|i|u|yi|yu|in|un|nin|nun|dan|den|ya|ye|a|e)\b/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const named = (q: string, title: string) => {
  const t = norm(title);
  return t && (" " + q + " ").includes(" " + t + " ");
};
const analysis = /oner|analiz|yorumla|karsilastir|kiyasla|neden|nasil|ozet|tavsiye|planla|zevk|benzer|acikla|degisim/;
const count = /\bkac\b|sayisi|adedi/;
const list = /listele|goster|neler|hangi|var mi|bul\b|nedir|kimler|sirala/;
const write = /\b(ekle|sil|kaydet|olustur|guncelle|degistir|isaretle|tamamla|duzenle|yap)\b/;
const round = (n: number) => Number(n.toFixed(2));
const topN = (q: string) => Number(q.match(/(?:ilk|en iyi|yuksek|dusuk|verd[iu]gim|son)\s+(\d{1,3})\b/)?.[1]) || 10;

export function chatLinks(source:ChatLink["source"], rows: {id?:string;title?:string;text?:string;name?:string}[]):ChatLink[] {
  return rows.slice(0,5).flatMap(row=>{
    const label = row.title || row.text || row.name;
    return row.id && label ? [{source,id:row.id,label:scrubPrivateText(label).slice(0,90)}] : [];
  });
}

function result(header: string, details: string[], direct: boolean, limit = 30, references:ChatLink[] = []): RecordResult {
  const lines = [header];
  let size = header.length;
  for (const detail of details) {
    if (lines.length > limit || size > 5450) break;
    if (size + detail.length > 5500) { lines.push("- " + detail.slice(0,5450-size) + "…"); break; }
    lines.push("- " + detail);
    size += detail.length + 3;
  }
  if (lines.length - 1 < details.length) lines.push("İlk " + (lines.length - 1) + " sonuç gösteriliyor.");
  const evidence = scrubPrivateText(lines.join("\n"));
  return { evidence, references:references.slice(0,lines.length-1), ...(direct ? { answer: evidence } : {}) };
}

function period(q: string, now: Date) {
  const today = localMediaDate(now);
  if (/\bbugun/.test(q)) return today;
  if (/\byarin/.test(q)) return localMediaDate(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
  if (/\bdun\b/.test(q)) return localMediaDate(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1));
  if (/\bbu ay/.test(q)) return today.slice(0,7);
  if (/\bgecen (yil|sene)/.test(q)) return String(now.getFullYear()-1);
  if (/\bbu (yil|sene)/.test(q)) return today.slice(0,4);
  return q.match(/\b(?:19|20)\d{2}\b/)?.[0] ?? "";
}

const types: [RegExp, MediaType, string][] = [
  [/\bfilm/, "movie", "film"], [/\bdizi/, "series", "dizi"],
  [/\b(kitap|kitab)/, "book", "kitap"], [/\boyun/, "game", "oyun"],
];
function finishedRuns(m: MediaItem) {
  const runs = mediaRuns(m);
  if (m.status !== "completed" && runs.length && !runs[runs.length-1]?.end) runs.pop();
  return runs;
}
const dateOf = (r: ReturnType<typeof mediaRuns>[number]) => r.isHistorical ? String(r.historicalYear ?? "") : r.end ?? "";
function mediaQuery(q: string, items: MediaItem[], date: string, direct: boolean, explicit: boolean, week?:string[]): RecordResult | undefined {
  const filters = types.filter(([pattern]) => pattern.test(q));
  const pool = items.filter(m => filters.length ? filters.some(([,type]) => type === m.type) : /izled/.test(q) ? ["movie","series"].includes(m.type) : /okudum/.test(q) ? m.type==="book" : /oynad/.test(q) ? m.type==="game" : true);
  const titles = pool.filter(m => named(q,m.title) && (explicit || norm(m.title).length > 1));
  const longest = titles.reduce((n,t)=>Math.max(n,norm(t.title).length),0);
  const exact = titles.filter(m=>norm(m.title).length === longest || !titles.some(t=>norm(t.title).includes(norm(m.title)) && norm(t.title).length > norm(m.title).length));
  if (!explicit && !exact.length) return;
  const lookup = /bulabilir misin|var mi|mevcut mu|izledim mi|okudum mu|oynadim mi|kayitli mi|bulunuyor mu/.test(q);
  const terms = q.split(" ").filter(t => t.length >= 2 && !/^(toplam|tane|ben|listem|devam|ediyor|gecmis|bitir|ortalama|koleksiyon|arsiv|medya|benim|bir$|bu$|bende|var$|mi$|mu$|kayitli|mevcut|bulunuyor|kitap|kitab|film|dizi|oyun|izled|okud|oynad|adiyla|adli|diye|isimli|olan|daha|once|puan|vermis|kac|hangi|tekrar|yapim)/.test(t));
  const search = terms.join(" ");
  const specific = !!exact.length || (lookup && !!search);
  let selected = exact.length ? exact : pool;
  if (!exact.length && lookup && search) {
    selected = pool.filter(m=>norm(m.title).includes(search));
  } else if (!exact.length && search && !lookup) {
    const related = pool.filter(m => norm([m.title,m.creator,m.director].join(" ")).includes(search));
    if (related.length) selected = related;
  }
  const historical = /gecmisten|gecmiste|uygulama oncesi/.test(q);
  const repeat = /tekrar|yeniden|birden fazla/.test(q);
  const finished = /bitird|bitmis|tamamla|izled|okud|oynad/.test(q) && !specific;
  const ranking = /en iyi|en yuksek|en dusuk|favori|sirala|ilk \d/.test(q);
  const rated = q.match(/(\d{1,2}) puan verd/);
  const releases = /yapimi|yapim yili|yilinda cikan/.test(q);
  const titleYear = !!date && exact.some(m=>norm(m.title).split(" ").includes(date));
  const key = (titleYear || releases) || (specific && exact.some(m=>m.year===date) && !/yilinda|izled|oynad|okud/.test(q)) ? "" : date;
  const rows: { m: MediaItem; runs: ReturnType<typeof finishedRuns>; rating: number | null | undefined }[] = [];
  const years = new Map<string,{n:number; sum:number; rated:number}>();
  let unknown = 0, runsTotal = 0, sum = 0, scores = 0;
  for (const m of selected) {
    if (date && !titleYear && !key && !m.year?.startsWith(date)) continue;
    if (/listemde|planlad/.test(q) && (m.status!=="planned" || m.droppedAt)) continue;
    if (/devam ed/.test(q) && (m.status!=="in_progress" || m.droppedAt)) continue;
    if (/yarim birak/.test(q) && !m.droppedAt) continue;
    const all = finishedRuns(m);
    if (repeat && all.length < 2 && !specific) continue;
    const runs = all.filter(r => (!historical || r.isHistorical) && (week ? week.includes(dateOf(r)) : !key || dateOf(r).startsWith(key)));
    if ((finished || historical || key || week) && !runs.length) continue;
    const rating = key || historical || week ? runs[runs.length-1]?.rating : lastMediaRating(m);
    if (rated && rating !== Number(rated[1])) continue;
    if (ranking && rating == null) continue;
    if (rating != null) { scores++; sum += rating; }
    runsTotal += runs.length;
    for (const run of runs) {
      const year = dateOf(run).slice(0,4);
      if (!year) { unknown++; continue; }
      const agg = years.get(year) ?? { n:0, sum:0, rated:0 };
      agg.n++;
      if (run.rating != null) { agg.rated++; agg.sum += run.rating; }
      years.set(year,agg);
    }
    rows.push({ m,runs,rating });
  }
  if (ranking || analysis.test(q)) {
    const low = /en dusuk/.test(q);
    rows.sort((a,b) => low ? (a.rating??11)-(b.rating??11) : (b.rating??-1)-(a.rating??-1));
  }
  const label = filters.map(f=>f[2]).join(" / ") || "eser";
  const breakdown = filters.length === 1 ? "" : types.filter(([,type])=>!filters.length || filters.some(f=>f[1]===type)).map(([,type,name])=>rows.filter(row=>row.m.type===type).length+" "+name).join(", ");
  const header = [(lookup && specific ? rows.length ? "Koleksiyonunda eşleşme var" : "Koleksiyonunda eşleşme bulamadım" : ""), (date && !titleYear ? date+" · " : "") + rows.length+" "+label, runsTotal+" bitiriş", breakdown,
    scores ? "Ortalama puan " + round(sum/scores) + "/10 ("+scores+" eser)" : "",
    unknown ? unknown+" bitirişin yılı bilinmiyor" : ""].filter(Boolean).join(" · ");
  const timeline = [...years].sort().map(([y,a])=>y+" — "+a.n+" bitiriş"+(a.rated?", ortalama "+round(a.sum/a.rated):""));
  const lines = rows.slice(0,Math.max(30,topN(q))).map(({m,runs,rating})=>{
    const status = m.droppedAt ? "Yarım bıraktım" : m.status==="completed" ? "Bitirildi" : m.status==="planned" ? "Listemde" : "Devam ediyor";
    const history = runs.map((r,i)=>(i+1)+". "+(dateOf(r)||"tarih bilinmiyor") + " ("+(r.rating==null?"puansız":r.rating+"/10")+")");
    return [m.title+(m.year?" ("+m.year+")":""),status,rating!=null?rating+"/10":"",
      runs.length>1 || specific || historical ? history.join(" → ").slice(0,1500) : dateOf(runs[0] ?? {}),
      specific ? [m.creator,m.director,m.progress,m.runtimeMinutes && m.runtimeMinutes+" dk",m.totalPages && m.totalPages+" sayfa",m.currentPage && "sayfa "+m.currentPage,m.currentSeason && "sezon "+m.currentSeason,m.currentEpisode && "bölüm "+m.currentEpisode,m.seasonRatings?.map(r=>"S"+r.season+" "+r.rating+"/10").join(", "),m.review?.slice(0,600)].filter(Boolean).join(" · ") : ""].filter(Boolean).join(" · ");
  });
  const stats = !specific && (analysis.test(q) || /yillara gore/.test(q)) ? timeline : [];
  const wanted = ranking ? topN(q) : 30;
  const trunc = rows.length>lines.length && !ranking ? " · İlk "+lines.length+" kayıt" : "";
  return result(header+trunc,[...stats,...lines.slice(0,wanted)], direct && (specific || count.test(q) || ranking || list.test(q) || /ortalama|yillara gore/.test(q)),stats.length+wanted,chatLinks("media",rows.slice(0,wanted).map(row=>row.m)));
}

function search<T>(rows:T[], q:string, value:(r:T)=>string) {
  const words = q.split(" ").filter(t=>t.length>1 && !/^(not|gorev|proje|abonelik|karalama|ders|program|list|neler|var$|mi$|mu$|hangi|benim|tum|kac|tane|ara$|bul$|bulun|goster|kayd|gecen|iceren|icerik|adli|hakkinda|nedir|ilgili|yaziyor|oku$|ozet|kelime|delil|diye|bir$|ismi|yapilacak|icinde)/.test(t));
  const phrase = words.join(" ");
  return phrase ? rows.filter(row=>norm(value(row)).includes(phrase)) : rows;
}
export function queryRecords(text:string, read:AiReader, now = new Date()):RecordResult | undefined {
  const q = norm(text);
  if (!q || write.test(q) && !/oneri yap|analiz yap/.test(q)) return;
  const direct = !analysis.test(q) && !/ne kadar sur|kac dakika sur|kac bolum|kac sayfa|kac sezon|kac saat|nereden|yonetmen|yazar/.test(q) && !/hafta sonu|son \d+ (gun|ay|yil)|en son|gecen ay|gecen yil.*bu yil/.test(q);
  const date = period(q,now);
  const week = /(?:bu|gecen|gelecek) hafta/.test(q) ? weekDates(new Date(now.getFullYear(),now.getMonth(),now.getDate()+(/gecen hafta/.test(q)?-7:/gelecek hafta/.test(q)?7:0))) : undefined;
  const inRange = (d?:string | null) => week ? !!d && week.includes(d) : !date || !!d?.startsWith(date);
  const parts: RecordResult[] = [];
  const media = /koleksiyon|medya|\bfilm|\bdizi|\bkitap|\bkitab|\boyun|izled|okudum|oynad|puan verm|izleyis/.test(q);
  const assessment = !media && !/\bnotlar/.test(q) ? q.match(/\b(sinav|vize|final|quiz|odev|butunleme|but\b)/)?.[1] : undefined;
  const tasks = !!assessment || /\bgorev|yapilacak/.test(q);
  const notes = /\bnot(?:lar|um|un|u|ta|$| )/.test(q);
  const targeted = /\b(ara|bul|iceren|gecen|var mi|yaziyor|hakkinda|adli)\b/.test(q.replace(/gecen (hafta|ay|yil|sene)/g,""));
  if (media || (!tasks && !notes && /var mi|kac puan|puan verd|ilk izleyis/.test(q))) {
    const answer = mediaQuery(q,read("media"),date,direct,media,week);
    if (answer) parts.push(answer);
  }
  if (tasks) {
    let rows = read("tasks").map(t=>({...t, dueDate:scheduleDate(t,now.getTime()), completed:isOccurrenceCompleted(t,now.getTime())})).filter(t=>inRange(t.dueDate));
    if (/tamamlanan|tamamlad|bitird/.test(q)) rows = rows.filter(t=>t.completed);
    else if (/acik|bekleyen|kalan|yapilacak/.test(q) || date || week) rows = rows.filter(t=>!t.completed);
    if (/onemli/.test(q)) rows = rows.filter(t=>t.priority==="important");
    if (/gecik/.test(q)) rows = rows.filter(t=>!t.completed && t.dueDate && t.dueDate<localMediaDate(now));
    if (assessment) {
      const kind = assessment === "butunleme" ? "but" : assessment;
      rows = rows.filter(t=>{
        const tag = t.text.trim().match(/^(?:🎓\s*)?\[(Vize|Final|Büt|Quiz|Ödev|Sınav)\]/)?.[1];
        return tag && (kind === "sinav" ? tag !== "Ödev" : norm(tag) === kind);
      });
    }
    const taskQuery = assessment ? q.replace(/\b(sinav|vize|final|quiz|odev|butunleme|but\b)\w*|ne zaman|yaklasan|olan|tarihleri/g,"") : q;
    const matched = search(rows,taskQuery.replace(/\b(bugun\w*|yarin\w*|gecen|gelecek|dun|kalan|acik|tumu|onemli|gecik\w*|bekleyen|tamamlanan|hafta\w*|bu|var)\b/g,""),t=>t.text+" "+(t.checklist??[]).map(c=>c.text).join(" "));
    if (targeted || matched.length) rows = matched;
    rows.sort((a,b)=>(a.dueDate||"9999").localeCompare(b.dueDate||"9999"));
    parts.push(result(rows.length+(assessment ? assessment==="odev" ? " ödev" : " sınav" : " görev"), rows.map(t=>[t.completed?"Bitti":"Açık",t.dueDate,t.dueTime,t.text,t.checklist?.map(c=>c.text).join(", ")].filter(Boolean).join(" · ")), direct && (list.test(q)||count.test(q)||targeted),30,chatLinks("tasks",rows)));
  }
  if (notes || /karalama/.test(q)) {
    const scratch = /karalama/.test(q);
    const rows = scratch ? read("scratches").map(r=>({title:r.text,content:""})) : read("notes");
    const found = search(rows,q,n=>n.title+" "+n.content);
    const selected = found.length || targeted ? found : rows;
    const details = selected.slice(0,31).map(n=>{
      const content = norm(n.content);
      const term = q.split(" ").filter(w=>w.length>1 && content.includes(w)).sort((a,b)=>b.length-a.length)[0];
      const pos = term ? Math.max(0,content.indexOf(term)-100) : 0;
      return n.title + (n.content ? " — "+n.content.slice(pos,pos+600) : "");
    });
    parts.push(result(selected.length+(scratch?" karalama":" not"), details, direct && (list.test(q)||count.test(q)||targeted||scratch),30,scratch?[]:chatLinks("notes",selected)));
  }
  if (/aboneli|odeme/.test(q)) {
    const rows = read("subscriptions");
    const namedRows = rows.filter(r=>named(q,r.name));
    const selected = namedRows.length ? namedRows : rows.filter(s=>!/aktif/.test(q)||s.status==="active");
    const totals = monthlyTotals(selected).map(([currency,total])=>round(total)+" "+currency).join(", ");
    parts.push(result(selected.length+" abonelik"+(totals?" · Aylık karşılık "+totals:""),selected.map(s=>
      [s.name,s.amount+" "+s.currency,s.status,paymentOccurrence(s,now.getTime()-1)?.date].filter(Boolean).join(" · ")),
      direct && (count.test(q)||!!namedRows.length||/aylik|tum abonelik/.test(q)) && !/yaklasan|bu ay/.test(q),30,chatLinks("subscriptions",selected)));
  }
  if (/proje/.test(q)) {
    const all = read("projects");
    const matches = all.filter(p=>named(q,p.name));
    const rows = matches.length ? matches : all;
    parts.push(result(rows.length+" proje",rows.map(p=>[p.name,p.description,p.nextStep].filter(Boolean).join(" · ")),direct && (count.test(q)||list.test(q))));
  }
  if (/ders|calisma program|yoklama|haftalik plan/.test(q)) {
    const all = read("studyprograms");
    const rows = all.filter(p=>named(q,p.name)||p.sessions.some(s=>named(q,s.subject)));
    const programs = rows.length ? rows : all;
    let attended = 0, skipped = 0;
    for (const day of read("attendance")) if (inRange(day.date)) {
      for (const [id,e] of Object.entries(day.entries)) {
        if (rows.length && !rows.some(p=>id.startsWith(p.id+":"))) continue;
        if (e.status==="attended") attended++; else skipped++;
      }
    }
    const blocks = studyBlocks(programs,now,week ?? (date.length===10 ? [date] : undefined));
    const attendance = new Map(read("attendance").flatMap(day=>Object.entries(day.entries)));
    const sessions = blocks.filter(b=>!/calismad/.test(q)||attendance.get(b.id)?.status!=="attended").map(b=>[b.date,b.time,b.label,b.topic,attendance.get(b.id)?.status==="attended"?"Çalışıldı":attendance.get(b.id)?.status==="skipped"?"Atlandı":"İşaretlenmedi"].join(" · "));
    parts.push(result(programs.length+" ders programı · "+attended+" çalışıldı · "+skipped+" atlandı",
      week || date.length===10 ? sessions : programs.flatMap(p=>p.sessions.map(s=>[p.name,p.active?"aktif":"pasif",p.startDate,p.endDate,s.subject,s.topic,s.time,s.minutes+" dk","günler "+s.weekdays.join(",")].filter(Boolean).join(" · "))),
      direct && (/kac ders program/.test(q) || (!!week || date.length===10) && (list.test(q)||/calismad/.test(q)))));
  }
  if (/pomodoro|odak/.test(q)) {
    const rows = read("pomodoro").filter(r=>inRange(r.date));
    const minutes = rows.reduce((a,r)=>a+r.minutes,0);
    const sessions = rows.reduce((a,r)=>a+r.sessions,0);
    parts.push(result(sessions+" odak seansı · "+minutes+" dakika",rows.map(r=>r.date+" · "+r.minutes+" dk"),direct && /kac|toplam/.test(q)));
  }
  if (/namaz|kaza/.test(q) && /kild|kilin|kaza|gecmis|takip/.test(q)) {
    const rows = read("prayer").filter(r=>inRange(r.date));
    const totals:Record<string,number> = {};
    for(const day of rows) for(const status of Object.values(day.prayers)) totals[status]=(totals[status]??0)+1;
    parts.push(result(rows.length+" gün · "+JSON.stringify(totals),rows.map(r=>r.date+" "+JSON.stringify(r.prayers)),false));
  }
  if (!parts.length) return;
  const evidence = parts.map(p=>p.evidence.slice(0,Math.floor(10000/parts.length))).join("\n\n");
  const answer = parts.every(p=>p.answer) && !/hava durumu|\bmac|yemek|doviz|son \d+ (gun|ay|yil)/.test(q) ? evidence : undefined;
  return { evidence, answer, references:parts.flatMap(p=>p.references??[]).filter(r=>evidence.includes(r.label)).slice(0,5) };
}
