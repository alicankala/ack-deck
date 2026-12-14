import { findMenuForDate, turkeyDateKey, type DormMenuRecord } from "../../../shared/dormMenu";
import { getDormMenuCaloriesWithCache } from "../dormCalories";
import { exact, object, text } from "../../../shared/phone";
import { lookupTurkeyCity } from "../../../shared/prayerTimes";
import { weatherDescription, weatherSymbol } from "../../../shared/weather";
import { handleImageProxy } from "../imageProxy";
import { fetchMovieSeries } from "../movieSeries";
import { clientIpHash, corsReply, rate, type RouteContext } from "../http";
import { getMatchesWithCache } from "../matches";
import { getRatesWithCache } from "../rates";
import { getMatchLineupWithCache, getStandingsWithCache } from "../matchDetails";
import { fetchImdbRating, fetchSeriesSeasonCount, fetchWikidataMediaExtras, searchPublicMedia } from "../mediaSearch";
import { ApiError, hash, jsonBody, normalizePairingCode, randomToken, reply } from "../security";

async function handleMatches(ctx: RouteContext): Promise<Response> {
  const { request, url, now, env } = ctx;
  const force = url.searchParams.get("force") === "1";
  try {
    const ipHash = await clientIpHash(request, env);
    await rate(env, `matches:${ipHash}`, 30, 60);
    if (force) await rate(env, `matches-force:${ipHash}`, 4, 300);
  } catch (err) {
    if (err instanceof ApiError) return corsReply({ ok: false, error: err.message }, err.status);
    throw err;
  }
  const payload = await getMatchesWithCache(env.ATTACHMENTS, force, now);
  return corsReply({ ok: true, ...payload });
}

async function handleDormMenu(ctx: RouteContext): Promise<Response> {
  const { request, url, now, env } = ctx;
  const force = url.searchParams.get("force") === "1";
  try {
    const ipHash = await clientIpHash(request, env);
    await rate(env, `dorm-menu:${ipHash}`, 30, 60);
    if (force) await rate(env, `dorm-menu-force:${ipHash}`, 4, 300);
  } catch (err) {
    if (err instanceof ApiError) return corsReply({ ok: false, error: err.message }, err.status);
    throw err;
  }
  try {
    const cached = (await env.ATTACHMENTS.get("dorm-menu:cache", "json")) as {
      fetchedAt: number;
      records: any[];
    } | null;

    // 3-hour cache TTL when today's menu is present; shorter cooldown after 12:30 when missing
    const todayKey = turkeyDateKey(new Date(now));
    const todayPublishMs = Date.parse(`${todayKey}T12:30:00+03:00`);
    const cachedMenu =
      cached && Array.isArray(cached.records)
        ? findMenuForDate(cached.records as DormMenuRecord[], todayKey)
        : null;
    const hasTodayMenu = Boolean(
      cachedMenu &&
        !cachedMenu.isFallback &&
        cachedMenu.date?.trim().startsWith(todayKey) &&
        cachedMenu.dinnerDishes.length > 0,
    );
    const cacheTtlMs = hasTodayMenu
      ? 3 * 3600 * 1000
      : !Number.isNaN(todayPublishMs) && now >= todayPublishMs && (cached?.fetchedAt ?? 0) < todayPublishMs
        ? 0
        : 15 * 60 * 1000;

    if (
      !force &&
      cached &&
      Array.isArray(cached.records) &&
      cached.records.length > 0 &&
      now - cached.fetchedAt < cacheTtlMs
    ) {
      const calories = await getDormMenuCaloriesWithCache(env, cached.records as DormMenuRecord[], now);
      return corsReply({ ok: true, records: cached.records, cached: true, ...(calories ? { calories } : {}) });
    }

    const res = await fetch("https://altinkalemkarabuk.com/icerik/icerik.json", {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    });
    if (res.ok) {
      const json = (await res.json()) as any;
      const records = json?.records ?? json?.menu?.kayitlar ?? [];
      if (records.length > 0) {
        try {
          await env.ATTACHMENTS.put(
            "dorm-menu:cache",
            JSON.stringify({ fetchedAt: now, records }),
            { expirationTtl: 86400 },
          );
        } catch {}
      }
      const calories = await getDormMenuCaloriesWithCache(env, records as DormMenuRecord[], now);
      return corsReply({ ok: true, records, ...(calories ? { calories } : {}) });
    } else if (cached && Array.isArray(cached.records) && cached.records.length > 0) {
      const calories = await getDormMenuCaloriesWithCache(env, cached.records as DormMenuRecord[], now);
      return corsReply({ ok: true, records: cached.records, cached: true, ...(calories ? { calories } : {}) });
    }
  } catch {
    try {
      const cached = (await env.ATTACHMENTS.get("dorm-menu:cache", "json")) as {
        fetchedAt: number;
        records: any[];
      } | null;
      if (cached && Array.isArray(cached.records) && cached.records.length > 0) {
        const calories = await getDormMenuCaloriesWithCache(env, cached.records as DormMenuRecord[], now);
        return corsReply({ ok: true, records: cached.records, cached: true, ...(calories ? { calories } : {}) });
      }
    } catch {}
  }
  return corsReply({ ok: false, records: [] });
}

async function handleMovieSeries({ request, url, env }: RouteContext): Promise<Response> {
  const id = url.searchParams.get("imdbId") ?? "";
  if (!/^tt\d{5,12}$/.test(id)) return corsReply({ ok: false }, 400);
  try {
    await rate(env, `movie-series:${await clientIpHash(request, env)}`, 15, 60);
    const key = "movie-series:v1:" + id;
    const cached = await env.ATTACHMENTS.get(key, "json").catch(() => null);
    if (Array.isArray(cached)) return corsReply({ ok: true, movies: cached });
    const movies = await fetchMovieSeries(id);
    await env.ATTACHMENTS.put(key, JSON.stringify(movies), { expirationTtl: movies.length ? 86400 : 1800 }).catch(() => {});
    return corsReply({ ok: true, movies });
  } catch (error) {
    return corsReply({ ok: false }, error instanceof ApiError ? error.status : 503);
  }
}

async function handleMediaSearch({ request, url, env }: RouteContext): Promise<Response> {
  const type = url.searchParams.get("type") || "movie";
  const q = url.searchParams.get("q") || "";
  if (!["movie", "series", "book", "game"].includes(type) || q.trim().length < 2) {
    return corsReply({ ok: true, results: [] });
  }
  try {
    await rate(env, `media-search:${await clientIpHash(request, env)}`, 40, 60);
    const results = await searchPublicMedia(type, q);
    return corsReply({ ok: true, results });
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) return corsReply({ ok: false, error: err.message }, 429);
    return corsReply({ ok: false, results: [] });
  }
}

async function handleMediaRating({ request, url, env }: RouteContext): Promise<Response> {
  const imdbId = (url.searchParams.get("imdbId") || "").trim();
  const typeParam = (url.searchParams.get("type") || "").trim();
  const force = url.searchParams.get("force") === "1";
  const includeSeasons = typeParam === "series" || url.searchParams.get("seasons") === "1";
  const includeDetails = typeParam === "movie" || typeParam === "series" || url.searchParams.get("details") === "1";
  if (!/^tt\d{5,12}$/.test(imdbId)) {
    return corsReply({ ok: false, error: "Geçersiz IMDb ID" }, 400);
  }
  try {
    const ratingIpHash = await clientIpHash(request, env);
    await rate(env, `media-rating:${ratingIpHash}`, 60, 60);
    // force=1 bypasses KV cache and hits upstream APIs; manual refresh only.
    if (force) await rate(env, `media-rating-force:${ratingIpHash}`, 10, 300);

    const ratingCacheKey = `imdb-rating:${imdbId}`;
    const seasonsCacheKey = `imdb-seasons:${imdbId}`;
    const extrasCacheKey = `imdb-extras-v2:${imdbId}`;

    const [cachedRatingRaw, cachedSeasonsRaw, cachedExtrasRaw] = force
      ? [null, null, null]
      : await Promise.all([
          env.ATTACHMENTS.get(ratingCacheKey),
          includeSeasons ? env.ATTACHMENTS.get(seasonsCacheKey) : Promise.resolve(null),
          includeDetails ? env.ATTACHMENTS.get(extrasCacheKey) : Promise.resolve(null),
        ]);

    let rating: number | null = null;
    let ratingCached = false;
    if (cachedRatingRaw) {
      const ratingNum = parseFloat(cachedRatingRaw);
      if (!isNaN(ratingNum) && ratingNum > 0) {
        rating = ratingNum;
        ratingCached = true;
      }
    }

    let totalSeasons: number | undefined;
    if (includeSeasons && cachedSeasonsRaw) {
      const parsed = Number.parseInt(cachedSeasonsRaw, 10);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 100) {
        totalSeasons = parsed;
      }
    }

    let director: string | undefined;
    let runtimeMinutes: number | undefined;
    let extrasCached = false;
    if (includeDetails && cachedExtrasRaw) {
      try {
        const parsed = JSON.parse(cachedExtrasRaw) as { director?: string; runtimeMinutes?: number };
        if (typeof parsed.director === "string" && parsed.director.trim()) director = parsed.director.trim();
        if (typeof parsed.runtimeMinutes === "number" && parsed.runtimeMinutes >= 1) runtimeMinutes = parsed.runtimeMinutes;
        extrasCached = true;
      } catch {}
    }

    const needRating = rating === null;
    const needSeasons = includeSeasons && totalSeasons === undefined;
    const needExtras = includeDetails && !extrasCached;

    if (needRating || needSeasons || needExtras) {
      const [fetchedRating, fetchedSeasons, fetchedExtras] = await Promise.all([
        needRating ? fetchImdbRating(imdbId) : Promise.resolve(undefined),
        needSeasons ? fetchSeriesSeasonCount(imdbId) : Promise.resolve(undefined),
        needExtras ? fetchWikidataMediaExtras(imdbId, typeParam || "movie") : Promise.resolve(undefined),
      ]);
      if (typeof fetchedRating === "number" && fetchedRating > 0) {
        rating = fetchedRating;
        await env.ATTACHMENTS.put(ratingCacheKey, String(fetchedRating), { expirationTtl: 14 * 86400 });
      }
      if (typeof fetchedSeasons === "number" && fetchedSeasons >= 1 && fetchedSeasons <= 100) {
        totalSeasons = fetchedSeasons;
        await env.ATTACHMENTS.put(seasonsCacheKey, String(fetchedSeasons), { expirationTtl: 7 * 86400 });
      }
      if (fetchedExtras) {
        if (fetchedExtras.director) director = fetchedExtras.director;
        if (fetchedExtras.runtimeMinutes !== undefined) runtimeMinutes = fetchedExtras.runtimeMinutes;
        // Cache found result for 14 days, empty result briefly (6 hours) to avoid hiding newly added metadata
        const hasAny = Boolean(fetchedExtras.director || fetchedExtras.runtimeMinutes !== undefined);
        await env.ATTACHMENTS.put(extrasCacheKey, JSON.stringify(fetchedExtras), {
          expirationTtl: hasAny ? 14 * 86400 : 6 * 3600,
        });
      }
    }

    if (rating !== null || totalSeasons !== undefined || director !== undefined || runtimeMinutes !== undefined) {
      return corsReply({
        ok: true,
        imdbId,
        rating,
        ...(totalSeasons !== undefined ? { totalSeasons } : {}),
        ...(director !== undefined ? { director } : {}),
        ...(runtimeMinutes !== undefined ? { runtimeMinutes } : {}),
        cached: ratingCached,
      });
    }

    return corsReply({ ok: false, imdbId, rating: null });
  } catch (err) {
    if (err instanceof ApiError && err.status === 429) return corsReply({ ok: false, error: err.message }, 429);
    return corsReply({ ok: false, imdbId, rating: null });
  }
}

async function handleStandings(ctx: RouteContext): Promise<Response> {
  const { request, url, now, env } = ctx;
  const force = url.searchParams.get("force") === "1";
  try {
    const ipHash = await clientIpHash(request, env);
    await rate(env, `standings:${ipHash}`, 30, 60);
    if (force) await rate(env, `standings-force:${ipHash}`, 4, 300);
  } catch (err) {
    if (err instanceof ApiError) return corsReply({ ok: false, error: err.message }, err.status);
    throw err;
  }
  const payload = await getStandingsWithCache(env.ATTACHMENTS, force, now);
  return corsReply({ ok: true, ...payload });
}

async function handleRates(ctx: RouteContext): Promise<Response> {
  const { request, url, now, env } = ctx;
  const force = url.searchParams.get("force") === "1";
  try {
    const ipHash = await clientIpHash(request, env);
    await rate(env, `rates:${ipHash}`, 30, 60);
    if (force) await rate(env, `rates-force:${ipHash}`, 4, 300);
  } catch (err) {
    if (err instanceof ApiError) return corsReply({ ok: false, error: err.message }, err.status);
    throw err;
  }
  const payload = await getRatesWithCache(env.ATTACHMENTS, force, now);
  return corsReply({ ok: true, ...payload });
}

async function handleMatchLineup(ctx: RouteContext): Promise<Response> {
  const { request, url, now, env } = ctx;
  const matchId = (url.searchParams.get("matchId") || "").trim();
  const team = url.searchParams.get("team");
  const dateKey = (url.searchParams.get("dateKey") || "").trim();
  const timestampMs = Number(url.searchParams.get("timestampMs") || "0");
  const force = url.searchParams.get("force") === "1";
  if (
    !matchId ||
    matchId.length > 160 ||
    (team !== "galatasaray" && team !== "turkey") ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) ||
    !Number.isFinite(timestampMs)
  ) {
    return corsReply({ ok: false, error: "Geçersiz maç bilgisi." }, 400);
  }
  try {
    const ipHash = await clientIpHash(request, env);
    await rate(env, `match-lineup:${ipHash}`, 40, 60);
    if (force) await rate(env, `match-lineup-force:${ipHash}`, 4, 300);
  } catch (err) {
    if (err instanceof ApiError) return corsReply({ ok: false, error: err.message }, err.status);
    throw err;
  }
  const payload = await getMatchLineupWithCache(env.ATTACHMENTS, { matchId, team, dateKey, timestampMs }, force, now);
  return corsReply({ ok: true, ...payload });
}

export async function handleCorsPublicRoutes(ctx: RouteContext): Promise<Response | null> {
  const { path, request } = ctx;
  if (path === "/api/matches" && request.method === "GET") return handleMatches(ctx);
  if (path === "/api/rates" && request.method === "GET") return handleRates(ctx);
  if (path === "/api/standings" && request.method === "GET") return handleStandings(ctx);
  if (path === "/api/match-lineup" && request.method === "GET") return handleMatchLineup(ctx);
  if (path === "/api/dorm-menu" && request.method === "GET") return handleDormMenu(ctx);
  if (path === "/api/media-search" && request.method === "GET") return handleMediaSearch(ctx);
  if (path === "/api/movie-series" && request.method === "GET") return handleMovieSeries(ctx);
  if (path === "/api/media-rating" && request.method === "GET") return handleMediaRating(ctx);
  if (path === "/api/image-proxy" && (request.method === "GET" || request.method === "HEAD")) {
    return handleImageProxy(ctx);
  }
  return null;
}

export async function handleWeatherRoute({ request, url, env }: RouteContext): Promise<Response | null> {
  if (url.pathname !== "/api/weather" || request.method !== "GET") return null;
  await rate(env, `weather:${await clientIpHash(request, env)}`, 60, 60);
  const query = url.searchParams.get("city") || "Karabük";
  const cityData = lookupTurkeyCity(query) || { city: query, lat: 41.20488, lng: 32.62768 };
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${cityData.lat}&longitude=${cityData.lng}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=24&timezone=auto`,
    );
    if (res.ok) {
      const data = (await res.json()) as any;
      const current = data.current;
      if (current) {
        const temp = Math.round(Number(current.temperature_2m) * 10) / 10;
        const code = Number(current.weather_code);
        const apparentTemperature =
          current.apparent_temperature !== undefined ? Math.round(Number(current.apparent_temperature) * 10) / 10 : temp;
        const humidity = current.relative_humidity_2m !== undefined ? Math.round(Number(current.relative_humidity_2m)) : undefined;
        const windSpeed = current.wind_speed_10m !== undefined ? Math.round(Number(current.wind_speed_10m)) : undefined;
        const tempMax = Array.isArray(data.daily?.temperature_2m_max)
          ? Math.round(Number(data.daily.temperature_2m_max[0]))
          : undefined;
        const tempMin = Array.isArray(data.daily?.temperature_2m_min)
          ? Math.round(Number(data.daily.temperature_2m_min[0]))
          : undefined;
        const precipArr = Array.isArray(data.hourly?.precipitation_probability) ? data.hourly.precipitation_probability : [];
        const hourly = Array.isArray(data.hourly?.time)
          ? data.hourly.time.slice(0, 12).map((t: string, idx: number) => {
              const rawPrecip = precipArr[idx];
              const precipProb =
                rawPrecip !== null && rawPrecip !== undefined && Number.isFinite(Number(rawPrecip))
                  ? Math.max(0, Math.min(100, Math.round(Number(rawPrecip))))
                  : null;
              return {
                time: t.slice(11, 16),
                temperature: Math.round(Number(data.hourly.temperature_2m[idx])),
                code: Number(data.hourly.weather_code[idx]),
                precipProb,
              };
            })
          : [];
        return reply({
          city: cityData.city,
          temperature: temp,
          code,
          desc: weatherDescription(code),
          symbol: weatherSymbol(code),
          apparentTemperature,
          humidity,
          windSpeed,
          tempMax,
          tempMin,
          hourly,
        });
      }
    }
  } catch {}
  return reply({ error: "Hava durumu alınamadı." }, 502);
}

export async function handlePairExchangeRoute({ request, path, now, env }: RouteContext): Promise<Response | null> {
  if (path !== "/api/pair/exchange" || request.method !== "POST") return null;
  await rate(env, `pair:${await hash((request.headers.get("CF-Connecting-IP") ?? "local") + env.OWNER_SECRET)}`, 8);
  const body = await jsonBody(request);
  if (!object(body) || !exact(body, ["code", "name"]) || !text(body.code, 100, true) || !text(body.name, 80, true)) {
    throw new ApiError(400, "Eşleştirme bilgileri geçersiz.");
  }
  const deviceId = crypto.randomUUID();
  const token = randomToken();
  const codeHash = await hash(normalizePairingCode(body.code));
  // Check the device cap in the same serialized D1 batch that consumes the code.
  const result = await env.DB.batch([
    env.DB.prepare("UPDATE pairing_codes SET used_at=? WHERE hash=? AND used_at IS NULL AND expires_at>? AND (SELECT COUNT(*) FROM devices WHERE revoked_at IS NULL) < 5 RETURNING hash").bind(
      now,
      codeHash,
      now,
    ),
    env.DB.prepare("INSERT INTO devices(id,name,token_hash,last_seen,created_at) SELECT ?,?,?,?,? WHERE changes()=1").bind(
      deviceId,
      body.name,
      await hash(token),
      now,
      now,
    ),
  ]);
  if (!result[0].meta.changes) {
    const count = await env.DB.prepare("SELECT COUNT(*) AS count FROM devices WHERE revoked_at IS NULL").first<{ count: number }>();
    if ((count?.count ?? 0) >= 5) {
      throw new ApiError(409, "En fazla 5 cihaz eşleştirilebilir. Önce eski bir cihazın erişimini kaldırın.");
    }
    throw new ApiError(400, "Eşleştirme kodu kullanılmış veya süresi dolmuş.");
  }
  return reply({ token, device: { name: body.name } });
}
