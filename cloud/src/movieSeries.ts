import type { SeriesMovie } from "../../shared/movieSeries";

type Binding = Partial<Record<"localized" | "label" | "series" | "id" | "title" | "year", { value: string; "xml:lang"?: string }>>;

export async function fetchMovieCatalog(imdbId: string, fetcher = fetch) {
  if (!/^tt\d{5,12}$/.test(imdbId)) return { movies: [] };
  const query = `SELECT ?localized ?series (SAMPLE(?seriesName) AS ?label) ?film ?id (SAMPLE(?name) AS ?title) (MIN(YEAR(?date)) AS ?year) WHERE {
    { ?seed wdt:P345 "${imdbId}"; rdfs:label ?localized. FILTER(LANG(?localized) IN ("tr","en")) } UNION {
    ?seed wdt:P345 "${imdbId}"; (wdt:P179|^wdt:P527) ?series.
    FILTER EXISTS { ?series wdt:P31/wdt:P279* wd:Q24856 }
    ?film (wdt:P179|^wdt:P527) ?series; wdt:P345 ?id; wdt:P577 ?date; wdt:P1476 ?name; wdt:P31/wdt:P279* wd:Q11424 .
    OPTIONAL { ?series rdfs:label ?seriesName FILTER(LANG(?seriesName) = "en") }
    } UNION {
    ?seed wdt:P345 "${imdbId}"; (wdt:P155|wdt:P156) ?neighbor.
    ?seed (wdt:P155|wdt:P156)* ?film.
    ?film wdt:P345 ?id; wdt:P577 ?date; wdt:P1476 ?name; wdt:P31/wdt:P279* wd:Q11424 .
    BIND("sequels" AS ?series)
    }
  } GROUP BY ?localized ?series ?film ?id LIMIT 120`;
  const response = await fetcher("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query), {
    headers: { "User-Agent": "ACKDeck/2.8 (https://github.com/alicankala/ack-deck)" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Wikidata yanıt vermedi.");
  const data = await response.json() as { results: { bindings: Binding[] } };
  const groups = new Map<string, Map<string, SeriesMovie>>();
  for (const row of data.results.bindings) {
    const series = row.series?.value;
    const id = row.id?.value ?? "";
    const title = row.title?.value.trim();
    const year = row.year?.value ?? "";
    if (!series || !/^tt\d{5,12}$/.test(id) || !title || title.length > 160 || !/^\d{4}$/.test(year)) continue;
    const group = groups.get(series) ?? new Map<string, SeriesMovie>();
    group.set(id, { imdbId: id, title, year, seriesTitle: row.label?.value.trim().slice(0, 160) });
    groups.set(series, group);
  }
  // Prefer a specific film series over a wider cinematic universe.
  const sequels = groups.get("sequels");
  groups.delete("sequels");
  const match = [...groups.values()].filter(group => group.size > 1 && group.has(imdbId))
    .sort((a, b) => a.size - b.size)[0] ??
    (sequels && sequels.size > 1 && sequels.has(imdbId) ? sequels : undefined);
  const label = (lang: string) => data.results.bindings.find(row => row.localized?.["xml:lang"] === lang)?.localized?.value;
  const movies = match ? [...match.values()].sort((a, b) => a.year.localeCompare(b.year)) : [];
  return { movies, original: label("en")?.slice(0,160), preferred: label("tr")?.replace(/ [(](?:\d{4} )?film(?:, \d{4})?[)]$/i, "").slice(0,160) };
}

export async function fetchMovieSeries(imdbId: string, fetcher = fetch) {
  return (await fetchMovieCatalog(imdbId, fetcher)).movies;
}
