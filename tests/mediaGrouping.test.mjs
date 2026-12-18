import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const plain = (v) => JSON.parse(JSON.stringify(v));
const { extractSeriesBaseTitle, groupMediaSeries, buildMediaSections, matchesMediaStatusFilter } = setupModules().load(
  "../shared/mediaGrouping"
);
const { applyMediaStatusChange } = setupModules().load("../shared/mediaForm");

test("Seri eşleştirmesi IMDb kodunu esas alır, kod yoksa başlık ve yılı karşılaştırır", () => {
  const { findSeriesMovie, plannedSeriesMovie } = setupModules().load("../shared/movieSeries");
  const film = { title: "Dune: Part Two", year: "2024", imdbId: "tt15239678" };
  const draft = plannedSeriesMovie(film);
  assert.equal(draft.status, "planned");
  assert.equal(draft.rating, undefined);
  assert.equal(setupModules().load("../shared/media").validMediaItem(draft), true);
  assert.equal(findSeriesMovie([{ ...draft, title: "Dune Çöl Gezegeni 2" }], film).id, draft.id);
  assert.equal(findSeriesMovie([{ ...draft, imdbId: "tt1122222" }], film), undefined);
  const legacy = { ...draft, imdbId: undefined, title: "Dune – Part Two" };
  assert.equal(findSeriesMovie([legacy], film), legacy);
  assert.equal(findSeriesMovie([{ ...legacy, year: "1984" }], film), undefined);
  assert.equal(findSeriesMovie([{ ...legacy, type: "book" }], film), undefined);
});

test("extractSeriesBaseTitle normalizes franchise titles", () => {
  assert.equal(extractSeriesBaseTitle("The Hunger Games: Catching Fire"), "The Hunger Games");
  assert.equal(extractSeriesBaseTitle("The Hunger Games: Mockingjay - Part 2"), "The Hunger Games");
  assert.equal(extractSeriesBaseTitle("John Wick - Chapter 2"), "John Wick");
  assert.equal(extractSeriesBaseTitle("Safe"), "Safe");
});

test("groupMediaSeries groups multi-entry series chronologically and keeps singles separate", () => {
  const sample = [
    { id: "5", type: "movie", title: "The Hunger Games: The Ballad of Songbirds & Snakes", year: "2023", status: "planned", createdAt: 5, updatedAt: 5 },
    { id: "4", type: "movie", title: "The Hunger Games: Mockingjay - Part 2", year: "2015", status: "planned", createdAt: 4, updatedAt: 4 },
    { id: "1", type: "movie", title: "The Hunger Games", year: "2012", status: "planned", createdAt: 1, updatedAt: 1 },
    { id: "2", type: "movie", title: "The Hunger Games: Catching Fire", year: "2013", status: "planned", createdAt: 2, updatedAt: 2 },
    { id: "6", type: "game", title: "Kingdom Come: Deliverance II", year: "2025", status: "planned", createdAt: 6, updatedAt: 6 },
  ];

  const grouped = groupMediaSeries(sample);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].kind, "series");
  assert.equal(grouped[0].title, "The Hunger Games");
  assert.equal(grouped[0].yearRange, "2012–2023");
  assert.deepEqual(
    plain(grouped[0].items.map((i) => i.year)),
    ["2012", "2013", "2015", "2023"]
  );
  assert.equal(grouped[1].kind, "single");
  assert.equal(grouped[1].item.id, "6");
});

test("buildMediaSections orders sections Devam Ediyor -> Listemde -> Bitirildi and keeps mixed-status series together", () => {
  const sample = [
    { id: "1", type: "movie", title: "Safe", year: "2012", status: "completed", createdAt: 1, updatedAt: 1 },
    { id: "2", type: "series", title: "Gassal", year: "2024", status: "planned", createdAt: 2, updatedAt: 2 },
    { id: "3", type: "movie", title: "The Hunger Games", year: "2012", status: "completed", createdAt: 3, updatedAt: 3 },
    { id: "4", type: "movie", title: "The Hunger Games: Catching Fire", year: "2013", status: "in_progress", createdAt: 4, updatedAt: 4 },
    { id: "5", type: "movie", title: "The Hunger Games: Mockingjay - Part 1", year: "2014", status: "planned", createdAt: 5, updatedAt: 5 },
  ];

  const sections = buildMediaSections(sample, { groupSeries: true });
  assert.deepEqual(
    plain(sections.map((s) => s.status)),
    ["in_progress", "planned", "completed"]
  );
  assert.equal(sections[0].label, "Devam Ediyor");
  assert.equal(sections[0].entries.length, 1);
  assert.equal(sections[0].entries[0].kind, "series");
  assert.equal(sections[0].entries[0].items.length, 3);
  assert.equal(sections[0].totalItems, 3);
  assert.deepEqual(plain(sections.map(s => s.countLabel)), ["1 kart · 3 eser", "1 eser", "1 eser"]);
  assert.equal(sections[1].label, "Listemde");
  assert.equal(sections[2].label, "Bitirildi");
});

test("buildMediaSections places dropped items in a separate bottom section and matchesMediaStatusFilter filters them cleanly", () => {
  const dropped = {
    id: "d1",
    type: "series",
    title: "Lost",
    year: "2004",
    status: "in_progress",
    droppedAt: "2026-05-01",
    progress: "S3 B4",
    createdAt: 1,
    updatedAt: 1,
  };
  const active = {
    id: "a1",
    type: "series",
    title: "Severance",
    year: "2022",
    status: "in_progress",
    progress: "S2 B3",
    createdAt: 2,
    updatedAt: 2,
  };
  const done = {
    id: "c1",
    type: "movie",
    title: "Arrival",
    year: "2016",
    status: "completed",
    createdAt: 3,
    updatedAt: 3,
  };

  const sections = buildMediaSections([done, dropped, active], { groupSeries: true });
  assert.deepEqual(
    plain(sections.map((s) => s.status)),
    ["in_progress", "completed", "dropped"]
  );
  assert.equal(sections[2].label, "Yarım Bıraktım");
  assert.equal(sections[2].totalItems, 1);

  assert.equal(matchesMediaStatusFilter(dropped, "all"), true);
  assert.equal(matchesMediaStatusFilter(dropped, "dropped"), true);
  assert.equal(matchesMediaStatusFilter(dropped, "in_progress"), false);
  assert.equal(matchesMediaStatusFilter(active, "in_progress"), true);
  assert.equal(matchesMediaStatusFilter(active, "dropped"), false);
});

test("applyMediaStatusChange clears droppedAt when switching away from Yarım Bıraktım", () => {
  const dropped = {
    id: "d2",
    type: "series",
    title: "Lost",
    status: "in_progress",
    droppedAt: "2026-05-01",
    progress: "S3 B4",
    createdAt: 1,
    updatedAt: 1,
  };

  for (const nextStatus of ["in_progress", "planned", "completed"]) {
    const updated = applyMediaStatusChange(dropped, nextStatus, undefined);
    assert.equal(updated.status, nextStatus);
    assert.equal(updated.droppedAt, undefined);
  }
});

test("completed items sort by finish date before pagination, with undated items last", () => {
  const items = [
    { title: "Unknown", status: "completed" },
    { title: "Planned", status: "planned" },
    { title: "Safe", status: "completed", completedDate: "2026-10-25" },
    { title: "Money Trap", status: "completed", completedDate: "2026-11-08" },
    { title: "The Hunger Games", status: "completed", completedDate: "2026-11-15" },
  ];
  const titles = (visibleCount) => plain(buildMediaSections(items, { visibleCount })
    .find(section => section.status === "completed").entries.map(entry => entry.item.title));
  assert.deepEqual(titles(3), ["The Hunger Games", "Money Trap"]);
  assert.deepEqual(titles(), ["The Hunger Games", "Money Trap", "Safe", "Unknown"]);
  assert.equal(items[0].title, "Unknown");
});

test("completed series use the latest finish date and preserve their release year range", () => {
  const [section] = buildMediaSections([
    { title: "Dune", year: "2021", completedDate: "2025-12-30" },
    { title: "Safe", year: "2012", completedDate: "2025-12-31" },
    { title: "Dune: Part Two", year: "2024", completedDate: "2026-01-01" },
  ].map(item => ({ ...item, type: "movie", status: "completed" })));
  const series = section.entries[0];
  assert.equal(series.kind, "series");
  assert.equal(series.yearRange, "2021\u20132024");
  assert.deepEqual(plain(series.items.map(item => item.year)), ["2024", "2021"]);
});

test("Yanlış IMDb kodu, bitirilen filmi başka yıla taşımaz ve boş kopya sayılmaz", async () => {
  const { load } = setupModules();
  const { collectionItems, exactCandidate } = load("../shared/mediaIdentity");
  const { findSeriesMovie, plannedSeriesMovie } = load("../shared/movieSeries");
  const { lookupMetadata } = load("../shared/mediaRefresh");
  const search = load("../shared/mediaSearch");
  const original = { title: "The Hunger Games", year: "2012", imdbId: "tt1392170" };
  const sequel = { title: "The Hunger Games: Sunrise on the Reaping", year: "2026", imdbId: "tt9999999" };
  const movies = [sequel, original];
  const empty = plannedSeriesMovie(original);
  const finished = { ...plannedSeriesMovie(original), imdbId: sequel.imdbId, status: "completed",
    review: "Notum", rating: 6.5, completedDate: "2026-11-15", runs: [{ end: "2026-11-15" }] };
  assert.equal(findSeriesMovie([empty, finished], original, movies), finished);
  assert.equal(findSeriesMovie([finished], sequel, movies), undefined);
  assert.deepEqual(plain(collectionItems([empty, finished])), [plain(finished)]);
  assert.equal(collectionItems([{ ...empty, progress: "1 saat" }, finished]).length, 2);
  assert.equal(exactCandidate(finished, movies), original);
  assert.equal(exactCandidate({ ...finished, year: undefined }, [original, { ...sequel, title: original.title }]), undefined);
  search.searchMediaCatalog = async () => [sequel, { ...original, creator: "Oyuncu", posterUrl: "https://example.com/a.jpg" }];
  search.fetchMediaDetails = async id => {
    assert.equal(id, original.imdbId);
    return { director: "Yönetmen", runtimeMinutes: 142, rating: 7.2 };
  };
  for (const entry of [finished, empty]) {
    const { item } = await lookupMetadata(entry, { verify: true });
    assert.equal(item.imdbId, original.imdbId);
    assert.equal(item.runtimeMinutes, 142);
    assert.equal(item.director, "Yönetmen");
    assert.equal(item.creator, "Oyuncu");
    assert.equal(item.posterUrl, "https://example.com/a.jpg");
    for (const key of ["rating", "review", "runs", "completedDate", "status"]) assert.equal(item[key], entry[key]);
  }
});

test("Yeni film ve dizi puansız başlar", () => {
  const { newMediaItem } = setupModules().load("../shared/media");
  for (const type of ["movie", "series"]) {
    const item = newMediaItem(type);
    assert.equal(item.status, "planned");
    assert.equal(item.rating, undefined);
    assert.equal(applyMediaStatusChange(item, "completed").rating, undefined);
  }
});

test("Geçmiş kayıtlar sayfalamadan önce yıl ve Türkçe başlıkla sıralanır", () => {
  const entries = [["Z", 2020], ["Ü"], ["Ç", 2020], ["C", 2020], ["A"], ["B", 2022]]
    .map(([title, historicalYear]) => ({ title, historicalYear, id: title, isHistorical: true, status: "completed", type: "book" }));
  entries.push({ title: "Yeni", status: "completed", type: "book" });
  const titles = visibleCount => plain(buildMediaSections(entries, { visibleCount })[0].entries.map(e => e.item.title));
  assert.deepEqual(titles(2), ["Yeni", "B"]);
  assert.deepEqual(titles(), ["Yeni", "B", "C", "Ç", "Z", "A", "Ü"]);
});

test("Seri üyeliği farklı isimleri birleştirir ve eski kayıtlar çıkış sırasını korur", () => {
  const { archiveMovie, canArchiveMovie, plannedSeriesMovie } = setupModules().load("../shared/movieSeries");
  const movies = ["Başlangıç", "Bambaşka bir ad", "Son"].map((title, i) =>
    plannedSeriesMovie({ title, year: String(2001 + i), imdbId: "tt100000" + i }));
  const catalog = new Map(movies.map(m => [m.id, { key: "catalog:1", title: "Üçleme" }]));
  const archived = movies.map(archiveMovie);
  const [card] = buildMediaSections(archived.slice().reverse(), { catalog })[0].entries;
  assert.equal(card.title, "Üçleme");
  assert.deepEqual(plain(card.items.map(m => m.id)), movies.map(m => m.id));
  for (const m of archived) {
    assert.equal(m.isHistorical, true);
    assert.equal(m.completedDate ?? m.historicalYear ?? m.rating, undefined);
    assert.equal(canArchiveMovie(m), false);
  }
  assert.equal(canArchiveMovie({ ...movies[0], rating: 8 }), false);
  assert.equal(canArchiveMovie({ ...movies[0], status: "in_progress" }), false);
  assert.equal(canArchiveMovie(movies[0]), true);
  assert.equal(canArchiveMovie(undefined), true);
});

test("Harry Potter başlıkları katalog çevrimdışıyken de tek karttır", () => {
  const items = ["Sorcerer's Stone", "Chamber of Secrets", "Prisoner of Azkaban", "Goblet of Fire",
    "Order of the Phoenix", "Half-Blood Prince", "Deathly Hallows – Part 1", "Deathly Hallows – Part 2"]
    .map((name, i) => ({ id: String(i), title: "Harry Potter and the " + name, type: "movie" }));
  const cards = groupMediaSeries(items);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].title, "Harry Potter");
  assert.equal(cards[0].items.length, 8);
});

test("Katalog örtüşmeleri üçlemeyi bölmez, toplamlar sayfadan bağımsızdır", () => {
  const { matchMovieGroups } = setupModules().load("../shared/movieSeries");
  const { mediaPage } = setupModules().load("../shared/mediaGrouping");
  const trilogy = ["Batman Begins", "The Dark Knight", "The Dark Knight Rises"].map((title,i) => ({
    title, year: ["2005","2008","2012"][i], id: String(i), type: "movie", status: "planned",
    imdbId: ["tt0372784","tt0468569","tt1345836"][i] }));
  const singles = Array.from({length: 41}, (_,i) => ({title: "Film" + i, id: "x"+i, type:"movie", status:"planned"}));
  const items = [trilogy[0], ...singles, ...trilogy.slice(1)];
  const catalog = matchMovieGroups(items,[trilogy.slice(1),trilogy]);
  const page = mediaPage(items,catalog,36);
  assert.equal(page.sections[0].entries[0].items.length,3);
  assert.equal(page.sections[0].countLabel,"42 kart · 44 eser");
  assert.equal(page.total,42);
  assert.equal(page.shown,36);
  assert.equal(mediaPage(items.slice(1,42),catalog,36).shown,41);
});
test("Yol Arkadaşım gibi numaralı filmler için başlık ve oyuncu birlikte doğrulanır", () => {
  const { numberedSeries } = setupModules().load("../shared/movieSeries");
  const seed = { title:"Travel Mates", imdbId:"tt7535792", year:"2017", creator:"Oğuzhan Koç, İbrahim Büyükak", suggestedType:"movie" };
  const sequel = { ...seed, title:"Travel Mates 2", imdbId:"tt8748256", year:"2018", creator:"İbrahim Büyükak, Oğuzhan Koç" };
  const unrelated = { ...seed, title:"Travel Mates 3", imdbId:"tt9999999", creator:"Başka Oyuncu" };
  assert.deepEqual(plain(numberedSeries(seed.imdbId,[sequel,unrelated,seed])).map(m=>m.imdbId),[seed.imdbId,sequel.imdbId]);
  assert.deepEqual(plain(numberedSeries(seed.imdbId,[unrelated,seed])),[]);
});
test("Yenilemede başarısız, değişmeyen ve kaydedilen eserler ayrılır",async()=>{
  const {load}=setupModules();
  const search=load("../shared/mediaSearch");
  const {refreshMediaCollectionMetadata,needsMediaMetadataRefresh}=load("../shared/mediaRefresh");
  const rows=[1,2,3].map(i=>({id:String(i),title:"Film"+i,type:"movie",imdbId:"tt000000"+i,imdbRating:7,year:"2020"}));
  search.searchMediaCatalog=async()=>[];
  search.fetchMediaDetails=async id=>id.endsWith("1")?{}:{rating:id.endsWith("2")?7:8};
  const saves=[];
  const result=await refreshMediaCollectionMetadata(rows,(_,updated)=>{saves.push(updated)});
  assert.deepEqual(plain(result),{checked:3,updated:1,unchanged:1,failed:1,unsaved:0});
  assert.equal(saves.length,1);
  assert.equal(needsMediaMetadataRefresh(rows[1]),false);
  assert.equal(needsMediaMetadataRefresh(rows[1], Date.now()+86401000),true);
});

test("Türkçe adlar özgün kaydı değiştirmez, iki dilde ve Türkçe klavyesiz aranır", () => {
  const { displayTitle, matchesTitle, rememberName } = setupModules().load("../shared/movieNames");
  const film = { imdbId:"tt0060196", title:"The Good, the Bad and the Ugly" };
  assert.equal(displayTitle(film),"İyi, Kötü ve Çirkin");
  assert.ok(matchesTitle(film,"iyi kotu ve cirkin"));
  assert.ok(matchesTitle(film,"the good"));
  assert.equal(displayTitle({...film,title:"Özel ad"}),"Özel ad");
  rememberName("tt0816692","Interstellar","Yıldızlararası");
  assert.equal(displayTitle({imdbId:"tt0816692",title:"Interstellar"}),"Interstellar");
  rememberName("tt9999900","Example","Örnek");
  assert.equal(displayTitle({imdbId:"tt9999900",title:"Example"}),"Örnek");
});

test("Karun Hazinesi güncel kartta eski filmleri tarihsiz ve sayacı bozmadan gösterir", () => {
  const { mediaPage, mediaDateLabel } = setupModules().load("../shared/mediaGrouping");
  const films = ["tt0470883","tt8442644"].map((imdbId,i)=>({imdbId,id:imdbId,title:["Magic Carpet Ride","Money Trap"][i],
    type:"movie",year:["2005","2019"][i],status:"completed",isHistorical:true}));
  const show = { id:"show",type:"series",title:"Money Trap: The Karun Treasure",imdbId:"tt38732131",status:"completed",completedDate:"2026-11-08",year:"2026-2026" };
  const all = [...films,show];
  const section = mediaPage([show],new Map(),36,all).sections[0];
  assert.equal(section.countLabel,"1 güncel · 2 geçmiş");
  assert.equal(section.entries[0].title,"Organize İşler");
  assert.equal(section.entries[0].mixed,true);
  assert.deepEqual(plain(section.entries[0].items.map(mediaDateLabel)),["08.11.2026","Geçmişte","Geçmişte"]);
  assert.equal(mediaPage(all,new Map(),36).total,1);
});

test("Numaralı alt başlıklar ve farklı IMDb adları ağ olmadan da birleşir", () => {
  for (const titles of [["Deneme","Deneme 2: Dönüş"],["Oh Dear","Eyyvah Eyvah 2"]]) {
    const rows = titles.map((title,i)=>({title,id:String(i),type:"movie",imdbId:titles[0]==="Oh Dear"?["tt1594918","tt1801051"][i]:undefined}));
    assert.equal(groupMediaSeries(rows).length,1);
  }
});

test("Kısmi katalogda yeni numaralı devam filmi aynı karta girer", () => {
  const items = ["Travel Mates","Travel Mates 2","Yol Arkadaşım 3: Dönüş"].map((title,i) => ({
    id:String(i), type:"movie", title, imdbId:["tt7535792","tt8748256","tt9999999"][i],
    status:i ? "planned" : "completed"
  }));
  const sections = buildMediaSections(items);
  assert.equal(sections.length,1);
  assert.equal(sections[0].countLabel,"1 kart · 3 eser");
  assert.equal(sections[0].entries[0].title,"Yol Arkadaşım");
});

test("Tekrarlanan yıllar tek yıl gösterilir, gerçek aralık korunur", () => {
  const {displayYear} = setupModules().load("../shared/movieNames");
  for(const year of ["2026-2026","2026 – 2026","2026—2026"]) assert.equal(displayYear(year),"2026");
  assert.equal(displayYear("2022-2026"),"2022-2026");
});

test("Koleksiyon yönetmen araması ve yarım bırakılan kartlar iki platformda aynı kurala uyar",()=>{
  const {mediaView,mediaActions}=setupModules().load("../shared/mediaGrouping");
  const a={id:"a",type:"series",title:"Test",director:"İlker",status:"in_progress",createdAt:1};
  const b={...a,id:"b",createdAt:2,droppedAt:3};
  const result=mediaView([a,b],"all","all","all"," ilker ");
  assert.deepEqual(plain(result.filtered.map(x=>x.id)),["b","a"]);
  assert.equal(result.inProgressCount,1);
  assert.equal(result.counts.series,2);
  assert.equal(mediaActions(b).canStep,false);
  assert.equal(mediaActions(b).mobileFinish,false);
  assert.equal(mediaActions(a).desktopFinish,true);
});
