import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const env = setupModules();
const {queryRecords} = env.load("../shared/aiRecordQuery");
const {mobileRecordQuery} = env.load("../mobile/src/mobileAiRecords");
const {desktopRecordQuery} = env.load("desktopAiRecords");
const {newMediaItem} = env.load("../shared/media");
const media = Array.from({length:35},(_,i)=>({
  ...newMediaItem("movie"),id:"m"+i,title:"Örnek "+i,status:"completed",rating:4,completedDate:"2024-01-05"
}));
media.push({...newMediaItem("movie"),title:"Interstellar",rating:10,status:"completed",completedDate:"2025-06-05",
  runs:[{isHistorical:true,historicalYear:2018,rating:6},{end:"2025-06-05",rating:10}]});
const mobileRows = media.map(data=>({kind:"mediaItems",id:data.id,data}));
mobileRows.push({kind:"mediaItems",id:"deleted",data:media[0],deleted:true});
const ask = (text, data) => queryRecords(text,k=>data[k]??[],new Date(2026,11,17,12));
test("Tüm koleksiyon, geçmiş puanlar ve sıralama masaüstü ve telefonda aynı",()=>{
  assert.ok(env.load("mediaStore").saveMedia(media));
  const before = JSON.stringify(mobileRows);
  for(const [q,expected] of [
    ["Koleksiyonumda Interstellar var mı?", /Interstellar.*2018 \(6\/10\).*2025-06-05 \(10\/10\)/],
    ["Kaç film izledim?",/36 film · 37 bitiriş/],
    ["2018 yılında kaç film izledim?",/1 film · 1 bitiriş · Ortalama puan 6/],
    ["En yüksek puan verdiğim 10 film hangileri?",/^- Interstellar/m],
    ["Hangi filmleri tekrar izledim?",/1 film · 2 bitiriş/],
    ["Koleksiyonumda Dune var mı?",/eşleşme bulamadım/],
  ]){
    const mobile = mobileRecordQuery(q,mobileRows);
    assert.match(mobile.answer,expected);
    assert.equal(mobile.answer,desktopRecordQuery(q).answer);
  }
  assert.equal(JSON.stringify(mobileRows),before);
  const analysis = mobileRecordQuery("Film zevkimi yıllara göre analiz et",mobileRows);
  assert.equal(analysis.answer,undefined);
  assert.match(analysis.evidence,/2018 — 1 bitiriş/);
  assert.match(analysis.evidence,/2024 — 35 bitiriş/);
});
test("Notun sonu, açık görevler, eski odak oturumları ve karalamalar sorgulanır",()=>{
  const notes=Array.from({length:18},(_,i)=>({title:"Başlık "+i,content:"metin"}));
  notes.push({title:"Devreler",content:"a".repeat(1300)+" UART parola api_key=abcdefghijklmnop"});
  const note=ask("Notlarımda UART var mı?",{notes});
  assert.match(note.answer,/Devreler.*UART/);
  assert.doesNotMatch(note.answer,/abcdefghijklmnop/);
  const tasks=Array.from({length:85},(_,i)=>({text:"İş "+i,completed:false,dueDate:"2026-12-17"}));
  tasks.push({text:"Bitti",completed:true,dueDate:"2026-12-17"});
  assert.match(ask("Bugünkü görevlerim neler?",{tasks}).answer,/85 görev/);
  assert.match(ask("2020 yılında toplam kaç dakika odaklandım?",{pomodoro:[{date:"2020-03-20",minutes:42,sessions:2}]}).answer,/42 dakika/);
  assert.match(ask("Karalamalarım neler?",{scratches:[{text:"Kargo"}]}).answer,/Kargo/);
  assert.equal(ask("Görev ekle",{}),undefined);
  assert.equal(ask("Merhaba",{}),undefined);
});

test("Başlıktaki yıl ve farklı alfabeler kayıt tarihinden bağımsız aranır",()=>{
  const data={media:["2012","千と千尋","Dune"].map(title=>({...newMediaItem("movie"),title}))};
  for(const title of ["2012","千と千尋"]) assert.match(ask("Koleksiyonumda "+title+" var mı?",data).answer,/1 eser/);
  assert.match(ask("Kaç film ve kitap var?",data).answer,/3 film, 0 kitap/);
});

test("Sınav ve ödev soruları etiketli görevleri ayrı tarar",()=>{
  const tasks=["[Quiz] Fizik","[Ödev] Tarih","[Final] Matematik","Alışveriş"].map(text=>({text,completed:false}));
  assert.match(ask("Kaç sınavım var?",{tasks}).answer,/2 sınav/);
  assert.match(ask("Ödevlerim neler?",{tasks}).answer,/1 ödev.*\n.*Tarih/);
});

test("Ortak sohbet yönlendirmesi ve kaynaklar geçmişte korunur",()=>{
  const {chatDestination,planChat}=env.load("../shared/aiChatPlan");
  const {sanitizeSharedAiMessages}=env.load("../shared/aiThreads");
  assert.equal(chatDestination("Koleksiyonu aç!"),"media");
  assert.equal(chatDestination("Görevlere git"),"tasks");
  assert.equal(chatDestination("Ayarları açma"),undefined);
  const query = "Koleksiyonumda Interstellar var mı?";
  const read = key=>key==="media"?media:[];
  const local=planChat(query,read);
  assert.equal(local.references[0].id,media.at(-1).id);
  const next=planChat("Peki ilk izleyişimde puanım neden farklı?",read,query);
  assert.equal(next.answer,undefined);
  assert.match(next.evidence,/2018.*6\/10/);
  assert.equal(next.sources[0],"media");
  const saved=sanitizeSharedAiMessages([{role:"model",text:local.answer,sources:["media","bilinmeyen"],references:[...local.references,{source:"settings",id:"x",label:"Aç"}]}]);
  assert.equal(saved[0].sources.join(","),"media");
  assert.equal(saved[0].references.length,1);
  assert.equal(saved[0].references[0].id,media.at(-1).id);
});
test("Haftalık özet, proje ve günlük bağlamda yalnızca ilgili kayıtlar var",()=>{
  const {planChat}=env.load("../shared/aiChatPlan");
  const now=new Date(2026,11,17,12);
  const data={
    projects:[{id:"p",name:"Atlas",nextStep:"Deneme yap"}],
    tasks:[{id:"a",text:"Ölçüm",projectId:"p",completed:false,dueDate:"2026-12-17"},{id:"b",text:"Alışveriş",completed:true,lastCompletedAt:now.getTime()-2000}],
    notes:[{id:"n",title:"Özel",content:"gereksiz veri",updatedAt:now.getTime()}],
    pomodoro:[{date:"2026-12-17",minutes:42,sessions:2}]
  };
  const plan=text=>planChat(text,key=>data[key]??[],"",now);
  assert.match(plan("Bu hafta ne yaptım?").answer,/Alışveriş.*\n42 dakika/);
  const project=plan("Atlas projesinde nerede kaldım?");
  assert.match(project.answer,/Deneme yap/);
  assert.doesNotMatch(project.answer,/Alışveriş|Özel/);
  const daily=plan("Bugün ne yapmam gerekiyor?");
  assert.match(daily.evidence,/Ölçüm/);
  assert.doesNotMatch(daily.evidence,/gereksiz veri/);
  assert.equal(daily.references[0].id,"a");
  const combined=plan("Hava nasıl ve kaç görevim var?");
  assert.equal(combined.answer,undefined);
  assert.ok(combined.sources.includes("weather"));
});
test("Aynı karmaşık sorguda iki cihazın Gemini için seçtiği kayıtlar eşit",()=>{
  assert.ok(env.load("mediaStore").saveMedia(media));
  const query="İzlediğim filmleri puanlarıma göre analiz et";
  const desktop=desktopRecordQuery(query);
  const mobile=mobileRecordQuery(query,mobileRows);
  assert.equal(desktop.answer,undefined);
  assert.match(desktop.evidence,/Interstellar/);
  assert.equal(JSON.stringify(desktop),JSON.stringify(mobile));
});
