import type { SeriesMovie } from "../../shared/movieSeries";

type Binding = Partial<Record<"label" | "series" | "id" | "title" | "year", { value: string }>>;

export async function fetchMovieSeries(imdbId: string, fetcher = fetch): Promise<SeriesMovie[]> {
  if (!/^tt\d{5,12}$/.test(imdbId)) return [];
  const query = `SELECT ?series (SAMPLE(?seriesName) AS ?label) ?film ?id (SAMPLE(?name) AS ?title) (MIN(YEAR(?date)) AS ?year) WHERE {
    ?seed wdt:P345 "${imdbId}"; (wdt:P179|^wdt:P527) ?series.
    ?film (wdt:P179|^wdt:P527) ?series; wdt:P345 ?id; wdt:P577 ?date; wdt:P1476 ?name; wdt:P31/wdt:P279* wd:Q11424 .
    OPTIONAL { ?series rdfs:label ?seriesName FILTER(LANG(?seriesName) = "en") }
  } GROUP BY ?series ?film ?id LIMIT 120`;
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
  const match = [...groups.values()].filter(group => group.size > 1 && group.has(imdbId))
    .sort((a, b) => a.size - b.size)[0];
  return match ? [...match.values()].sort((a, b) => a.year.localeCompare(b.year)) : [];
}
