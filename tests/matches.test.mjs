import test from "node:test";
import assert from "node:assert/strict";
import { parseTffAnnouncement, parseTffWeek } from "../cloud/src/tffFixtures.ts";
import { parseMackolikMatches } from "../cloud/src/mackolikFixtures.ts";
import { mergeTffFixtures, mergeMatchSources, parseEspnF1Race, parseSporekraniMatches, parseSporxMatches } from "../cloud/src/matches.ts";
import { parseEspnLineups, parseEspnStandings, parseSporxLineups } from "../cloud/src/matchDetails.ts";
import { groupLineupRows, isLineupWindowOpen } from "../shared/matchDetails.ts";
import {
  buildMatchesAiSummary,
  formatMatchChannels,
  formatMatchWhen,
  nextMatchForTeam,
  selectSummaryMatches,
  upcomingMatches,
  normalizeMatchLeague,
} from "../shared/matches.ts";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  validNotificationPreferences,
} from "../shared/notificationPreferences.ts";

test("Özet iki etkinlikle sınırlı kalır, Süper Kupa sırası gelince özete girer ve tekrarlanmaz", () => {
  const now = Date.parse("2026-12-14T12:00:00+03:00");
  const list = ["2026-12-19", "2026-12-23", "2027-01-15"].map(dateKey => ({
    dateKey, timestampMs: Date.parse(dateKey + "T19:00:00+03:00"),
    team: "galatasaray", home: "Galatasaray", away: "Rakip", league: "Süper Lig",
  }));
  const draw = parseTffAnnouncement(
    "Kura çekimi sonucunda Galatasaray - Tümosan Konyaspor maçı 4 Ocak 2027 Pazartesi günü Yeni Adana Stadyumu'nda, " +
    "Trabzonspor - Fenerbahçe maçı da 5 Ocak 2027 Salı günü oynanacak. Final müsabakası ise 9 Ocak 2027. Kupadaki tüm maçlar saat 20.30'da başlayacak.",
    { ocak: "01" }
  );
  assert.equal(draw.length, 1);
  const matches = mergeTffFixtures(list, [], draw, now);
  const summary = selectSummaryMatches(matches, now);
  assert.deepEqual(summary.map(m => m.dateKey), ["2026-12-19", "2026-12-23"]);
  const cup = upcomingMatches(matches, now, 6)[2];
  assert.deepEqual(selectSummaryMatches(matches, Date.parse("2026-12-20")).map(m => m.dateKey), ["2026-12-23", "2027-01-04"]);
  assert.equal(cup.away, "Tümosan Konyaspor");
  assert.equal(cup.timestampMs, Date.parse("2027-01-04T17:30:00Z"));
  const live = { ...cup, league: "TFF Süper Kupa", channels: ["Kanal"] };
  assert.deepEqual(mergeTffFixtures([live], [], draw, now), [live]);
  assert.equal(normalizeMatchLeague(live.league), "Turkcell Süper Kupa");
  assert.deepEqual(mergeTffFixtures([], [], draw, Date.parse("2027-01-06")), []);
});

test("TFF finalinde sadece Galatasaray katılırsa gösterilir, güncel saat ve yayıncı birleştirilir", () => {
  const week = (id, opponent = "FENERBAHÇE") => parseTffWeek(`
    <span id="x_lblMacOrgAdi"><b>Turkcell Süper Kupa</b></span>
    <div class="row haftaninMaclariMaclar">
      09.01.2027 Cumartesi 20:30
      <a id="x_hypEvSahibi" href="?kulupID=1">${opponent}</a>
      <a id="x_hypMisafir" href="?kulupID=${id}">${id === 3604 ? "GALATASARAY A.Ş." : "KONYASPOR"}</a>
    </div>`);
  assert.deepEqual(week(2), []);
  assert.deepEqual(week(3604, "Yarı final galibi"), []);
  const final = week(3604);
  assert.equal(final.length, 1);
  assert.equal(final[0].away, "Galatasaray");
  const live = { ...final[0], time: "19:00", channels: ["Kanal"], id: "live" };
  assert.deepEqual(mergeTffFixtures([{ ...live, away: "Yarı final galibi" }], [], [], Date.parse("2027-01-06")), []);
  const merged = mergeTffFixtures([live], final, [], Date.parse("2027-01-06"));
  assert.equal(merged.length, 1);
  assert.equal(merged[0].time, "20:30");
  assert.deepEqual(merged[0].channels, ["Kanal"]);
});

test("parseSporekraniMatches extracts senior football matches with channels and excludes U19/women/espor", () => {
  const sampleHtml = `
    <script>
      window.__DATA__ = [
        {"id":494648,"sport_id":1,"league_name":"TFF Elit U19 Ligi","event_type_name":"match","home_id":7801,"home_name":"Galatasaray","away_id":18161,"away_name":"Samsunspor","name":"Galatasaray - Samsunspor","date_time":"2026-11-21 13:00:00","channels":[]},
        {"id":488984,"sport_id":1,"league_name":"Trendyol Süper Lig","event_type_name":"match","home_id":5859,"home_name":"Galatasaray","away_id":6302,"away_name":"Samsunspor","name":"Galatasaray - Samsunspor","date_time":"2026-11-21 16:00:00","channels":[{"name":"Bein Sports 1"}],"stadium":"Rams Park"},
        {"id":497958,"sport_id":1,"league_name":"TEFL Türkiye Espor Futbol Ligi","event_type_name":"match","home_id":999,"home_name":"Sivasspor","away_id":998,"away_name":"Galatasaray","name":"Sivasspor - Galatasaray","date_time":"2026-11-18 22:00:00","channels":[{"name":"Twitch"}]}
      ];
    </script>
  `;
  const gs = parseSporekraniMatches(sampleHtml, "galatasaray");
  assert.equal(gs.length, 1);
  assert.equal(gs[0].home, "Galatasaray");
  assert.equal(gs[0].away, "Samsunspor");
  assert.equal(gs[0].league, "Trendyol Süper Lig");
  assert.equal(gs[0].time, "16:00");
  assert.equal(gs[0].dateKey, "2026-11-21");
  assert.deepEqual(gs[0].channels, ["Bein Sports 1"]);
  assert.equal(gs[0].timestampMs, Date.parse("2026-11-21T16:00:00+03:00"));

  const trHtml = `
    <script>
      window.__DATA__ = [
        {"id":101,"sport_id":1,"league_name":"UEFA Uluslar Ligi","event_type_name":"match","home_id":1,"home_name":"Türkiye","away_id":2,"away_name":"Fransa","name":"Türkiye - Fransa","date_time":"2026-11-25 21:45:00","channels":[{"name":"TRT 1"}]},
        {"id":102,"sport_id":1,"league_name":"UEFA U21 Şampiyonası","event_type_name":"match","home_id":3,"home_name":"Türkiye","away_id":4,"away_name":"İtalya","name":"Türkiye - İtalya","date_time":"2026-11-25 18:00:00","channels":[{"name":"A Spor"}]}
      ];
    </script>
  `;
  const tr = parseSporekraniMatches(trHtml, "turkey");
  assert.equal(tr.length, 1);
  assert.equal(tr[0].home, "Türkiye");
  assert.equal(tr[0].away, "Fransa");
  assert.deepEqual(tr[0].channels, ["TRT 1"]);

  // Normalized channel ID array format ("channels":[352]) + lookup dictionary
  const idBasedHtml = `
    <script>
      window.__NUXT__ = {
        events: [
          {"id":488984,"sport_id":1,"league_name":"Trendyol Süper Lig","event_type_name":"match","home_name":"Galatasaray","away_name":"Samsunspor","name":"Galatasaray - Samsunspor","date_time":"2026-11-21 16:00:00","channels":[352]}
        ],
        channels: {
          "352":{"id":352,"alt":"","icon":"x","link":null,"name":"Bein Sports 1","active":1}
        }
      };
    </script>
  `;
  const gsId = parseSporekraniMatches(idBasedHtml, "galatasaray");
  assert.equal(gsId.length, 1);
  assert.deepEqual(gsId[0].channels, ["Bein Sports 1"]);
});

test("match helpers format dates, channels, upcoming order and AI summary cleanly", () => {
  const now = Date.parse("2026-11-18T15:00:00+03:00");
  const matches = [
    {
      id: "turkey:1",
      team: "turkey",
      home: "Türkiye",
      away: "Galler",
      league: "UEFA Uluslar Ligi",
      dateTime: "2026-11-19 21:45",
      dateKey: "2026-11-19",
      time: "21:45",
      timestampMs: Date.parse("2026-11-19T21:45:00+03:00"),
      channels: ["TV8"],
    },
    {
      id: "galatasaray:1",
      team: "galatasaray",
      home: "Galatasaray",
      away: "Samsunspor",
      league: "Trendyol Süper Lig",
      dateTime: "2026-11-18 20:00",
      dateKey: "2026-11-18",
      time: "20:00",
      timestampMs: Date.parse("2026-11-18T20:00:00+03:00"),
      channels: ["Bein Sports 1"],
    },
  ];

  const gsNext = nextMatchForTeam(matches, "galatasaray", now);
  const trNext = nextMatchForTeam(matches, "turkey", now);
  assert.equal(gsNext?.id, "galatasaray:1");
  assert.equal(trNext?.id, "turkey:1");
  assert.equal(formatMatchWhen(gsNext, now), "Bugün · 20:00");
  assert.equal(formatMatchWhen(trNext, now), "Yarın · 21:45");
  assert.equal(formatMatchChannels(gsNext), "beIN Sports 1");
  assert.equal(upcomingMatches(matches, now, 5).map(m => m.id).join(","), "galatasaray:1,turkey:1");

  const summary = buildMatchesAiSummary(matches, now);
  assert.match(summary, /Galatasaray - Samsunspor/);
  assert.match(summary, /beIN Sports 1/);
  assert.match(summary, /Türkiye - Galler/);

  // Both teams present -> 1 GS + 1 TR
  assert.deepEqual(selectSummaryMatches(matches, now).map(m => m.id), ["galatasaray:1", "turkey:1"]);
  // Only GS present -> top 2 GS
  const gsOnly = [
    matches[1],
    { ...matches[1], id: "galatasaray:2", dateKey: "2026-11-24", timestampMs: Date.parse("2026-11-24T20:45:00+03:00") },
  ];
  assert.deepEqual(selectSummaryMatches(gsOnly, now).map(m => m.id), ["galatasaray:1", "galatasaray:2"]);
  // Only TR present -> top 2 TR
  const trOnly = [
    matches[0],
    { ...matches[0], id: "turkey:2", dateKey: "2026-11-23", timestampMs: Date.parse("2026-11-23T21:45:00+03:00") },
  ];
  assert.deepEqual(selectSummaryMatches(trOnly, now).map(m => m.id), ["turkey:1", "turkey:2"]);
});

test("notificationPreferences validation preserves backward compatibility and validates match lead minutes", () => {
  assert.equal(validNotificationPreferences(DEFAULT_NOTIFICATION_PREFERENCES), true);
  const legacyPrefs = { ...DEFAULT_NOTIFICATION_PREFERENCES };
  delete legacyPrefs.desktopMatches;
  delete legacyPrefs.mobileMatches;
  delete legacyPrefs.matchTeamGalatasaray;
  delete legacyPrefs.matchTeamTurkey;
  delete legacyPrefs.matchLeadMinutes;
  assert.equal(validNotificationPreferences(legacyPrefs), true);
  assert.equal(validNotificationPreferences({ ...DEFAULT_NOTIFICATION_PREFERENCES, matchLeadMinutes: 99 }), false);
});

test("parseSporxMatches and mergeMatchSources supplement distant fixtures while preserving primary channels", () => {
  const sporxHtml = `
    <table>
      <tr class="fixture-date-row"><td><div class="fixture-date-heading"><strong>21 Kasım 2026</strong></div></td></tr>
      <tr class="fixture-match-row"><td>
        <span class="fixture-match-time">16.00</span>
        <span class="fixture-match-league">Trendyol Süper Lig</span>
        <span class="fixture-team-name">Galatasaray</span>
        <span class="fixture-score">-</span>
        <span class="fixture-team-name">Samsunspor</span>
      </td></tr>
      <tr class="fixture-date-row"><td><div class="fixture-date-heading"><strong>04 Aralık 2026</strong></div></td></tr>
      <tr class="fixture-match-row"><td>
        <span class="fixture-match-time">20.00</span>
        <span class="fixture-match-league">Trendyol Süper Lig</span>
        <span class="fixture-team-name">Galatasaray</span>
        <span class="fixture-score">-</span>
        <span class="fixture-team-name">Rizespor</span>
      </td></tr>
    </table>
  `;
  const sporx = parseSporxMatches(sporxHtml, "galatasaray");
  assert.equal(sporx.length, 2);
  assert.equal(sporx[1].dateKey, "2026-12-04");

  const primary = [
    {
      id: "galatasaray:488984",
      team: "galatasaray",
      home: "Galatasaray",
      away: "Samsunspor",
      league: "Trendyol Süper Lig",
      dateTime: "2026-11-21 16:00",
      dateKey: "2026-11-21",
      time: "16:00",
      timestampMs: Date.parse("2026-11-21T16:00:00+03:00"),
      channels: ["Bein Sports 1"],
    },
  ];
  const merged = mergeMatchSources(primary, sporx, Date.parse("2026-11-18T12:00:00+03:00"));
  assert.equal(merged.length, 2);
  assert.deepEqual(merged[0].channels, ["Bein Sports 1"]);
  assert.equal(merged[1].away, "Rizespor");
  assert.deepEqual(merged[1].channels, []);
});

test("mergeMatchSources drops fallback duplicates shifted by a few days or carrying sponsor prefixes", () => {
  const now = Date.parse("2026-12-12T10:00:00+03:00");
  const primary = [
    {
      id: "galatasaray:gaziantep-official",
      team: "galatasaray",
      home: "Gaziantep FK",
      away: "Galatasaray",
      league: "Trendyol Süper Lig",
      dateTime: "2027-01-15 20:00",
      dateKey: "2027-01-15",
      time: "20:00",
      timestampMs: Date.parse("2027-01-15T20:00:00+03:00"),
      channels: ["beIN Sports 1"],
    },
    {
      id: "galatasaray:corum-official",
      team: "galatasaray",
      home: "Çorum FK",
      away: "Galatasaray",
      league: "Trendyol Süper Lig",
      dateTime: "2027-01-23 16:00",
      dateKey: "2027-01-23",
      time: "16:00",
      timestampMs: Date.parse("2027-01-23T16:00:00+03:00"),
      channels: ["beIN Sports 1"],
    },
  ];
  const fallback = [
    {
      id: "galatasaray:sporx:2027-01-17",
      team: "galatasaray",
      home: "Gaziantep FK",
      away: "Galatasaray",
      league: "Trendyol Süper Lig",
      dateTime: "2027-01-17 21:00",
      dateKey: "2027-01-17",
      time: "21:00",
      timestampMs: Date.parse("2027-01-17T21:00:00+03:00"),
      channels: [],
    },
    {
      id: "galatasaray:sporx:2027-01-19",
      team: "galatasaray",
      home: "Galatasaray",
      away: "Feyenoord",
      league: "Şampiyonlar Ligi",
      dateTime: "2027-01-19 20:45",
      dateKey: "2027-01-19",
      time: "20:45",
      timestampMs: Date.parse("2027-01-19T20:45:00+03:00"),
      channels: [],
    },
    {
      id: "galatasaray:sporx:2027-01-24",
      team: "galatasaray",
      home: "Arca Çorum",
      away: "Galatasaray",
      league: "Trendyol Süper Lig",
      dateTime: "2027-01-24 21:00",
      dateKey: "2027-01-24",
      time: "21:00",
      timestampMs: Date.parse("2027-01-24T21:00:00+03:00"),
      channels: [],
    },
  ];
  const merged = mergeMatchSources(primary, fallback, now);
  assert.deepEqual(
    merged.map(m => m.id),
    ["galatasaray:gaziantep-official", "galatasaray:sporx:2027-01-19", "galatasaray:corum-official"],
  );
});

test("parseEspnStandings parses league table and filters national group to Turkey", () => {
  const sample = {
    children: [
      {
        name: "Group A",
        standings: {
          entries: [
            { team: { shortDisplayName: "France" }, stats: [{ name: "rank", value: 1 }, { name: "points", value: 9 }] },
          ],
        },
      },
      {
        name: "Group B",
        standings: {
          entries: [
            {
              team: { shortDisplayName: "Turkey" },
              stats: [
                { name: "rank", value: 1 },
                { name: "gamesPlayed", value: 4 },
                { name: "wins", value: 3 },
                { name: "ties", value: 1 },
                { name: "losses", value: 0 },
                { name: "pointDifferential", value: 5 },
                { name: "points", value: 10 },
              ],
            },
          ],
        },
      },
    ],
  };
  const table = parseEspnStandings(sample, "turkey", "A Milli (Uluslar Ligi)", ["turkey", "türkiye"], true);
  assert.ok(table);
  assert.equal(table.groupName, "Group B");
  assert.equal(table.rows[0].team, "Türkiye");
  assert.equal(table.rows[0].isHighlighted, true);
  assert.equal(table.rows[0].points, 10);
});

test("parseEspnLineups requires 11 confirmed starters per team and groupLineupRows splits formation", () => {
  const makeSide = (name, formation) => ({
    formation,
    team: { shortDisplayName: name },
    roster: Array.from({ length: 11 }, (_, i) => ({
      starter: true,
      jersey: String(i + 1),
      formationPlace: String(i + 1),
      position: { abbreviation: i === 0 ? "G" : "M" },
      athlete: { shortName: `P${i + 1}`, displayName: `Player ${i + 1}` },
    })),
  });
  const parsed = parseEspnLineups({
    rosters: [
      { homeAway: "home", ...makeSide("Galatasaray", "4-2-3-1") },
      { homeAway: "away", ...makeSide("Aston Villa", "4-4-2") },
    ],
  });
  assert.equal(parsed.confirmed, true);
  assert.equal(parsed.home?.players.length, 11);
  assert.equal(parsed.away?.players.length, 11);

  const rows = groupLineupRows(parsed.home);
  assert.deepEqual(rows.map(r => r.length), [1, 4, 2, 3, 1]);

  const kickoff = Date.parse("2026-11-24T20:45:00+03:00");
  assert.equal(isLineupWindowOpen(kickoff, kickoff - 120 * 60_000), false);
  assert.equal(isLineupWindowOpen(kickoff, kickoff - 60 * 60_000), true);
  assert.equal(isLineupWindowOpen(kickoff, kickoff + 30 * 60_000), true);
});

test("groupLineupRows places ESPN shirt-numbered formationPlace players by actual position and left-to-right", () => {
  const rows = groupLineupRows({
    teamName: "Galatasaray",
    formation: "4-2-3-1",
    players: [
      { name: "U. Çakir", jersey: "1", position: "G", formationPlace: 1 },
      { name: "W. Singo", jersey: "90", position: "RB", formationPlace: 2 },
      { name: "I. Jakobs", jersey: "4", position: "LB", formationPlace: 3 },
      { name: "L. Torreira", jersey: "34", position: "LM", formationPlace: 4 },
      { name: "D. Sánchez", jersey: "6", position: "CD-R", formationPlace: 5 },
      { name: "A. Bardakçi", jersey: "42", position: "CD-L", formationPlace: 6 },
      { name: "Y. Akgün", jersey: "11", position: "AM-R", formationPlace: 7 },
      { name: "M. Lemina", jersey: "99", position: "RM", formationPlace: 8 },
      { name: "B. Yilmaz", jersey: "53", position: "F", formationPlace: 9 },
      { name: "A. Batrakov", jersey: "83", position: "AM", formationPlace: 10 },
      { name: "E. Elmali", jersey: "17", position: "AM-L", formationPlace: 11 },
    ],
  });
  assert.deepEqual(
    rows.map((r) => r.map((p) => p.name)),
    [
      ["U. Çakir"],
      ["I. Jakobs", "A. Bardakçi", "D. Sánchez", "W. Singo"],
      ["L. Torreira", "M. Lemina"],
      ["E. Elmali", "A. Batrakov", "Y. Akgün"],
      ["B. Yilmaz"],
    ],
  );
});

test("groupLineupRows places central F ahead of CF-L/CF-R in 3-4-2-1 to match ESPN", () => {
  const rows = groupLineupRows({
    teamName: "Galatasaray",
    formation: "3-4-2-1",
    players: [
      { name: "U. Çakir", jersey: "1", position: "G", formationPlace: 1 },
      { name: "R. Sallai", jersey: "7", position: "RM", formationPlace: 2 },
      { name: "I. Jakobs", jersey: "4", position: "LM", formationPlace: 3 },
      { name: "A. Bardakçi", jersey: "42", position: "CD-L", formationPlace: 4 },
      { name: "D. Sánchez", jersey: "6", position: "CD", formationPlace: 5 },
      { name: "W. Singo", jersey: "90", position: "CD-R", formationPlace: 6 },
      { name: "M. Lemina", jersey: "99", position: "CM-R", formationPlace: 7 },
      { name: "L. Torreira", jersey: "34", position: "CM-L", formationPlace: 8 },
      { name: "A. Batrakov", jersey: "83", position: "F", formationPlace: 9 },
      { name: "Y. Akgün", jersey: "11", position: "CF-R", formationPlace: 10 },
      { name: "B. Yilmaz", jersey: "53", position: "CF-L", formationPlace: 11 },
    ],
  });
  assert.deepEqual(
    rows.map((r) => r.map((p) => p.name)),
    [
      ["U. Çakir"],
      ["A. Bardakçi", "D. Sánchez", "W. Singo"],
      ["I. Jakobs", "L. Torreira", "M. Lemina", "R. Sallai"],
      ["B. Yilmaz", "Y. Akgün"],
      ["A. Batrakov"],
    ],
  );
});

test("F1 ana yarış saati yoksa etkinlik tarihi takvime eklenmez", () => {
  const event = { id: "1", name: "Grand Prix", date: "2026-11-27T13:30Z" };
  assert.equal(parseEspnF1Race(event), null);
  for (const abbreviation of ["FP1", "FP2", "FP3", "Qual", "Qualifying", "Sprint", "Sprint Qualifying"]) {
    const session = { type: { abbreviation }, date: event.date };
    assert.equal(parseEspnF1Race({ ...event, competitions: [session] }), null, abbreviation);
  }
  const race = { type: { abbreviation: "Race" } };
  assert.equal(parseEspnF1Race({ ...event, competitions: [race] }), null);
});

test("parseEspnF1Race extracts only main Race session and selectSummaryMatches picks next 2 chronologically", () => {
  const f1 = parseEspnF1Race({
    id: "600052",
    name: "Qatar Airways Qatar Grand Prix",
    date: "2026-11-27T13:30Z",
    circuit: { fullName: "Losail International Circuit" },
    competitions: [
      { type: { abbreviation: "FP1" }, date: "2026-11-27T13:30Z" },
      { type: { abbreviation: "Qual" }, date: "2026-11-28T17:00Z" },
      { type: { abbreviation: "Race" }, date: "2026-11-29T16:00Z" },
    ],
  });
  assert.ok(f1);
  assert.equal(f1.team, "f1");
  assert.equal(f1.dateKey, "2026-11-29");
  assert.equal(f1.time, "19:00");
  assert.equal(f1.league, "Formula 1");

  const gs = {
    id: "galatasaray:1",
    team: "galatasaray",
    home: "Galatasaray",
    away: "Samsunspor",
    league: "Süper Lig",
    dateTime: "2026-11-28 20:00",
    dateKey: "2026-11-28",
    time: "20:00",
    timestampMs: Date.parse("2026-11-28T20:00:00+03:00"),
    channels: ["Bein Sports 1"],
  };
  const tr = {
    id: "turkey:1",
    team: "turkey",
    home: "Türkiye",
    away: "Galler",
    league: "Uluslar Ligi",
    dateTime: "2026-12-01 21:45",
    dateKey: "2026-12-01",
    time: "21:45",
    timestampMs: Date.parse("2026-12-01T21:45:00+03:00"),
    channels: ["TV8"],
  };

  // Before GS: shows GS + F1
  assert.deepEqual(
    selectSummaryMatches([tr, f1, gs], Date.parse("2026-11-27T12:00:00+03:00")).map(m => m.id),
    ["galatasaray:1", "f1:600052"],
  );
  // After GS (+3h): shows F1 + A Milli
  assert.deepEqual(
    selectSummaryMatches([tr, f1, gs], Date.parse("2026-11-28T23:00:00+03:00")).map(m => m.id),
    ["f1:600052", "turkey:1"],
  );
});

test("non-senior filter blocks Kadınlar/Bayanlar/U21/Altyapı while keeping Gençlerbirliği senior matches", () => {
  const now = Date.parse("2026-12-07T12:00:00+03:00");
  const base = {
    team: "galatasaray",
    dateTime: "2026-12-09 13:00",
    dateKey: "2026-12-09",
    time: "13:00",
    timestampMs: Date.parse("2026-12-09T13:00:00+03:00"),
    channels: [],
  };
  const list = [
    { ...base, id: "women-1", home: "Haymana Spor", away: "Galatasaray", league: "Suwen Kadınlar Futbol Ligi" },
    { ...base, id: "women-2", home: "Galatasaray", away: "Beşiktaş", league: "Turkcell Kadın Futbol Süper Ligi" },
    { ...base, id: "women-3", home: "Galatasaray (K)", away: "Fenerbahçe (K)", league: "Süper Lig" },
    { ...base, id: "u21-1", team: "turkey", home: "Türkiye U21", away: "İtalya U21", league: "UEFA U21" },
    { ...base, id: "senior-gb", home: "Galatasaray", away: "Gençlerbirliği", league: "Trendyol Süper Lig" },
  ];
  assert.deepEqual(upcomingMatches(list, now, 10).map(m => m.id), ["senior-gb"]);
});

test("formatMatchChannels returns Yayıncı bekleniyor when source omits channels instead of guessing", () => {
  const mk = (team, league, dateKey, channels = []) => ({
    id: `${team}:${dateKey}`,
    team,
    home: "Galatasaray",
    away: "Rakip",
    league,
    dateKey,
    time: "20:00",
    dateTime: `${dateKey} 20:00`,
    timestampMs: Date.parse(`${dateKey}T20:00:00+03:00`),
    channels,
  });
  assert.equal(formatMatchChannels(mk("galatasaray", "Trendyol Süper Lig", "2026-12-19", ["Bein Sports 1"])), "beIN Sports 1");
  assert.equal(formatMatchChannels(mk("galatasaray", "Trendyol Süper Lig", "2027-05-16")), "Yayıncı bekleniyor");
  assert.equal(formatMatchChannels(mk("galatasaray", "Turkcell Süper Kupa", "2027-01-04")), "Yayıncı bekleniyor");
  assert.equal(formatMatchChannels(mk("galatasaray", "Şampiyonlar Ligi", "2027-01-19")), "Yayıncı bekleniyor");
  assert.equal(formatMatchChannels(mk("f1", "Formula 1", "2027-03-07", ["beIN Sports / F1 TV"])), "beIN Sports / F1 TV");
});

test("parseSporxMatches parses modern sxfx-m cards and skips completed matches", () => {
  const html = `
    <a class="sxfx-m" href="https://www.sporx.com/gs-mus-maci-canli-1" title="Galatasaray - Muş Spor, 23.12.2026 20:30">
      <span class="sxfx-t"><span>23.12 Çar</span><b>MS</b></span>
      <span class="sxfx-l" title="Ziraat Türkiye Kupası"></span>
      <span class="sxfx-h me"><span>Galatasaray</span></span>
      <span class="sxfx-s"><b>4</b><u>-</u><b>0</b></span>
      <span class="sxfx-a"><span>Muş Spor</span></span>
    </a>
    <a class="sxfx-m" href="https://www.sporx.com/gs-feyenoord-maci-canli-2" title="Galatasaray - Feyenoord, 19.01.2027 20:45">
      <span class="sxfx-t"><span>19.01 Sal</span><b>20:45</b></span>
      <span class="sxfx-l" title="Şampiyonlar Ligi"></span>
      <span class="sxfx-h me"><span>Galatasaray</span></span>
      <span class="sxfx-s no"><b>–</b></span>
      <span class="sxfx-a"><span>Feyenoord</span></span>
    </a>
    <a class="sxfx-m" href="https://www.sporx.com/gaziantep-gs-maci-canli-3" title="Gaziantep FK - Galatasaray, 15.01.2027">
      <span class="sxfx-t"><span>15.01 Cum</span><b>–:–</b></span>
      <span class="sxfx-l" title="Trendyol Süper Lig"></span>
      <span class="sxfx-h"><span>Gaziantep FK</span></span>
      <span class="sxfx-s no"><b>–</b></span>
      <span class="sxfx-a me"><span>Galatasaray</span></span>
    </a>
  `;
  const list = parseSporxMatches(html, "galatasaray");
  assert.equal(list.length, 2);
  assert.equal(list[0].away, "Feyenoord");
  assert.equal(list[0].time, "20:45");
  assert.equal(list[0].league, "Şampiyonlar Ligi");
  assert.deepEqual(list[0].channels, []);
  assert.equal(list[1].home, "Gaziantep FK");
  assert.equal(list[1].time, "");
  assert.equal(formatMatchWhen(list[1], Date.parse("2027-01-10T12:00:00+03:00")), "15 Oca Cum");
});

test("parseSporxLineups extracts 11 starters per team for Turkish cup fallback", () => {
  const mkPlayers = (prefix) =>
    Array.from({ length: 11 }, (_, i) => `
      <div class="lineup-list-player lineup-player-modal-trigger">
        <span class="lineup-list-player-number">${i + 1}</span>
        <div class="lineup-list-player-info"><a class="lineup-list-player-name">${prefix} Oyuncu ${i + 1}</a></div>
      </div>`).join("");
  const html = `
    <span class="lineup-new-formation">4-2-3-1</span>
    <span class="lineup-new-formation">4-4-2</span>
    <div class="lineup-lists">
      <div class="lineup-list-team">
        <span class="lineup-list-team-header-name">Galatasaray</span>
        <div class="lineup-list-section-title">İlk 11</div>
        ${mkPlayers("GS")}
      </div>
      <div class="lineup-list-team">
        <span class="lineup-list-team-header-name">Muş Spor</span>
        <div class="lineup-list-section-title">İlk 11</div>
        ${mkPlayers("MS")}
      </div>
    </div>
  `;
  const parsed = parseSporxLineups(html);
  assert.equal(parsed.confirmed, true);
  assert.equal(parsed.home?.teamName, "Galatasaray");
  assert.equal(parsed.home?.formation, "4-2-3-1");
  assert.equal(parsed.home?.players.length, 11);
  assert.equal(parsed.home?.players[0].position, "G");
  assert.equal(parsed.away?.teamName, "Muş Spor");
  assert.equal(parsed.away?.players.length, 11);

  // Cross-team leak guard: oversized home list containing away players drops leaked names
  const leakedHtml = `
    <div class="lineup-lists">
      <div class="lineup-list-team">
        <span class="lineup-list-team-header-name">Galatasaray</span>
        <div class="lineup-list-section-title">İlk 11</div>
        ${mkPlayers("GS")}
        <div class="lineup-list-player"><span class="lineup-list-player-number">2</span><a class="lineup-list-player-name">MS Oyuncu 1</a></div>
      </div>
      <div class="lineup-list-team">
        <span class="lineup-list-team-header-name">Muş Spor</span>
        <div class="lineup-list-section-title">İlk 11</div>
        ${mkPlayers("MS")}
      </div>
    </div>
  `;
  const cleaned = parseSporxLineups(leakedHtml);
  assert.equal(cleaned.confirmed, true);
  assert.equal(cleaned.home?.players.some((p) => p.name === "MS Oyuncu 1"), false);
  assert.equal(cleaned.home?.players.length, 11);
});

test("parseMackolikMatches extracts upcoming fixtures across all competitions and skips played rows", () => {
  const html = `
    <tr class="p0c-team-matches__row">
      <td class="p0c-team-matches__cell p0c-team-matches__cell--league">
        <a class="p0c-team-matches__league-link">Ziraat Türkiye Kupası</a>
      </td>
    </tr>
    <tr class="p0c-team-matches__row">
      <td>
        <a class="p0c-team-matches__button p0c-team-matches__button--win" data-start-timestamp="1798047000"></a>
        <div class="p0c-team-matches__team p0c-team-matches__team--home">
          <span class="p0c-team-matches__score">7</span>
          <span class="p0c-team-matches__team-full-name">Galatasaray</span>
        </div>
        <div class="p0c-team-matches__team p0c-team-matches__team--away">
          <span class="p0c-team-matches__score">0</span>
          <span class="p0c-team-matches__team-full-name">Muş Spor</span>
        </div>
      </td>
    </tr>
    <tr class="p0c-team-matches__row">
      <td>
        <a class="p0c-team-matches__button p0c-team-matches__button--start-time" href="https://www.mackolik.com/mac/gaziantep-fk-vs-galatasaray/macko17982002310208823624" data-start-timestamp="1799830800"></a>
        <div class="p0c-team-matches__team p0c-team-matches__team--home">
          <span class="p0c-team-matches__team-full-name">Gaziantep FK</span>
        </div>
        <div class="p0c-team-matches__team p0c-team-matches__team--away">
          <span class="p0c-team-matches__team-full-name">Galatasaray</span>
        </div>
      </td>
    </tr>
    <tr class="p0c-team-matches__row">
      <td class="p0c-team-matches__cell p0c-team-matches__cell--league">
        <a class="p0c-team-matches__league-link">Turkcell Süper Kupa</a>
      </td>
    </tr>
    <tr class="p0c-team-matches__row">
      <td>
        <a class="p0c-team-matches__button p0c-team-matches__button--start-time" data-start-timestamp="1799083800"></a>
        <div class="p0c-team-matches__team p0c-team-matches__team--home">
          <span class="p0c-team-matches__team-full-name">Galatasaray</span>
        </div>
        <div class="p0c-team-matches__team p0c-team-matches__team--away">
          <span class="p0c-team-matches__team-full-name">Konyaspor</span>
        </div>
      </td>
    </tr>
  `;
  const list = parseMackolikMatches(html, "galatasaray");
  assert.equal(list.length, 2);
  assert.equal(list[0].league, "Ziraat Türkiye Kupası");
  assert.equal(list[0].home, "Gaziantep FK");
  assert.equal(list[0].dateKey, "2027-01-13");
  assert.equal(list[0].time, "");
  assert.equal(list[1].league, "Turkcell Süper Kupa");
  assert.equal(list[1].away, "Konyaspor");
  assert.equal(list[1].dateKey, "2027-01-04");
  assert.equal(list[1].time, "20:30");
});
