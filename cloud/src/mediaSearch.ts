import type { MediaSearchCandidate } from "../../shared/mediaSearch";
import type { MediaType } from "../../shared/media";

function toHttps(url: unknown): string | undefined {
  if (typeof url !== "string" || !url.trim()) return undefined;
  const normalized = url.trim().replace(/^http:\/\//i, "https://");
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined;
    return parsed.toString().slice(0, 580);
  } catch {
    return undefined;
  }
}

async function searchImdb(
  q: string,
  fetcher: typeof fetch,
): Promise<MediaSearchCandidate[]> {
  const clean = encodeURIComponent(q.toLowerCase().trim());
  const url = `https://v3.sg.media-imdb.com/suggestion/x/${clean}.json`;
  try {
    const res = await fetcher(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { d?: Array<Record<string, unknown>> };
    if (!Array.isArray(data?.d)) return [];
    return data.d
      .filter((entry) => typeof entry.l === "string")
      .map((entry) => {
        const qid = typeof entry.qid === "string" ? entry.qid : "";
        const qDesc = typeof entry.q === "string" ? entry.q : "";
        let suggestedType: MediaType | undefined;
        if (qid === "movie" || qid === "tvMovie" || qid === "short" || qDesc.includes("feature")) {
          suggestedType = "movie";
        } else if (qid === "tvSeries" || qid === "tvMiniSeries" || qDesc.includes("series")) {
          suggestedType = "series";
        } else if (qid === "videoGame") {
          suggestedType = "game";
        }

        const rawImg = (entry.i as { imageUrl?: string } | undefined)?.imageUrl;
        const posterUrl = rawImg
          ? toHttps(rawImg.replace(/\._V1_.*\./, "._V1_QL75_UX400."))
          : undefined;

        const year = typeof entry.yr === "string" && entry.yr
          ? entry.yr
          : typeof entry.y === "number" && entry.y > 1800
          ? String(entry.y)
          : undefined;

        const creator = typeof entry.s === "string" ? entry.s.slice(0, 140) : undefined;
        const imdbId = typeof entry.id === "string" && /^tt\d{5,12}$/.test(entry.id) ? entry.id : undefined;

        return {
          title: String(entry.l).slice(0, 160),
          year,
          creator,
          posterUrl,
          suggestedType,
          imdbId,
        };
      });
  } catch {
    return [];
  }
}

export async function searchPublicMedia(
  type: string,
  query: string,
  fetcher: typeof fetch = fetch,
): Promise<MediaSearchCandidate[]> {
  const q = query.trim().slice(0, 100);
  if (q.length < 2) return [];

  if (type === "movie" || type === "series") {
    const imdbItems = await searchImdb(q, fetcher);

    let tvMazeItems: MediaSearchCandidate[] = [];
    if (type === "series" || imdbItems.length === 0) {
      try {
        const tmUrl = `https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`;
        const res = await fetcher(tmUrl, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const data = (await res.json()) as Array<{ show?: Record<string, unknown> }>;
          tvMazeItems = (Array.isArray(data) ? data : [])
            .map((entry) => entry.show)
            .filter((s): s is Record<string, unknown> => !!s && typeof s.name === "string")
            .slice(0, 5)
            .map((show) => {
              const premiered = typeof show.premiered === "string" ? show.premiered.slice(0, 4) : "";
              const ended = typeof show.ended === "string" ? show.ended.slice(0, 4) : "";
              const year = premiered ? (ended && ended !== premiered ? `${premiered}-${ended}` : premiered) : undefined;
              const imgObj = show.image as { medium?: string; original?: string } | null | undefined;
              const networkObj = (show.network ?? show.webChannel) as { name?: string } | null | undefined;
              const genres = Array.isArray(show.genres) ? show.genres.slice(0, 2).join(", ") : "";
              const creator = [networkObj?.name, genres].filter(Boolean).join(" · ").slice(0, 140) || undefined;
              const avgRuntime = typeof show.averageRuntime === "number" && show.averageRuntime > 0 ? `~${show.averageRuntime} dk/bölüm` : undefined;
              return {
                title: String(show.name).slice(0, 160),
                year,
                creator,
                posterUrl: toHttps(imgObj?.original ?? imgObj?.medium),
                progressHint: avgRuntime,
                suggestedType: "series" as MediaType,
              };
            });
        }
      } catch {}
    }

    // Enrich IMDb items with TVMaze runtime if available
    for (const item of imdbItems) {
      if (item.suggestedType === "series" && !item.progressHint) {
        const tmMatch = tvMazeItems.find((tm) => tm.title.toLowerCase() === item.title.toLowerCase());
        if (tmMatch?.progressHint) item.progressHint = tmMatch.progressHint;
      }
    }

    const combined: MediaSearchCandidate[] = [];
    const seenTitles = new Set<string>();

    const addCand = (c: MediaSearchCandidate) => {
      const norm = `${c.title.toLowerCase().trim()}#${c.year ?? ""}`;
      if (!seenTitles.has(norm)) {
        seenTitles.add(norm);
        combined.push(c);
      }
    };

    let itunesMovies: MediaSearchCandidate[] = [];
    if (type === "movie" && imdbItems.length === 0) {
      try {
        const itUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=movie&limit=6`;
        const res = await fetcher(itUrl, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
          itunesMovies = (Array.isArray(data?.results) ? data.results : [])
            .filter((r) => typeof r.trackName === "string")
            .slice(0, 6)
            .map((r) => {
              const rel = typeof r.releaseDate === "string" ? r.releaseDate.slice(0, 4) : undefined;
              const rawArt = typeof r.artworkUrl100 === "string" ? r.artworkUrl100.replace("100x100bb", "400x400bb") : undefined;
              return {
                title: String(r.trackName).slice(0, 160),
                year: rel && /^\d{4}$/.test(rel) ? rel : undefined,
                creator: typeof r.artistName === "string" ? r.artistName.slice(0, 140) : undefined,
                posterUrl: toHttps(rawArt),
                suggestedType: "movie" as MediaType,
              };
            });
        }
      } catch {}
    }

    // Pass 1: exact requested type
    for (const item of imdbItems) {
      if (item.suggestedType === type) addCand(item);
    }
    if (type === "movie") {
      for (const m of itunesMovies) addCand(m);
    }
    if (type === "series") {
      for (const tm of tvMazeItems) addCand(tm);
    }

    // Pass 2: cross-type matches (e.g. user selected movie but searched Breaking Bad, or vice versa)
    for (const item of imdbItems) {
      if (item.suggestedType && item.suggestedType !== type) addCand(item);
    }
    if (type === "movie" && tvMazeItems.length > 0) {
      for (const tm of tvMazeItems) addCand(tm);
    }

    // Pass 3: untyped franchise/general matches
    for (const item of imdbItems) {
      if (!item.suggestedType) addCand(item);
    }

    if (combined.length > 0) {
      return combined.slice(0, 6);
    }
  }

  if (type === "book") {
    const gUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=6&printType=books`;
    try {
      const res = await fetcher(gUrl, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = (await res.json()) as { items?: Array<{ volumeInfo?: Record<string, unknown> }> };
        const items = (data.items ?? [])
          .map((i) => i.volumeInfo)
          .filter((v): v is Record<string, unknown> => !!v && typeof v.title === "string");
        if (items.length > 0) {
          return items.slice(0, 6).map((v) => {
            const authors = Array.isArray(v.authors) ? v.authors.slice(0, 2).join(", ") : undefined;
            const pub = typeof v.publishedDate === "string" ? v.publishedDate.slice(0, 4) : undefined;
            const imgLinks = v.imageLinks as { thumbnail?: string; smallThumbnail?: string } | undefined;
            const pages = typeof v.pageCount === "number" && v.pageCount > 0 ? `${v.pageCount} sayfa` : undefined;
            return {
              title: String(v.title).slice(0, 160),
              year: pub && /^\d{4}$/.test(pub) ? pub : undefined,
              creator: authors?.slice(0, 140),
              posterUrl: toHttps(imgLinks?.thumbnail ?? imgLinks?.smallThumbnail),
              progressHint: pages,
              suggestedType: "book" as MediaType,
            };
          });
        }
      }
    } catch {}

    const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=6`;
    const olRes = await fetcher(olUrl, { signal: AbortSignal.timeout(6000) });
    if (!olRes.ok) return [];
    const olData = (await olRes.json()) as { docs?: Array<Record<string, unknown>> };
    return (olData.docs ?? [])
      .filter((d) => typeof d.title === "string")
      .slice(0, 6)
      .map((d) => {
        const authors = Array.isArray(d.author_name) ? d.author_name.slice(0, 2).join(", ") : undefined;
        const year = typeof d.first_publish_year === "number" ? String(d.first_publish_year) : undefined;
        const coverId = typeof d.cover_i === "number" ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined;
        const pages = typeof d.number_of_pages_median === "number" && d.number_of_pages_median > 0 ? `${d.number_of_pages_median} sayfa` : undefined;
        return {
          title: String(d.title).slice(0, 160),
          year,
          creator: authors?.slice(0, 140),
          posterUrl: toHttps(coverId),
          progressHint: pages,
          suggestedType: "book" as MediaType,
        };
      });
  }

  if (type === "game") {
    // 1. Steam store search
    try {
      const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=turkish&cc=TR`;
      const res = await fetcher(url, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const data = (await res.json()) as { items?: Array<Record<string, unknown>> };
        const items = (data.items ?? []).filter((i) => typeof i.name === "string");
        if (items.length > 0) {
          return items.slice(0, 6).map((i) => {
            const appId = typeof i.id === "number" ? i.id : undefined;
            const headerImg = appId
              ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`
              : typeof i.tiny_image === "string"
              ? i.tiny_image
              : undefined;
            return {
              title: String(i.name).slice(0, 160),
              creator: "Steam",
              posterUrl: toHttps(headerImg),
              suggestedType: "game" as MediaType,
            };
          });
        }
      }
    } catch {}

    // 2. IMDb game fallback
    const imdbItems = await searchImdb(q, fetcher);
    const gameItems = imdbItems.filter((i) => i.suggestedType === "game");
    if (gameItems.length > 0) return gameItems.slice(0, 6);
  }

  return [];
}

export async function fetchImdbRating(imdbId: string, fetcher: typeof fetch = fetch): Promise<number | undefined> {
  const cleanId = (imdbId || "").trim();
  if (!/^tt\d{5,12}$/.test(cleanId)) return undefined;

  // 1. Try Agregarr rating API proxy
  try {
    const res = await fetcher(`https://api.agregarr.org/api/ratings?id=${cleanId}`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    });
    if (res.ok) {
      const data = (await res.json()) as Array<{ rating?: number }>;
      if (Array.isArray(data) && typeof data[0]?.rating === "number" && data[0].rating > 0) {
        return Math.round(data[0].rating * 10) / 10;
      }
    }
  } catch {}

  // 2. Fallback to TVMaze for series
  try {
    const res = await fetcher(`https://api.tvmaze.com/lookup/shows?imdb=${cleanId}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = (await res.json()) as { rating?: { average?: number } };
      if (typeof data?.rating?.average === "number" && data.rating.average > 0) {
        return Math.round(data.rating.average * 10) / 10;
      }
    }
  } catch {}

  return undefined;
}

export type WikidataMediaExtras = {
  director?: string;
  runtimeMinutes?: number;
};

export async function fetchTvMazeSeriesCreator(
  imdbId: string,
  fetcher: typeof fetch = fetch,
): Promise<string | undefined> {
  const cleanId = (imdbId || "").trim();
  if (!/^tt\d{5,12}$/.test(cleanId)) return undefined;
  try {
    const showRes = await fetcher(`https://api.tvmaze.com/lookup/shows?imdb=${cleanId}`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    });
    if (!showRes.ok) return undefined;
    const show = (await showRes.json()) as { id?: number };
    if (typeof show?.id !== "number" || !Number.isInteger(show.id) || show.id <= 0) return undefined;

    const crewRes = await fetcher(`https://api.tvmaze.com/shows/${show.id}/crew`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    });
    if (!crewRes.ok) return undefined;
    const crew = (await crewRes.json()) as Array<{ type?: string; person?: { name?: string } }>;
    if (!Array.isArray(crew) || crew.length === 0) return undefined;

    const pickByType = (role: string): string[] =>
      Array.from(
        new Set(
          crew
            .filter((c) => typeof c.type === "string" && c.type.toLowerCase() === role)
            .map((c) => (typeof c.person?.name === "string" ? c.person.name.trim() : ""))
            .filter(Boolean),
        ),
      );

    const creators = pickByType("creator");
    const chosen = creators.length > 0 ? creators : pickByType("showrunner");
    if (chosen.length === 0) return undefined;
    return chosen.slice(0, 2).join(", ").slice(0, 140);
  } catch {
    return undefined;
  }
}

export async function fetchWikidataMediaExtras(
  imdbId: string,
  type: "movie" | "series" | string = "movie",
  fetcher: typeof fetch = fetch,
): Promise<WikidataMediaExtras> {
  const cleanId = (imdbId || "").trim();
  if (!/^tt\d{5,12}$/.test(cleanId)) return {};
  const isSeries = type === "series";
  const sparql = [
    "SELECT",
    "(GROUP_CONCAT(DISTINCT ?dirLabel; separator=\", \") AS ?directors)",
    "(GROUP_CONCAT(DISTINCT ?creatorLabel; separator=\", \") AS ?creators)",
    "(SAMPLE(?duration) AS ?dur)",
    "WHERE {",
    `  ?item wdt:P345 "${cleanId}".`,
    "  OPTIONAL { ?item wdt:P57 ?dir. ?dir rdfs:label ?dirLabel. FILTER(LANG(?dirLabel) = \"en\" || LANG(?dirLabel) = \"tr\") }",
    "  OPTIONAL { ?item wdt:P170 ?cr. ?cr rdfs:label ?creatorLabel. FILTER(LANG(?creatorLabel) = \"en\" || LANG(?creatorLabel) = \"tr\") }",
    "  OPTIONAL { ?item wdt:P2047 ?duration. }",
    "}",
  ].join(" ");

  const fetchWd = async (): Promise<WikidataMediaExtras> => {
    try {
      const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
      const res = await fetcher(url, {
        signal: AbortSignal.timeout(6000),
        headers: {
          Accept: "application/sparql-results+json",
          "User-Agent": "ACKDeck/2.8 (personal media tracker)",
        },
      });
      if (!res.ok) return {};
      const data = (await res.json()) as {
        results?: { bindings?: Array<Record<string, { value?: string }>> };
      };
      const row = data?.results?.bindings?.[0];
      if (!row) return {};

      const cleanNames = (raw?: string): string | undefined => {
        if (!raw) return undefined;
        const unique = Array.from(
          new Set(
            raw
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s.length > 0 && !/^Q\d+$/.test(s)),
          ),
        );
        if (unique.length === 0) return undefined;
        return unique.slice(0, 2).join(", ").slice(0, 140);
      };

      const rawDir = cleanNames(row.directors?.value);
      const rawCreator = cleanNames(row.creators?.value);
      const director = isSeries ? (rawDir || rawCreator) : rawDir;

      let runtimeMinutes: number | undefined;
      if (!isSeries && row.dur?.value) {
        const parsed = Math.round(Number(row.dur.value));
        if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 1440) {
          runtimeMinutes = parsed;
        }
      }

      return {
        ...(director ? { director } : {}),
        ...(runtimeMinutes !== undefined ? { runtimeMinutes } : {}),
      };
    } catch {
      return {};
    }
  };

  if (!isSeries) {
    return fetchWd();
  }

  const [wd, tvMazeCreator] = await Promise.all([
    fetchWd(),
    fetchTvMazeSeriesCreator(cleanId, fetcher),
  ]);
  const director = wd.director || tvMazeCreator;
  return {
    ...(director ? { director } : {}),
  };
}

export async function fetchSeriesSeasonCount(
  imdbId: string,
  fetcher: typeof fetch = fetch,
): Promise<number | undefined> {
  const cleanId = (imdbId || "").trim();
  if (!/^tt\d{5,12}$/.test(cleanId)) return undefined;
  try {
    const showRes = await fetcher(`https://api.tvmaze.com/lookup/shows?imdb=${cleanId}`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    });
    if (!showRes.ok) return undefined;
    const show = (await showRes.json()) as { id?: number };
    if (typeof show?.id !== "number" || !Number.isInteger(show.id) || show.id <= 0) return undefined;

    const seasonsRes = await fetcher(`https://api.tvmaze.com/shows/${show.id}/seasons`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: "application/json" },
    });
    if (!seasonsRes.ok) return undefined;
    const seasons = (await seasonsRes.json()) as Array<{ number?: number; episodeOrder?: number | null; premiereDate?: string | null }>;
    if (!Array.isArray(seasons) || seasons.length === 0) return undefined;

    const validNums = seasons
      .map((s) => s.number)
      .filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 100);
    const count = validNums.length > 0 ? Math.max(...validNums) : seasons.length;
    return count >= 1 && count <= 100 ? count : undefined;
  } catch {
    return undefined;
  }
}
