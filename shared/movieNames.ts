import type { SeriesMovie } from "./movieSeries";

// Public IMDb aliases. Keep stored titles intact for sync and metadata lookups.
type Film = [id: string, year: string, original: string, preferred: string];
const names = new Map<string, { original: string; preferred: string; series?: string }>();
const families = new Map<string, SeriesMovie[]>();

function register(series: string, ...films: Film[]) {
  const movies = films.map(([id, year, title, preferred]) => {
    const imdbId = "tt" + id;
    names.set(imdbId, { original: title, preferred, series });
    return { imdbId, year, title, seriesTitle: series };
  });
  if (series) for (const movie of movies) families.set(movie.imdbId, movies);
}

register("Aile Arasında", ["7642818","2017","Between Family","Aile Arasında"], ["43350807","2026","2 Aile Arasinda","2 Aile Arasında"]);
register("Organize İşler", ["0470883","2005","Magic Carpet Ride","Organize İşler"], ["8442644","2019","Money Trap","Organize İşler: Sazan Sarmalı"]);
register("Eyyvah Eyvah", ["1594918","2010","Oh Dear","Eyyvah Eyvah"], ["1801051","2011","Eyyvah Eyvah 2","Eyyvah Eyvah 2"], ["3478046","2014","Eyyvah Eyvah 3","Eyyvah Eyvah 3"]);
register("G.O.R.A.", ["0384116","2004","G.O.R.A.","G.O.R.A."], ["1286126","2008","A.R.O.G","A.R.O.G."], ["6697582","2018","Arif V 216","Arif V 216"]);
register("Yol Arkadaşım", ["7535792","2017","Travel Mates","Yol Arkadaşım"], ["8748256","2018","Travel Mates 2","Yol Arkadaşım 2"]);
register("Vizontele", ["0270053","2001","Vizontele","Vizontele"], ["0399854","2003","Vizontele Tuuba","Vizontele Tuuba"]);
register("Düğün Dernek", ["3347976","2013","Dügün Dernek","Düğün Dernek"], ["5114588","2015","Dügün Dernek 2: Sünnet","Düğün Dernek 2: Sünnet"]);
register("Sağ Salim", ["2355823","2012","Sag Salim","Sağ Salim"], ["3472892","2014","Sag Salim 2: Sil Bastan","Sağ Salim 2: Sil Baştan"], ["29551264","2023","Sag Salim 3: Ölü ya da Diri","Sağ Salim 3: Ölü ya da Diri"]);
register("Ölümlü Dünya", ["7748244","2018","Mortal World","Ölümlü Dünya"], ["27933364","2023","Mortal World 2","Ölümlü Dünya 2"]);
register("Dağ", ["2471640","2012","The Mountain","Dağ"], ["5813916","2016","The Mountain II","Dağ II"]);
register("Maskeli Beşler", ["0486708","2005","The Masked Gang","Maskeli Beşler: İntikam Peşinde"], ["0949751","2007","The Masked Gang: Iraq","Maskeli Beşler: Irak"], ["1189383","2008","The Masked Gang: Cyprus","Maskeli Beşler: Kıbrıs"]);
register("Kara Şövalye", ["0372784","2005","Batman Begins","Batman Başlıyor"], ["0468569","2008","The Dark Knight","Kara Şövalye"], ["1345836","2012","The Dark Knight Rises","Kara Şövalye Yükseliyor"]);
register("Açlık Oyunları",
  ["1392170","2012","The Hunger Games","Açlık Oyunları"],
  ["1951264","2013","The Hunger Games: Catching Fire","Açlık Oyunları: Ateşi Yakalamak"],
  ["1951265","2014","The Hunger Games: Mockingjay – Part 1","Açlık Oyunları: Alaycı Kuş – Bölüm 1"],
  ["1951266","2015","The Hunger Games: Mockingjay – Part 2","Açlık Oyunları: Alaycı Kuş – Bölüm 2"],
  ["10545296","2023","The Hunger Games: The Ballad of Songbirds and Snakes","Açlık Oyunları: Kuşların ve Yılanların Şarkısı"],
  ["32558705","2026","The Hunger Games: Sunrise on the Reaping","Açlık Oyunları: Hasatta Gündoğumu"]);
register("Harry Potter",
  ["0241527","2001","Harry Potter and the Sorcerer's Stone","Harry Potter ve Felsefe Taşı"],
  ["0295297","2002","Harry Potter and the Chamber of Secrets","Harry Potter ve Sırlar Odası"],
  ["0304141","2004","Harry Potter and the Prisoner of Azkaban","Harry Potter ve Azkaban Tutsağı"],
  ["0330373","2005","Harry Potter and the Goblet of Fire","Harry Potter ve Ateş Kadehi"],
  ["0373889","2007","Harry Potter and the Order of the Phoenix","Harry Potter ve Zümrüdüanka Yoldaşlığı"],
  ["0417741","2009","Harry Potter and the Half-Blood Prince","Harry Potter ve Melez Prens"],
  ["0926084","2010","Harry Potter and the Deathly Hallows – Part 1","Harry Potter ve Ölüm Yadigârları – Bölüm 1"],
  ["1201607","2011","Harry Potter and the Deathly Hallows – Part 2","Harry Potter ve Ölüm Yadigârları – Bölüm 2"]);

register("",
  ["0816692","2014","Interstellar","Interstellar"], ["0137523","1999","Fight Club","Fight Club"],
  ["0060196","1966","The Good, the Bad and the Ugly","İyi, Kötü ve Çirkin"],
  ["0111161","1994","The Shawshank Redemption","Esaretin Bedeli"],
  ["0476735","2005","My Father and My Son","Babam ve Oğlum"],
  ["1016150","2022","All Quiet on the Western Front","Batı Cephesinde Yeni Bir Şey Yok"],
  ["6316138","2017","Ayla: The Daughter of War","Ayla"], ["11527964","2020","Bayi Toplantisi","Bayi Toplantısı"],
  ["2142711","2012","Berlin Kaplani","Berlin Kaplanı"], ["0450259","2006","Blood Diamond","Kanlı Elmas"],
  ["2610768","2013","Celal and Ceren","Celal ile Ceren"], ["1668191","2010","Hunting Season","Av Mevsimi"],
  ["10431500","2019","Miracle in Cell No. 7","7. Koğuştaki Mucize"], ["6721848","2017","Overnight Republic","Kolonya Cumhuriyeti"],
  ["9500372","2019","Pocket Hercules: Naim Süleymanoglu","Cep Herkülü: Naim Süleymanoğlu"],
  ["0120815","1998","Saving Private Ryan","Er Ryan’ı Kurtarmak"], ["0108052","1993","Schindler's List","Schindler’in Listesi"],
  ["0945513","2011","Source Code","Yaşam Şifresi"], ["1171701","2009","The Breath","Nefes: Vatan Sağolsun"],
  ["0120689","1999","The Green Mile","Yeşil Yol"], ["0827503","2006","The Magician","Hokkabaz"],
  ["0253474","2002","The Pianist","Piyanist"], ["0482571","2006","The Prestige","Prestij"],
  ["8197998","2018","Wolf","Börü"], ["1567448","2009","Yahsi Bati - The Ottoman Cowboys","Yahşi Batı"],
  ["1656190","2012","Safe","Koruyucu"], ["0209144","2000","Memento","Akıl Defteri"]);

names.set("tt38732131", { original: "Money Trap: The Karun Treasure", preferred: "Organize İşler: Karun Hazinesi", series: "Organize İşler" });
names.set("tt7146600", { original: "Wolf", preferred: "Börü", series: "Börü" });
names.set("tt13238304", { original: "The Life and Movies of Ersan Kuneri", preferred: "Erşan Kuneri" });
names.set("tt8197998", { original: "Wolf", preferred: "Börü", series: "Börü" });

export const localSeries = (id?: string) => families.get(id ?? "");
type Title = { title: string; imdbId?: string; type?: string; suggestedType?: string };
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/ı/g,"i").replace(/[\p{M}\p{P}\s]/gu,"");
const movieName = (item: Title) => (item.type ?? item.suggestedType ?? "movie").match(/^(movie|series)$/)
  ? names.get(item.imdbId ?? "") : undefined;

export function familyName(item: Title) {
  return movieName(item)?.series;
}

export function rememberName(id: string, original: string, preferred: string) {
  if (!names.has(id) && /^tt\d{5,12}$/.test(id) && original && preferred && preferred.length <= 160)
    names.set(id, { original, preferred });
}

export function displayTitle(item: Title) {
  const name = movieName(item);
  return name && fold(name.original) === fold(item.title) ? name.preferred : item.title;
}

export function matchesTitle(item: Title, query: string) {
  const name = movieName(item);
  const q = fold(query);
  return q ? [item.title, name?.original, name?.preferred, name?.series].some(s => s && fold(s).includes(q))
    : item.title.includes(query.trim());
}

export function displayYear(year?: string) {
  return year?.replace(/^(\d{4})\s*[-–—]\s*\1$/, "$1");
}
