import { neon } from "@neondatabase/serverless";
import { createHash } from "node:crypto";

// Own usage counter (Vercel's custom events need a paid plan).
// One table, created on first use:
//   events(id bigserial, created_at timestamptz, event text, page text, city text, seller text, show text, day_hash text,
//          country text, ref text)
// country = two-letter code from Vercel's x-vercel-ip-country header (the IP itself is never stored);
// ref = the referring website's host name, or the utm_source of one of our own links (see utmRef), page views only.
// Nothing personal is stored: no IP, no user agent, no cookie. day_hash is a salted hash of
// (IP, UTC day) used only to count distinct visitors per day and to rate-limit; it cannot be
// reversed and changes every day. So it can't show who comes back; return_visit does (static/events.js).

export const EVENTS = new Set([
  "pageview",       // a page was opened (sent once per page load by static/events.js)
  "dates_chosen",   // Plan (opening screen) or Continue (dates window) pressed with dates chosen
  "finished",       // "Yes, I'm finished" confirmed
  "export_excel",
  "export_pdf",
  "export_ics",       // Add to calendar (.ics) downloaded
  "share_open",     // Share plan dialog opened
  "share_created",  // share link created
  "ticket_click",   // affiliate link clicked (seller = seatplan | ticketmaster)
  "booked_marked",  // "Mark as booked" in the Book your tickets checklist / welcome-back toast
  "planner_fab",    // floating "Go to planner" button on the show / guide pages
  "pin_save",       // "Save to Pinterest" pressed on a show page or guide (21 Dec 2026)
  "plan_emailed",   // "Email me my plan" sent (show = what was ticked, see PLAN_EMAILED; never the address)
  "return_visit",   // the first page of the day in a browser that was here on an earlier day (show = how long ago)
  "plan_opened",    // a shared plan imported with ?plan=
  "show_search",      // "Find a show by name": a result was opened (show = its title)
  "show_search_none", // "Find a show by name": nothing found (show = the text typed, letters and digits only)
  // "Help me choose" (show-helper.js), one per step, so the daily email shows where people leave it:
  "helper_start",   // the first question was opened
  "helper_q2", "helper_q3", "helper_q4", "helper_q5", "helper_q6", // that question was reached (six since January 2027, "This or that"; three from 14 Dec 2026)
  "helper_results", // the last question was answered: the best match is shown
  "helper_swap",    // "Another one": a suggested show was turned down (show = its title)
  "helper_plan",    // went on from the shortlist to the dates / the planner
  "helper_tickets", // "Times & tickets" on a suggested show: its own page was opened (show = its title)
  "home_today",     // "On today" on the opening screen: a show's own page was opened (show = its title)
  "home_today_more", // "On today": the button that opens the rest of today's shows was pressed
  // The opening screen's two ways in (15 Dec 2026, start screen "D"): which one people use.
  "home_dates",     // "By my dates": the Plan button was pressed with dates chosen on the opening screen
  "home_tab_show",  // "By show": the tab was opened
  "home_byshow",    // "By show": a show was picked and its performances shown (show = its title)
  "go_click",       // /go affiliate redirect, browser (stored by lib/go.js, not accepted from beacons)
  "go_bot",         // /go affiliate redirect, automated user agent
  "hotel_click"     // a person opened "Hotels near this theatre" through /go (show = hotelshow-<show> or hotelplan-<theatre>)
]);
// The only values these two events may carry.
const FIXED = { plan_emailed: ["plan only", "reminder", "updates", "reminder and updates"], return_visit: ["1-7 days", "8-30 days", "over 30 days"] };
const SERVER_ONLY = new Set(["go_click", "go_bot", "hotel_click"]);
const CITIES = new Set(["london", "broadway", ""]);
const MAX_PER_DAY = 300; // per day_hash: a real visitor produces a few dozen at most

let sqlClient;
export function sql() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!sqlClient) sqlClient = neon(process.env.DATABASE_URL);
  return sqlClient;
}
let tableReady;
export function ensureTable() {
  if (!tableReady) {
    tableReady = sql()`CREATE TABLE IF NOT EXISTS events (
      id bigserial PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      event text NOT NULL,
      page text NOT NULL DEFAULT '',
      city text NOT NULL DEFAULT '',
      seller text NOT NULL DEFAULT '',
      show text NOT NULL DEFAULT '',
      day_hash text NOT NULL DEFAULT ''
    )`.then(() => sql()`CREATE INDEX IF NOT EXISTS events_created_at ON events (created_at)`)
      .then(() => sql()`ALTER TABLE events ADD COLUMN IF NOT EXISTS country text NOT NULL DEFAULT ''`)
      .then(() => sql()`ALTER TABLE events ADD COLUMN IF NOT EXISTS ref text NOT NULL DEFAULT ''`)
      .catch(err => { tableReady = undefined; throw err; });
  }
  return tableReady;
}

export function dayHash(ip) {
  const salt = process.env.FEEDBACK_SALT || "musical-trip-planner-events";
  const day = new Date().toISOString().slice(0, 10);
  return createHash("sha256").update(salt + "|" + day + "|" + String(ip || "")).digest("hex").slice(0, 24);
}

// Two-letter country code from Vercel's geolocation header ("" when absent or not a plain code).
export function countryOf(headers) {
  const c = String((headers && headers["x-vercel-ip-country"]) || "").toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : "";
}
// Referring host name only (no path or query), lower case, without "www."; "" for our own site.
export function refHost(v) {
  const h = String(v || "").toLowerCase().trim().replace(/^www\./, "");
  if (!/^[a-z0-9.-]{1,80}$/.test(h) || !h.includes(".")) return "";
  if (h === "musicaltripplanner.com" || h.endsWith(".vercel.app")) return "";
  return h;
}

// utm_source of a link we posted ourselves -> what is stored in `ref`. Well-known names become that
// site's host, so they count together with visits that did carry a referrer; any other name is kept
// as "utm-<name>". "" when absent or not a plain name.
const UTM_HOSTS = { instagram: "instagram.com", ig: "instagram.com", facebook: "facebook.com", fb: "facebook.com", reddit: "reddit.com", whatsapp: "whatsapp.com", twitter: "x.com", x: "x.com", linkedin: "linkedin.com" };
export function utmRef(v) {
  const u = String(v || "").toLowerCase().trim();
  if (!/^[a-z0-9_-]{1,30}$/.test(u)) return "";
  return UTM_HOSTS[u] || `utm-${u}`;
}

const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
// Validates a beacon from the browser. Returns null when it should be ignored.
export function normalizeEvent(input) {
  if (!input || typeof input !== "object") return null;
  if (!EVENTS.has(input.event) || SERVER_ONLY.has(input.event)) return null;
  if (Object.hasOwn(FIXED, input.event) && !FIXED[input.event].includes(input.show)) return null;
  const page = str(input.page, 120).replace(/[?#].*$/, "");
  if (page && !page.startsWith("/")) return null;
  const city = str(input.city, 10).toLowerCase();
  return {
    event: input.event,
    page,
    city: CITIES.has(city) ? city : "",
    seller: str(input.seller, 20).toLowerCase().replace(/[^a-z]/g, ""),
    // For a search that found nothing, `show` is what the visitor typed: keep plain words only.
    show: input.event === "show_search_none" ? str(input.show, 40).toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim() : str(input.show, 80),
    // A utm_source on the link wins over the referrer: it is what we chose to call the source.
    ref: input.event === "pageview" ? (utmRef(input.utm) || refHost(input.ref)) : ""
  };
}

export async function storeEvent(ev, ip = "", country = "") {
  // Two cold functions can race on CREATE TABLE IF NOT EXISTS (Postgres then reports a duplicate
  // pg_type/pg_class key for the loser); the table exists after that, so one retry is enough.
  try { await ensureTable(); } catch { await ensureTable(); }
  const h = dayHash(ip);
  const n = await sql()`SELECT count(*)::int AS n FROM events WHERE day_hash = ${h} AND created_at > now() - interval '1 day'`;
  if ((n[0]?.n || 0) >= MAX_PER_DAY) return false;
  const cc = /^[A-Z]{2}$/.test(country) ? country : "";
  await sql()`INSERT INTO events (event, page, city, seller, show, day_hash, country, ref)
    VALUES (${ev.event}, ${ev.page}, ${ev.city}, ${ev.seller}, ${ev.show}, ${h}, ${cc}, ${ev.ref || ""})`;
  return true;
}

// People's ticket clicks through /go per show tag, last 30 days: [{ city, show, n }]. Used to order
// "On today" on the opening screen (most clicked first). Kept for an hour, so the screen's request
// costs one query an hour at most; a failed read is retried on the next request.
// A /go click counts as a person's only if the same visitor (same day_hash: same address, same UTC day)
// also opened one of our pages that day (14 Dec 2026). The daily email's 30-day line said 8,652 ticket
// clicks by people and 17,378 by bots, with 8,238 of the "people" having no source at all, against
// about 200 real clicks in the last 7 days: programs that hit /go without ever loading a page. Before
// 4 Dec they were stored as people's clicks (lib/go.js), and they still sat in the 30-day totals. A
// real visitor's page view is counted by static/events.js before any ticket link can be tapped, so this
// rule needs nothing new stored and applies to the clicks already in the table. Clicks that fail it are
// counted with the bots. Every query below that counts people's /go clicks uses it.
let goShowClicks = { at: 0, rows: [] };
export async function goClicksByShow(now = Date.now()) {
  if (now - goShowClicks.at < 3600000) return goShowClicks.rows;
  await ensureTable();
  const since = new Date(now - 30 * 86400000).toISOString();
  const rows = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT city, show, count(*)::int AS n FROM events
    WHERE event = 'go_click' AND show <> '' AND created_at > ${since} AND day_hash IN (SELECT day_hash FROM seen) GROUP BY city, show`;
  goShowClicks = { at: now, rows };
  return rows;
}

// People's ticket clicks through /go by where the visitor came from (Yuval, 6 Dec 2026: judge each post,
// pin and group by the ticket clicks it brought, not only by its visitors). A click and the visitor's page
// views carry the same day_hash (same visitor, same UTC day), so each click is credited to the first
// source (a referring site or one of our utm_source names) that visitor's page views carried that day;
// a visitor with none is "direct". Nothing new is stored. `q` is the sql tag, so a test can run it too.
// Only clicks by a visitor who opened a page that day are counted (see goShowClicks above).
// Rows: { day, ref, n (clicks), visitors (distinct people who clicked) }, ref "" = direct / app.
export function goClicksBySourceSql(q, since) {
  return q`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since}),
    src AS (
      SELECT DISTINCT ON (day_hash) day_hash, ref FROM events
      WHERE event = 'pageview' AND ref <> '' AND created_at > ${since}
      ORDER BY day_hash, created_at)
    SELECT to_char(g.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, coalesce(s.ref, '') AS ref,
      count(*)::int AS n, count(DISTINCT g.day_hash)::int AS visitors
    FROM events g LEFT JOIN src s ON s.day_hash = g.day_hash
    WHERE g.event = 'go_click' AND g.created_at > ${since} AND g.day_hash IN (SELECT day_hash FROM seen)
    GROUP BY 1, 2 ORDER BY 1, 3 DESC, 2`;
}

// Hotel clicks (Booking.com through /go) by day, city and where they were made, for the dashboard's hotels box
// (Yuval, 1 Jan 2027). `show` is "hotelshow-<show id>" or "hotelplan-<theatre>" (lib/go.js). Programs are never
// stored as hotel_click. Rows: { day, city, show, n (clicks), visitors (distinct people that day) }.
export function hotelClicksSql(q, since) {
  return q`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, city, show,
      count(*)::int AS n, count(DISTINCT day_hash)::int AS visitors
    FROM events WHERE event = 'hotel_click' AND created_at > ${since} GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC, 3`;
}

// Totals for the last `days` days: by event, by day, ticket clicks by seller and by show.
export async function stats(days = 30) {
  await ensureTable();
  const d = Math.min(Math.max(Number(days) || 30, 1), 365);
  const since = new Date(Date.now() - d * 86400000).toISOString();
  // "event" in these counts: a go_click by a visitor with no page view that day is counted as go_bot.
  const byEvent = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT CASE WHEN event = 'go_click' AND day_hash NOT IN (SELECT day_hash FROM seen) THEN 'go_bot' ELSE event END AS event,
    count(*)::int AS n, count(DISTINCT day_hash)::int AS visitors
    FROM events WHERE created_at > ${since} GROUP BY 1 ORDER BY n DESC`;
  const byDay = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
    CASE WHEN event = 'go_click' AND day_hash NOT IN (SELECT day_hash FROM seen) THEN 'go_bot' ELSE event END AS event, count(*)::int AS n
    FROM events WHERE created_at > ${since} GROUP BY 1, 2 ORDER BY 1, 2`;
  const bySeller = await sql()`SELECT seller, city, count(*)::int AS n FROM events
    WHERE event = 'ticket_click' AND created_at > ${since} GROUP BY seller, city ORDER BY n DESC`;
  const byShow = await sql()`SELECT show, city, count(*)::int AS n FROM events
    WHERE event = 'ticket_click' AND show <> '' AND created_at > ${since} GROUP BY show, city ORDER BY n DESC LIMIT 30`;
  const byPage = await sql()`SELECT page, count(*)::int AS n FROM events
    WHERE event = 'ticket_click' AND created_at > ${since} GROUP BY page ORDER BY n DESC LIMIT 30`;
  const goClicks = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT CASE WHEN event = 'go_click' AND day_hash NOT IN (SELECT day_hash FROM seen) THEN 'go_bot' ELSE event END AS event,
    seller, city, split_part(show, '-', 1) AS source, count(*)::int AS n FROM events
    WHERE event IN ('go_click', 'go_bot') AND created_at > ${since} GROUP BY 1, 2, 3, 4 ORDER BY n DESC`;
  // Clicks that only failed the page-view rule (stored as go_click), shown apart in the daily email.
  const goNoPage = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT count(*)::int AS n FROM events
    WHERE event = 'go_click' AND created_at > ${since} AND day_hash NOT IN (SELECT day_hash FROM seen)`;
  const goByShow = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${since})
    SELECT show, count(*)::int AS n FROM events
    WHERE event = 'go_click' AND created_at > ${since} AND day_hash IN (SELECT day_hash FROM seen) GROUP BY show ORDER BY n DESC LIMIT 30`;
  const goBySource = await goClicksBySourceSql(sql(), since);
  const hotelClicks = await hotelClicksSql(sql(), since);
  // Page views: per day (views and distinct visitors), visitors by country, top pages and referrers.
  const pvDay = await sql()`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS views,
    count(DISTINCT day_hash)::int AS visitors FROM events WHERE event = 'pageview' AND created_at > ${since} GROUP BY 1 ORDER BY 1`;
  const pvCountry = await sql()`SELECT country, count(DISTINCT day_hash)::int AS visitors, count(*)::int AS views FROM events
    WHERE event = 'pageview' AND created_at > ${since} GROUP BY country ORDER BY visitors DESC, views DESC`;
  const pvPage = await sql()`SELECT page, count(*)::int AS views, count(DISTINCT day_hash)::int AS visitors FROM events
    WHERE event = 'pageview' AND created_at > ${since} GROUP BY page ORDER BY views DESC LIMIT 40`;
  const pvRef = await sql()`SELECT ref, count(*)::int AS views FROM events
    WHERE event = 'pageview' AND ref <> '' AND created_at > ${since} GROUP BY ref ORDER BY views DESC LIMIT 20`;
  const pvTotal = await sql()`SELECT count(*)::int AS views, count(DISTINCT day_hash)::int AS visitor_days FROM events
    WHERE event = 'pageview' AND created_at > ${since}`;
  // The last 3 UTC days in detail, for the daily email's "yesterday" section: every event with distinct
  // visitors, page-view visitors per referring site, and people's /go clicks per show.
  const recentSince = new Date(Date.now() - 3 * 86400000).toISOString();
  const recentEvents = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${recentSince})
    SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
    CASE WHEN event = 'go_click' AND day_hash NOT IN (SELECT day_hash FROM seen) THEN 'go_bot' ELSE event END AS event, count(*)::int AS n,
    count(DISTINCT day_hash)::int AS visitors FROM events WHERE created_at > ${recentSince} GROUP BY 1, 2 ORDER BY 1, 2`;
  const recentRefs = await sql()`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, ref, count(DISTINCT day_hash)::int AS visitors,
    count(*)::int AS views FROM events WHERE event = 'pageview' AND created_at > ${recentSince} GROUP BY 1, 2 ORDER BY 1, visitors DESC`;
  // People who opened the planner's own page ("/"): the daily email measures "chose dates" against them,
  // because most visitors land on a guide or show page and never open the planner (25 Dec 2026).
  const recentPlanner = await sql()`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(DISTINCT day_hash)::int AS visitors
    FROM events WHERE event = 'pageview' AND page = '/' AND created_at > ${recentSince} GROUP BY 1 ORDER BY 1`;
  const recentGoShows = await sql()`WITH seen AS (SELECT DISTINCT day_hash FROM events WHERE event = 'pageview' AND created_at > ${recentSince})
    SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, show, count(*)::int AS n,
    count(DISTINCT day_hash)::int AS visitors FROM events WHERE event = 'go_click' AND created_at > ${recentSince} AND day_hash IN (SELECT day_hash FROM seen) GROUP BY 1, 2 ORDER BY 1, n DESC`;
  // "Find a show by name": what was opened and what found nothing, per day.
  const recentSearches = await sql()`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, event, show, count(*)::int AS n
    FROM events WHERE event IN ('show_search', 'show_search_none', 'helper_tickets', 'helper_swap', 'home_today', 'home_byshow', 'plan_emailed', 'return_visit') AND show <> '' AND created_at > ${recentSince} GROUP BY 1, 2, 3 ORDER BY 1, n DESC`;
  const days_ = {};
  for (const r of byDay) (days_[r.day] ||= {})[r.event] = r.n;
  return { days: d, since, byEvent, byDay: days_, ticketClicks: { bySeller, byShow, byPage }, goClicks: { bySource: goClicks, byShow: goByShow, byVisitorSource: goBySource, noPage: goNoPage[0]?.n || 0 }, hotelClicks,
    pageviews: { total: pvTotal[0] || { views: 0, visitor_days: 0 }, byDay: pvDay, byCountry: pvCountry, byPage: pvPage, byReferrer: pvRef },
    recent: { events: recentEvents, referrers: recentRefs, goShows: recentGoShows, searches: recentSearches, planner: recentPlanner } };
}
