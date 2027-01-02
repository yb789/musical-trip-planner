// Server-rendered, indexable pages: one page per musical, a hub per city and the guide articles.
// Show descriptions come from data/shows-*.json. Performance times come from the licensed
// Ticketmaster Discovery API (env TICKETMASTER_API_KEY); shows Ticketmaster doesn't sell get the
// page without a timetable and a link to live times in the planner.
import { THEATRES_BY_CITY, theatreFor, DIRECTORY } from "./theatre-access.js";
import fs from "node:fs";
import path from "node:path";
import { GUIDES } from "./guides-content.js";
import { hotelPage, readHotelPage, hotelAffiliateUrl, HOTEL_NAME } from "./hotels.js";
import { COMPARE_URL } from "./theatre-week.js";
import { tmStore, TM_KEEP_DAYS } from "./tm-store.js";
import { loadSeatPlanShows, matchSeatPlanShow, seatPlanPerformanceUrl } from "./seatplan.js";

export const SITE = "https://musicaltripplanner.com";

export const CITIES = {
  london: { data: "london", label: "London · West End", short: "London", area: "in the West End", tm: { city: "London", countryCode: "GB" }, hub: "West End musicals" },
  "new-york": { data: "broadway", label: "New York · Broadway", short: "New York", area: "on Broadway", tm: { city: "New York", countryCode: "US" }, hub: "Broadway musicals" }
};
const DATA_TO_SLUG = { london: "london", broadway: "new-york" };

export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- show guide data ----------
const guideCache = {};
export function guide(citySlug) {
  const c = CITIES[citySlug];
  if (!c) return [];
  if (!guideCache[citySlug]) {
    const file = path.join(process.cwd(), "data", `shows-${c.data}.json`);
    const shows = JSON.parse(fs.readFileSync(file, "utf8")).shows || [];
    for (const g of shows) g._keys = [...new Set([g.title, ...(g.match || [])].map(key).filter(Boolean))];
    guideCache[citySlug] = shows;
  }
  return guideCache[citySlug];
}
export function key(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, "and")
    .replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "").replace(/(anewmusical|themusical|musical)$/, "");
}
// Ticketmaster names look like "Hamilton (NY)", "Wicked - New York", "MJ - The Musical", "SIX: The Musical".
function nameKeys(name) {
  const full = key(name);
  const head = key(String(name || "").replace(/\s*[-–|(:].*$/, ""));
  return [...new Set([full, head].filter(Boolean))];
}
export function entryForName(citySlug, name) {
  const ks = nameKeys(name);
  return guide(citySlug).find(g => ks.some(k => g._keys.includes(k))) || null;
}
export const findShow = (citySlug, id) => guide(citySlug).find(g => g.id === id) || null;
// Show kinds: musicals are the default; plays, spectaculars and family shows are opt-in extras.
export const KINDS = {
  musical: { label: "Musical", plural: "Musicals" },
  play: { label: "Play", plural: "Plays" },
  spectacular: { label: "Spectacular", plural: "Spectaculars & concerts" },
  family: { label: "Family show", plural: "Family shows" }
};
export const kindOf = g => (g && KINDS[g.kind] ? g.kind : "musical");
// For the live-schedule scrapers: the guide entry a listing name belongs to, with its kind.
// Listing names are decorated ("Disney's The Lion King", "Hamilton on Broadway"), so both the
// raw and the cleaned name are tried. Returns null for names the guide doesn't know.
export function guideEntryFor(citySlug, name) {
  const g = entryForName(citySlug, name) || entryForName(citySlug, cleanListingName(name));
  return g ? { id: g.id, title: g.title, kind: kindOf(g), offBroadway: !!g.offBroadway, offWestEnd: !!g.offWestEnd, venue: g.venue || "", runtime: g.runtime || "", ...(g.parts === 2 ? { parts: 2, partsNote: g.partsNote || "" } : {}) } : null;
}
// Same rule as the helper (show-helper.js): once the listed booking/closing date has passed the show
// is no longer offered. Its page stays up with a note. The weekly guide check flags these for review.
const todayIso = () => new Date().toISOString().slice(0, 10);
export const isPastBooking = g => !!(g.bookingUntil && g.bookingUntil < todayIso());

// ---------- Ticketmaster ----------
const TM = "https://app.ticketmaster.com/discovery/v2/events.json";
const tmCache = new Map();
// Ticketmaster allows about five lookups a second and answers HTTP 429 ("too many requests") past
// that (live site, 7 Dec 2026: 209 refusals in 12 hours, and visitors with no Ticketmaster button).
// So: lookups from one server are spaced out; a refused lookup is tried again after a short wait;
// callers that ask for the same thing together share one lookup; and when Ticketmaster still
// refuses, an answer from the last days is better than none.
// Since 30 Dec 2026 the answers are also kept in the database (lib/tm-store.js), so all servers share
// them and a new deployment doesn't start from nothing, and an answer is used for three hours, not one.
const TM_FRESH_MS = 3 * 60 * 60 * 1000, TM_STALE_MS = TM_KEEP_DAYS * 24 * 60 * 60 * 1000;
// When the day's allowance is used up, asking again only wastes time: this server stops for a while.
const TM_PAUSE_MS = 5 * 60 * 1000;
let tmPausedUntil = 0;
export const tmPaused = (now = Date.now()) => now < tmPausedUntil;
// Ticketmaster names the reason in the answer's text: "QuotaViolation" = the day's allowance.
async function tmQuotaSpent(r) {
  try { return /QuotaViolation|Quota limit exceeded/i.test(await r.text()); } catch { return false; }
}
const TM_GAP_MS = 220, TM_MAX_QUEUE_MS = 3000, TM_RETRY_WAITS = [400, 1100];
const tmInflight = new Map();
let tmNextAt = 0;
// The wait before the next lookup may go out, or -1 when the queue is already too long to be worth
// waiting in (the caller then answers "try again" at once instead of holding a visitor for seconds).
export function tmWaitMs(now = Date.now()) {
  const at = Math.max(now, tmNextAt);
  if (at - now > TM_MAX_QUEUE_MS) return -1;
  tmNextAt = at + TM_GAP_MS;
  return at - now;
}
// Does this Ticketmaster event belong to the show? Its names are decorated in ways the guide's are not
// (live site, 29 Dec 2026: 39 events called "Disney's THE LION KING" and 7 called "Shakespeare's Globe -
// Pinocchio" were all thrown away, so both pages said nothing was on). "<Theatre> - <Show>" counts only
// when the theatre is the show's own.
export function tmEventIsShow(citySlug, show, name) {
  const g = matchListing(citySlug, name);
  if (g) return g.id === show.id;
  const m = /^(.+?)\s+[-–|]\s+(.+)$/.exec(String(name || ""));
  return !!m && !!key(m[1]) && key(m[1]) === key(show.venue) && matchListing(citySlug, m[2])?.id === show.id;
}
const tmSleep = ms => new Promise(r => setTimeout(r, ms));
function tmKeyword(title) {
  return String(title).replace(/^&\s*/, "").replace(/\s*(:|-)?\s*the musical$/i, "").replace(/\s*\(.*\)\s*$/, "").trim();
}
function tmPriceFrom(e) {
  const p = (e.priceRanges || []).filter(r => Number(r.min) > 0);
  if (!p.length) return "";
  const r = p.reduce((a, b) => (Number(b.min) < Number(a.min) ? b : a));
  const sym = r.currency === "GBP" ? "£" : r.currency === "USD" ? "$" : "";
  const n = Number(r.min);
  return sym ? sym + (Number.isInteger(n) ? String(n) : n.toFixed(2)) : "";
}
// Starting prices from the planner's schedule (shown on a show page only beside that site's own button; api/schedule.js reads London Box Office, api/broadway2.js
// Broadway.com): { "YYYY-MM-DD HH:MM": "£30" } for one show, from a stored week (lib/schedule-cache.js).
export const PRICE_SOURCE = { london: "London Box Office", "new-york": "Broadway.com" };
export function schedulePrices(citySlug, show, data) {
  const out = {};
  for (const [date, list] of Object.entries((data && data.schedule) || {})) {
    for (const e of list || []) {
      const meta = e && e[2];
      if (!meta || !meta.from || meta.soldOut || !/^[£$]\d+(\.\d{1,2})?$/.test(meta.from)) continue;
      if (matchListing(citySlug, e[0])?.id !== show.id) continue;
      out[`${date} ${e[1]}`] = meta.from;
    }
  }
  return out;
}
// Times for a show page when Ticketmaster lists none (29 Dec 2026, Yuval: 12 pages, Paddington and ABBA
// Voyage among them, said nothing was on although the planner had their times): the show's performances
// in the planner's stored schedule, in the same shape as Ticketmaster's, without a Ticketmaster link.
// `weeks`: stored copies (lib/schedule-cache.js), the first that covers a date wins. Performances that
// have started are left out. A listing whose theatre is plainly another one is left out too, so a
// touring or fringe show with the same name never fills the page.
const VENUE_FILLER = new Set(["the", "theatre", "theater", "london", "new", "york", "broadway", "off", "and", "studio"]);
const venueWords = v => String(v || "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(w => w && !VENUE_FILLER.has(w));
export function otherVenue(show, listed) {
  const names = listed.filter(v => v && !GENERIC_VENUE.test(v)), own = venueWords(show.venue);
  return !!names.length && !!own.length && names.every(v => { const w = venueWords(v); return w.length > 0 && !w.some(x => own.includes(x)); });
}
// A city's date and time as an exact moment: ("london", "2026-12-30", "19:30") -> "2026-12-30T19:30:00.000Z".
function cityMoment(citySlug, date, time) {
  const asUtc = Date.parse(`${date}T${time}:00Z`), there = cityClock(citySlug, asUtc);
  return new Date(2 * asUtc - Date.parse(`${there.date}T${there.time}:00Z`)).toISOString();
}
export function schedulePerformances(citySlug, show, weeks, now = Date.now()) {
  const seen = new Set(), out = [];
  for (const data of weeks || []) {
    const mine = [];
    for (const [date, list] of Object.entries((data && data.schedule) || {})) {
      if (seen.has(date) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      seen.add(date);
      for (const e of list || []) {
        if (!e || !/^\d{2}:\d{2}$/.test(String(e[1])) || matchListing(citySlug, e[0])?.id !== show.id) continue;
        if (otherVenue(show, (data.shows || []).filter(s => s && s.name === e[0]).map(s => s.venue))) continue;
        const dateTime = cityMoment(citySlug, date, e[1]);
        if (Date.parse(dateTime) <= now || mine.some(p => p.date === date && p.time === e[1])) continue;
        mine.push({ date, time: e[1], dateTime, status: e[2]?.soldOut ? "soldout" : "", url: "", listingUrl: e[2]?.url || "", from: "", venue: "", address: "" });
      }
    }
    out.push(...mine);
  }
  out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  // Timed entry (Masquerade lets people in every 15 minutes): one line per session, first to last time.
  const sessions = new Map();
  for (const p of out) {
    const k = p.date + (p.time < "17:00" ? "m" : "e");
    sessions.set(k, [...(sessions.get(k) || []), p]);
  }
  return [...sessions.values()].flatMap(ps => ps.length <= 3 ? ps : [{ ...ps[0], until: ps[ps.length - 1].time, times: ps.map(p => p.time), status: ps.every(p => p.status) ? "soldout" : "" }]);
}
// "On today" on the opening screen (4 Dec 2026): half of all page views land on the home page and only
// 13% of visitors go on to choose dates, so the start screen now shows what is still to play today in
// the chosen city, each show linking to its own page (times and ticket buttons). From a stored week of
// the planner's schedule, like the prices above: one row per show (its next start today, by the city's
// own clock), soonest first. Sold-out performances and names the guide doesn't know are left out.
// Shows that start at the same time (most Broadway evenings start together) are ordered by how many
// people clicked their ticket buttons in the last 30 days, most first, then by name (4 Dec 2026:
// by name alone, the same "A" shows filled the list every evening).
const CITY_TZ = { london: "Europe/London", "new-york": "America/New_York" };
export function cityClock(citySlug, now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: CITY_TZ[citySlug] || "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
// Ticket clicks per show of one city, from the /go click rows ({ city, show, n }, show = "<where>-<show>").
// The planner tags a click with the listed name and the pages with the guide's id, so the part after
// the first "-" is matched both ways. Rows of the other city are left out; rows with no city count.
export function clickCounts(citySlug, rows) {
  const cityKey = citySlug === "new-york" ? "broadway" : citySlug;
  const out = {};
  for (const r of rows || []) {
    const sub = String((r && r.show) || ""), n = Number(r && r.n) || 0;
    if (!n || (r.city && r.city !== cityKey)) continue;
    const rest = sub.slice(sub.indexOf("-") + 1);
    if (!rest || sub.indexOf("-") < 0) continue;
    const g = findShow(citySlug, rest) || matchListing(citySlug, rest.replace(/-/g, " ")) || matchListing(citySlug, rest.replace(/-s-/g, "'s ").replace(/-/g, " "));
    if (g) out[g.id] = (out[g.id] || 0) + n;
  }
  return out;
}
export function todayShows(citySlug, data, now = Date.now(), max = 4, clicks = {}) {
  const { date, time } = cityClock(citySlug, now);
  const next = new Map();
  for (const e of ((data && data.schedule) || {})[date] || []) {
    const t = String((e && e[1]) || ""), meta = (e && e[2]) || {};
    if (!/^\d\d:\d\d$/.test(t) || t <= time || meta.soldOut) continue;
    const g = matchListing(citySlug, e[0]);
    if (!g) continue;
    const cur = next.get(g.id);
    if (!cur || t < cur.time) next.set(g.id, { id: g.id, title: g.title, time: t, from: /^[£$]\d+(\.\d{1,2})?$/.test(meta.from || "") ? meta.from : "" });
  }
  const all = [...next.values()].sort((a, b) => a.time.localeCompare(b.time) || (Number(clicks[b.id]) || 0) - (Number(clicks[a.id]) || 0) || a.title.localeCompare(b.title));
  return { date, total: all.length, shows: all.slice(0, max) };
}
// Lowest "from" price over a show's listed performances ("£35"), only when they share one currency.
export function lowestPrice(perfs) {
  const ps = perfs.filter(p => p.from && p.status !== "cancelled" && (p.url || p.bookable)).map(p => ({ sym: p.from[0], n: Number(p.from.slice(1)) })).filter(x => x.n > 0);
  if (!ps.length || new Set(ps.map(x => x.sym)).size > 1) return "";
  const n = Math.min(...ps.map(x => x.n));
  return ps[0].sym + (Number.isInteger(n) ? String(n) : n.toFixed(2));
}
// The next bookable matinee and evening (ticket box at the top of a show page, 27 Nov 2026): the
// first performance of each session that hasn't started yet, has a seller link and isn't cancelled,
// postponed, sold out or off sale. A performance with no exact start time counts from its date on.
export const NOT_BOOKABLE = new Set(["cancelled", "canceled", "postponed", "offsale", "rescheduled", "soldout"]);
export function nextPerformances(perfs, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const open = perfs.filter(p => (p.url || p.bookable) && /^\d{2}:\d{2}$/.test(p.time) && !NOT_BOOKABLE.has(String(p.status).toLowerCase())
    && (p.dateTime ? Date.parse(p.dateTime) > now : p.date >= today))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return { matinee: open.find(p => p.time < "17:00") || null, evening: open.find(p => p.time >= "17:00") || null };
}
function ymd(d) { return d.toISOString().slice(0, 19) + "Z"; }

// Browser code for the Christmas pages: fills in the hidden Ticketmaster buttons from /api/tm-link,
// three lookups at a time (a day page has dozens of performances; asked all at once they ran into
// Ticketmaster's limit), and asks once more, a little later, for a button the server says to retry.
// When the visitor leaves the page the queue is dropped: the browser cancels the lookups that are
// out, and each cancelled one must not start the next (Safari reports a lookup started on a closing
// page as a script error; live tests, 8 Dec 2026). A lookup that fails for another reason lets the
// queue go on after a short pause, not at once.
const tmFillJs = (cityData, src = "holiday") => `function tmFill(l){var q=[].slice.call(l).map(function(a){return[a,0]}),n=0,gone=false;addEventListener('pagehide',function(){gone=true;q.length=0});function next(){while(!gone&&n<3&&q.length)run(q.shift())}function run(x){var a=x[0];n++;fetch('/api/tm-link?city=${cityData}&src=${src}&date='+a.getAttribute('data-date')+'&name='+encodeURIComponent(a.getAttribute('data-tm'))+'&time='+encodeURIComponent(a.getAttribute('data-time'))).then(function(r){return r.ok?r.json():{}}).then(function(j){if(j&&j.url){a.href=j.url;a.hidden=false}else if(j&&j.retry&&x[1]<1)setTimeout(function(){if(!gone){q.push([a,x[1]+1]);next()}},2500)}).then(function(){n--;next()},function(){n--;setTimeout(next,1000)})}next()}`;

// `start` (YYYY-MM-DD, optional) moves the window forward; the planner uses it for a single trip day.
// `sleep` and `maxAge` are for the tests (no real waiting; an answer that counts as too old).
export async function showPerformances(citySlug, show, opts = {}) {
  const { days = 35, start = "", check = false, maxAge = TM_FRESH_MS } = opts;
  // Tests with a made-up Ticketmaster never touch the database unless they bring their own `store`.
  const store = opts.store || (opts.fetchImpl ? null : tmStore);
  if (!process.env.TICKETMASTER_API_KEY) return { ok: false, reason: "no-key", performances: [], diag: { key: false } };
  const cacheKey = `${citySlug}:${show.id}:${start}:${days}`;
  if (check) return tmLookup(citySlug, show, opts, cacheKey);
  let hit = tmCache.get(cacheKey);
  if (hit && Date.now() - hit.at < maxAge) return hit.value;
  // Callers that ask for the same show and days while a lookup is out share its answer.
  let pending = tmInflight.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const kept = store && await store.get(cacheKey);
      if (kept?.value?.ok) {
        if (!hit || kept.at > hit.at) tmCache.set(cacheKey, kept);
        if (Date.now() - kept.at < maxAge) return kept.value;
      }
      const value = await tmLookup(citySlug, show, opts, cacheKey);
      if (value.ok && store) await store.put(cacheKey, { ok: true, performances: value.performances });
      return value;
    })().finally(() => tmInflight.delete(cacheKey));
    tmInflight.set(cacheKey, pending);
  }
  const value = await pending;
  // Ticketmaster refused or failed: an answer from the last days still gives the right button.
  hit = tmCache.get(cacheKey);
  if (!value.ok && hit && Date.now() - hit.at < TM_STALE_MS) {
    // A window that starts "today" may hold days that have passed since. One day of slack for time zones.
    const from = start ? "" : new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    return { ...hit.value, performances: hit.value.performances.filter(p => p.date >= from), stale: true };
  }
  return value;
}
async function tmLookup(citySlug, show, { days = 35, start = "", fetchImpl = fetch, sleep = tmSleep, check = false }, cacheKey) {
  const apikey = process.env.TICKETMASTER_API_KEY;
  const now = start ? new Date(start + "T00:00:00Z") : new Date();
  const end = new Date(now.getTime() + days * 86400000);
  const u = new URL(TM);
  // Guide entries can override the search: `tmKeyword` (Ticketmaster's own name for the show) and
  // `tmClassification` ("" = any; the Rockettes' Christmas Spectacular isn't filed under "theatre").
  const classificationName = show.tmClassification ?? "theatre";
  const params = { ...CITIES[citySlug].tm, keyword: show.tmKeyword || tmKeyword(show.title), ...(classificationName ? { classificationName } : {}), startDateTime: ymd(now), endDateTime: ymd(end), size: 200, sort: "date,asc", apikey };
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  let value;
  // Diagnostics for ?check=1 (never includes the API key).
  const diag = { key: true, keyword: params.keyword, city: params.city, httpStatus: null, returned: 0, matched: 0, sampleNames: [], error: "" };
  let reason = "error";
  try {
    let r;
    for (let attempt = 0; ; attempt++) {
      // Only real lookups take a turn in the queue; a made-up Ticketmaster in a test answers at once.
      if (fetchImpl === fetch) {
        if (tmPaused() && !check) { reason = "rate-limited"; throw new Error("Ticketmaster's daily allowance is used up"); }
        const wait = tmWaitMs();
        if (wait < 0) { reason = "rate-limited"; throw new Error("Ticketmaster queue is full"); }
        if (wait) await sleep(wait);
      }
      r = await fetchImpl(u, { signal: AbortSignal.timeout(8000) });
      diag.httpStatus = r.status;
      diag.limit = ["Rate-Limit", "Rate-Limit-Available", "Rate-Limit-Over", "Rate-Limit-Reset"].map(h => r.headers?.get?.(h)).map(v => v ?? "?");
      if (r.status === 429 && await tmQuotaSpent(r)) { diag.quota = true; tmPausedUntil = Date.now() + TM_PAUSE_MS; break; }
      if (r.status !== 429 || attempt >= TM_RETRY_WAITS.length) break;
      await sleep(TM_RETRY_WAITS[attempt] + Math.floor(Math.random() * 150));
    }
    if (r.status === 429) reason = "rate-limited";
    if (!r.ok) throw new Error(`Ticketmaster ${r.status}`);
    const j = await r.json();
    const all = j._embedded?.events || [];
    diag.returned = all.length;
    diag.sampleNames = [...new Set(all.map(e => e.name))].slice(0, 8);
    const events = all.filter(e => {
      // `tmVenue` in the guide: only events at that venue count (the Rockettes: Radio City Music Hall).
      const venueOk = !show.tmVenue || String(e._embedded?.venues?.[0]?.name || "").toLowerCase().includes(show.tmVenue.toLowerCase());
      return tmEventIsShow(citySlug, show, e.name) && venueOk && e.dates?.start?.localDate;
    });
    const performances = events.map(e => {
      const v = e._embedded?.venues?.[0] || {};
      return {
        date: e.dates.start.localDate,
        time: (e.dates.start.localTime || "").slice(0, 5),
        dateTime: e.dates.start.dateTime || "",
        status: e.dates.status?.code || "",
        url: e.url || "",
        from: tmPriceFrom(e),
        venue: v.name || "",
        address: [v.address?.line1, v.city?.name, v.postalCode].filter(Boolean).join(", ")
      };
    }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    diag.matched = performances.length;
    value = { ok: true, performances, diag };
  } catch (err) {
    console.error("ticketmaster failed", show.id, err?.message || err);
    diag.error = String(err?.message || err);
    value = { ok: false, reason, performances: [], diag };
  }
  if (value.ok) tmCache.set(cacheKey, { at: Date.now(), value });
  return value;
}

// ---------- layout ----------
const CSS = `
:root{--bg:#f5f1e8;--paper:#fffdf8;--ink:#181818;--muted:#6b665f;--line:#ddd6ca;--accent:#7c2d12;--green:#1f4b3f;--gold:#d6a860}
*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg);line-height:1.55}
a{color:var(--accent)}
header{background:linear-gradient(135deg,#17130f,#35251c);color:#fffdf8;padding:22px 16px 28px}
header .wrap,main,nav.crumbs{max-width:860px;margin:0 auto}
header .brand{font:700 15px/1 Georgia,serif;color:var(--gold);letter-spacing:.04em;text-decoration:none}
.topbar{display:flex;justify-content:space-between;align-items:center;gap:10px 14px;flex-wrap:wrap}
.topnav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.topnav a{display:inline-flex;align-items:center;min-height:40px;padding:8px 14px;border-radius:10px;border:1px solid rgba(255,253,248,.35);color:#fffdf8;text-decoration:none;font-size:14px;font-weight:600}
.topnav a:hover{background:rgba(255,253,248,.1)}
.topnav .nav-back{display:inline-flex;align-items:center;min-height:40px;padding:8px 14px;border-radius:10px;border:1px solid #fffdf8;background:#fffdf8;color:#17130f;font:inherit;font-size:14px;font-weight:700;cursor:pointer}.topnav .nav-back[hidden]{display:none}
.topnav a.go{background:var(--gold);border-color:var(--gold);color:#17130f;font-weight:700}
.site-search{margin-top:14px;max-width:460px;min-height:48px}
.sections{display:flex;gap:6px 16px;flex-wrap:wrap;margin-top:14px;font-size:14px}
.sections a{color:#eadfd5;text-decoration:none;border-bottom:2px solid transparent;padding-bottom:2px}
.sections a:hover,.sections a[aria-current="page"]{color:#fff;border-bottom-color:var(--gold)}
header h1{font:700 clamp(26px,5vw,40px)/1.15 Georgia,serif;margin:14px 0 8px}
header p{margin:0;color:#eadfd5;font-size:16px}
nav.crumbs{padding:12px 16px 0;font-size:13px;color:var(--muted)}
nav.crumbs a{color:var(--muted)}
main{padding:14px 16px 60px}
h2{font:700 24px/1.25 Georgia,serif;margin:30px 0 10px}
h3{font-size:17px;margin:18px 0 6px}
.card{background:var(--paper);border:1px solid var(--line);border-radius:16px;padding:16px 18px;box-shadow:0 12px 35px rgba(30,25,20,.06);margin:0 0 12px}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 18px;border-radius:12px;border:1px solid var(--line);background:#fffaf2;color:var(--ink);font-weight:600;text-decoration:none;font-size:15px}
/* .btn is a flex box, which drops the space between a text and an element next to it ("Tickets onSeatPlan"):
   a label with an element in it goes inside one <span>. */
.btn.primary{background:var(--green);border-color:var(--green);color:#fff}
.btn.sp{background:var(--accent);border-color:var(--accent);color:#fff}
.btn.tix{background:var(--accent);border-color:var(--accent);color:#fff;font-size:16px}
.nexttix{border:2px solid var(--accent);background:#fffaf4}
.nexttix h2{margin:0 0 10px;font-size:20px}
.nexttix .slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.nexttix .slot{display:flex;flex-direction:column;gap:4px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--paper)}
.nexttix .slot b{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em}
.nexttix .when{font:700 18px/1.25 Georgia,serif}
.nexttix .slot .muted{font-size:13px}
.nexttix .slot .btns{margin-top:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.nexttix .slot .btns:has(> :only-child){grid-template-columns:1fr}
.nexttix .slot .btn{width:100%;padding:10px 4px;white-space:nowrap;font-size:clamp(13px,3.8vw,15px)}
.nexttix .compare{margin:12px 0 0;font-size:16px;font-weight:700}
.nexttix .from{font:700 19px/1.2 Inter,system-ui,sans-serif;color:var(--accent);margin-top:4px}
.nexttix .from small{display:block;font-size:12px;font-weight:400;color:var(--muted)}
.btn.tix.tm{background:#024ddf;border-color:#024ddf}
.btn.ltd,.btn.tix.ltd{background:#5b1f72;border-color:#5b1f72;color:#fff}
.nexttix .slot .btns:has(> :nth-child(3)) > :first-child{grid-column:1/-1}
/* A long seller name and one more seller: the name does not fit half a phone, so the two are stacked. */
.nexttix .slot .btns:has(> .ltd + :last-child){grid-template-columns:1fr}
td.t .tt.range{white-space:normal}
.nexttix .more{display:flex;flex-wrap:wrap;gap:6px 18px;margin:12px 0 0;font-size:14px}
.nexttix .more a{font-weight:600}
.stay-line{display:flex;align-items:center;gap:12px;margin:12px 0 16px;padding:10px 14px;border:1px solid #8fc7c6;border-left:6px solid #0b6b73;border-radius:12px;background:#e3f3f2;font-size:15px;line-height:1.35}
.stay-line .stay-icon{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:#0b6b73;color:#fff}
.stay-line a{display:inline-block;padding:4px 0;font-weight:700;color:#0b6b73}
.stay-line .muted{display:block;font-size:13px;color:#3f5557}
@media(max-width:480px){.nexttix .slots{grid-template-columns:1fr}}
.titlerow{display:flex;align-items:flex-end;justify-content:space-between;gap:10px 14px}
.titlerow>div{flex:1 1 auto;min-width:0}
.btn.pin{flex:none;min-height:40px;padding:8px 14px;font-size:14px;background:#c4001a;border-color:#c4001a;color:#fff}
@media(max-width:600px){.titlerow.long{display:block}.titlerow.long .btn.pin{margin-top:12px}}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.pill{font-size:12px;padding:4px 9px;border-radius:999px;background:#eee8df;color:#4a453e}
table{width:100%;border-collapse:collapse;font-size:15px}
th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:13px;color:var(--muted);font-weight:600}
td.t a{font-weight:600}
.nw,td.t a{white-space:nowrap}
td.t .end{white-space:nowrap;display:block;font-size:12px;color:var(--muted);margin:1px 0 6px}
td.t .end.price{margin-bottom:0;white-space:normal}
td.t .tt{font-weight:600;white-space:nowrap}
td.t .sellers,.hd .sellers{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 2px}
a.chip{display:inline-flex;align-items:center;justify-content:center;min-width:96px;min-height:32px;padding:4px 9px;border-radius:8px;color:#fff;text-decoration:none;font-size:12px;font-weight:600}
a.chip.tm{background:#024ddf}a.chip.sp{background:var(--accent)}a.chip.ltd{background:#5b1f72}
td.t a.chip.ltd,.hd a.chip.ltd{white-space:normal;text-align:center;line-height:1.15;max-width:110px}a.chip[hidden]{display:none}
.hd td{vertical-align:top}.hd .tag{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;background:var(--line);font-size:11px;font-weight:600;color:var(--muted);vertical-align:middle}
.giftline{margin:14px 0;padding:12px 16px;border:1px dashed #c9a46a;border-radius:12px;background:#fdf7ec}
.hdnav{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}.hdnav a{padding:6px 12px;border:1px solid var(--line);border-radius:999px;text-decoration:none;font-size:14px;font-weight:600}.hdnav a[aria-current]{background:var(--accent);border-color:var(--accent);color:#fff}
.muted{color:var(--muted)}
.note{color:var(--muted);font-size:13px;margin:26px 0 0}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.grid .card{margin:0}
.grid h3{margin:0 0 4px;font:700 19px/1.25 Georgia,serif}
.grid h3 a{text-decoration:none;color:var(--ink)}
.grid p{margin:6px 0 0;font-size:14px}
.faq h3{margin-top:14px}
.daystrip{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin:16px 0}
.daystrip a{display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 4px;border-radius:12px;border:1px solid var(--line);background:var(--paper);text-decoration:none;color:var(--ink)}
.daystrip a b{font-size:13px;color:var(--muted);font-weight:600}.daystrip a i{font-style:normal;font-size:11px;color:var(--muted);white-space:nowrap}.daystrip a span{font:700 22px/1 Georgia,serif;color:var(--green);margin-top:4px}.daystrip a small{font-size:10px;color:var(--muted)}
.daystrip a.none span{color:var(--muted);font-weight:400}
.weeks{display:flex;gap:6px;overflow-x:auto;margin:16px 0 0;padding-bottom:4px;-webkit-overflow-scrolling:touch}
.weeks a{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:8px 12px;border-radius:12px;border:1px solid var(--line);background:var(--paper);text-decoration:none;color:var(--ink);font-size:14px;font-weight:600;white-space:nowrap}
.weeks a small{font-size:11px;font-weight:400;color:var(--muted)}
.weeks a[aria-current]{background:var(--green);border-color:var(--green);color:#fff}.weeks a[aria-current] small{color:#fff}
.weeks.busy a{pointer-events:none;opacity:.5}.weeks.busy a.loading{opacity:1;border-color:var(--green);box-shadow:0 0 0 2px var(--green) inset}
footer{text-align:center;color:var(--muted);font-size:13px;padding:0 16px 104px}
.fab-planner{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:60;display:inline-flex;align-items:center;gap:8px;min-height:54px;padding:0 22px;border-radius:999px;background:var(--gold);color:#17130f;font:700 16px/1 Inter,system-ui,sans-serif;text-decoration:none;box-shadow:0 6px 22px rgba(23,19,15,.32),0 0 0 2px rgba(255,253,248,.9)}
.fab-planner:hover{background:#e2b872}.fab-planner:focus-visible{outline:3px solid var(--green);outline-offset:3px}
@media(max-width:480px){.fab-planner{left:max(16px,env(safe-area-inset-left));right:max(16px,env(safe-area-inset-right));justify-content:center}}
@media print{.fab-planner{display:none}}
footer a{color:var(--muted)}
@media(max-width:640px){.grid{grid-template-columns:1fr}th.venue,td.venue{display:none}}
@media(min-width:641px){td.ends{white-space:nowrap}}
/* New York pages are blue, like New York on the opening screen (show-helper.css, "City at dusk") and in the
   planner; London and the shared pages stay warm (Yuval, 1 Jan 2027). Seller buttons keep their own colours,
   so SeatPlan's is never mistaken for Ticketmaster's blue one. */
.ny{--bg:#eaf3ff;--paper:#fff;--line:#cbdaf0;--accent:#0f5fd0;--green:#0e1f5b;--muted:#55617a}
.ny header{background:linear-gradient(135deg,#14226b,#3b57c4)}.ny header p,.ny .sections a{color:#e3ecff}
.ny .btn:not(.primary,.sp,.tix,.ltd,.pin){background:#f6faff}
.ny .btn.sp:not(.tm),.ny .btn.tix:not(.tm,.ltd){background:#7c2d12;border-color:#7c2d12}.ny a.chip.sp{background:#7c2d12}
.ny .nexttix{background:#f6faff}.ny .pill{background:#dceaff;color:#26375f}.ny .glance,.ny .theatre .sf{background:#dceaff!important;color:#0e1f5b!important}
.ny .giftline{background:#f6faff;border-color:#8fb0e6}
`;

const SECTIONS = [{ name: "West End musicals", href: "/london/" }, { name: "Broadway musicals", href: "/new-york/" }, { name: "Trip guides", href: "/guides/" }, { name: "About", href: "/about/" }];

export function layout({ title, description, canonical, h1, lead, crumbs = [], body, jsonld = [], noindex = false, properName = false, pin = "" }) {
  const url = SITE + canonical;
  // Floating "Go to planner" button: on London / New York pages it opens the planner for that city.
  const fabCity = canonical.startsWith("/london/") ? "london" : canonical.startsWith("/new-york/") ? "new-york" : "";
  const blue = fabCity === "new-york" || canonical === "/guides/broadway-theatre-trip/";
  const fabHref = fabCity ? plannerLink(fabCity) : "/#/plan";
  const crumbHtml = crumbs.length ? `<nav class="crumbs" aria-label="Breadcrumb"><a href="/#/start">Home</a> › ${crumbs.map(c => c.href ? `<a href="${esc(c.href)}">${esc(c.name)}</a>` : esc(c.name)).join(" › ")}</nav>` : "";
  const ld = jsonld.map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\" + "u003c")}</script>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">${noindex ? '<meta name="robots" content="noindex,follow">' : ""}<meta name="theme-color" content="${blue ? "#14226b" : "#17130f"}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/api/og?icon=180"><link rel="manifest" href="/site.webmanifest">
<meta property="og:type" content="website"><meta property="og:site_name" content="Musical Trip Planner">
<meta property="og:url" content="${esc(url)}"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE}/api/og"><meta name="twitter:card" content="summary_large_image">
<script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};</script>
<script defer src="/_vercel/insights/script.js"></script>
<script defer src="/events.js?v=6"></script>
<script defer src="/show-search.js?v=2"></script>
<script defer src="/ios-install.js?v=2"></script>
${ld}
<style>${CSS}</style></head>
<body${blue ? ' class="ny"' : ""}>
<header><div class="wrap">
<div class="topbar"><a class="brand" href="/#/start">MUSICAL TRIP PLANNER</a><nav class="topnav" aria-label="Planner"><button type="button" class="nav-back" id="navBack" hidden>← Back</button><a href="/#/start">← Start screen</a><a class="go" href="/#/plan">Open the planner</a></nav></div>
<div class="site-search" data-show-search></div>
<nav class="sections" aria-label="Sections">${SECTIONS.map(x => `<a href="${x.href}"${canonical.startsWith(x.href) ? ' aria-current="page"' : ""}>${x.name}</a>`).join("")}</nav>
${pin ? `<div class="titlerow${properName ? "" : " long"}"><div>` : ""}<h1${properName ? ' translate="no"' : ""}>${esc(h1)}</h1>${lead ? `<p${properName ? ' translate="no"' : ""}>${esc(lead)}</p>` : ""}${pin ? `</div>${pin}</div>` : ""}</div></header>
${crumbHtml}
<main>${body}</main>
<a class="fab-planner" id="fabPlanner" href="${esc(fabHref)}">Go to planner <span aria-hidden="true">→</span></a>
<footer><a href="/london/">West End musicals</a> · <a href="/new-york/">Broadway musicals</a> · <a href="/guides/">Guides</a> · <a href="/about/">About &amp; contact</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a> · <a href="/#/plan">Open the planner</a></footer>
<script>/* BACK_BUTTON (10 Dec 2026, Yuval): a way back to where you were. Came here from another page
of this site: "← Back" returns there (same scroll position). Opened in a new tab from the planner:
"✕ Close" closes this tab and shows the planner again. Arrived from outside: no button. */
(function(){var b=document.getElementById("navBack");if(!b)return;var same=false;try{same=!!document.referrer&&new URL(document.referrer).origin===location.origin}catch(e){}
if(!same)return;b.hidden=false;
if(history.length>1){b.onclick=function(){history.back()};return}
b.textContent="\u2715 Close";b.setAttribute("aria-label","Close this page and go back");
b.onclick=function(){var r=document.referrer;try{window.close()}catch(e){}setTimeout(function(){location.href=r},300)}})();</script>
<script>if("serviceWorker"in navigator&&location.protocol==="https:")addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});</script>
</body></html>`;
}

export function breadcrumbLd(items) {
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: SITE + it.href })) };
}

const VIBE = { spectacle: "Big spectacle", feelgood: "Feel-good", emotional: "Moving story", comedy: "Comedy", dark: "Dark and gripping" };
const AUD = { family: "Family-friendly", teens: "Teens and up", adults: "Adults" };
const DISCLAIMER = `Musical Trip Planner is a free planning tool, not a ticket seller. Performance times come from Ticketmaster's listings and can change; always check with the ticket seller before booking. Ticket and hotel links go to third-party sites, and some may be affiliate links that earn us a small commission at no extra cost to you. Show descriptions are our own short summaries.`;

const fmtDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
// ---------- affiliate links ----------
// Impact.com tracking links (partner account 7761524): Ticketmaster UK/US (approved Oct 2026), SeatPlan
// (approved Oct 2026, London + New York) and London Theatre Direct (approved 9 Dec 2026, London only).
// The planner's buttons use the same bases (patch-affiliate-links.mjs).
// The ticket page is passed in ?u=; subId1 tells us in Impact's reports which page the click came from.
const TM_AFFILIATE = [
  { host: "ticketmaster.co.uk", base: "https://ticketmaster.evyy.net/c/7761524/1965662/24023" },
  { host: "ticketmaster.com", base: "https://ticketmaster.evyy.net/c/7761524/264167/4272" },
  { host: "seatplan.com", base: "https://seatplan.sjv.io/c/7761524/2219054/28679" },
  { host: "londontheatredirect.com", base: "https://imp.i108736.net/c/7761524/1029715/11264" }
];
const SELLER_ID = { "seatplan.com": "seatplan", "londontheatredirect.com": "ltd" };
// Since 21 Dec 2026 /go adds subId2 (the visitor's source) and subId3 (our page) for the sales record (lib/sales.js).
export function affiliateUrl(url, subId = "", { source = "", page = "" } = {}) {
  // Hotels (Stay22, 1 Jan 2027) are not at Impact: their link has our partner id and where the click came from.
  if (readHotelPage(url)) return hotelAffiliateUrl(url, subId);
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return url; }
  const p = TM_AFFILIATE.find(x => host === x.host || host.endsWith("." + x.host));
  if (!p) return url;
  const tag = (name, v) => (v ? `&${name}=${encodeURIComponent(v)}` : "");
  return `${p.base}?u=${encodeURIComponent(url)}${tag("subId1", subId)}${tag("subId2", source)}${tag("subId3", page)}`;
}

// Our own redirect in front of the affiliate links (2026-10-31): pages link to
// /go?u=<seller page>&subId1=<where>, robots.txt keeps crawlers out of /go, lib/go.js rebuilds the
// Impact link above and redirects. Bots that walk the show pages' dozens of performance links no
// longer show up as Impact clicks, and every click is counted in our own events table.
// Only seller pages (Ticketmaster UK/US, SeatPlan, and the official sites in OFFICIAL_SELLERS) are
// wrapped; anything else is returned unchanged.
export const SUBID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
// 2026-12-01: the planner's fallback when neither SeatPlan nor Ticketmaster sells a show (for example
// a pantomime only London Box Office sells) also goes through /go, so those clicks are counted too.
// These sites pay no commission: /go sends the visitor to the page unchanged (affiliateUrl leaves it).
export const OFFICIAL_SELLERS = [
  { host: "londonboxoffice.co.uk", seller: "londonboxoffice" },
  { host: "broadway.com", seller: "broadwaycom" }
];
const OFFICIAL_NAME = { londonboxoffice: "London Box Office", broadwaycom: "Broadway.com" };
export function sellerOf(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (host === "www.stay22.com") return readHotelPage(url) ? "stay22" : null; // hotels near a theatre (lib/hotels.js)
  const p = TM_AFFILIATE.find(x => host === x.host || host.endsWith("." + x.host));
  if (!p) {
    const o = OFFICIAL_SELLERS.find(x => host === x.host || host.endsWith("." + x.host));
    return o ? o.seller : null;
  }
  return SELLER_ID[p.host] || "ticketmaster";
}
export function goPath(url, subId = "", { absolute = false } = {}) {
  if (!sellerOf(url)) return url;
  const sub = SUBID_RE.test(subId) ? subId : "";
  return `${absolute ? SITE : ""}/go?u=${encodeURIComponent(url)}${sub ? `&subId1=${encodeURIComponent(sub)}` : ""}`;
}

// London Theatre Direct's page for a London guide show (the "ltd" field of data/shows-london.json,
// 9 Dec 2026): it sells London only. Closed shows and anything that is not one of its pages get none.
export const LTD_NAME = "London Theatre Direct";
export function ltdPage(citySlug, show) {
  if (citySlug !== "london" || !show || show.closed) return "";
  const u = String(show.ltd || "");
  return /^https:\/\/www\.londontheatredirect\.com\/[a-z]+\/[a-z0-9-]+$/.test(u) ? u : "";
}

// SeatPlan page for a guide show (only the link: no SeatPlan images or text are used). Tries the
// title and the guide's match names; null when SeatPlan doesn't list it. Never waits more than 4 s.
export async function seatPlanPage(citySlug, show, { timeoutMs = 4000 } = {}) {
  const city = CITIES[citySlug]?.data;
  if (!city || show.closed) return null;
  let list = [];
  try {
    list = await Promise.race([loadSeatPlanShows(city), new Promise(r => setTimeout(() => r([]), timeoutMs))]);
  } catch { list = []; }
  if (!list.length) return null;
  for (const name of [show.title, ...(show.match || [])]) {
    const m = matchSeatPlanShow(city, name, list);
    if (m) return m.href;
  }
  return null;
}

// ---------- running time & clock helpers ----------
// show.runtime looks like "2h 45m, 1 interval", "1h 20m, no intermission" or "1h 50m".
export function runtimeMinutes(rt) {
  const m = String(rt || "").match(/(\d+)\s*h(?:\s*(\d+)\s*m)?/);
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0);
  // Under an hour ("55m, no interval"), 18 Dec 2026: before, such shows counted as unpublished.
  const short = String(rt || "").match(/^\s*(\d+)\s*m\b/);
  return short ? Number(short[1]) : 0;
}
function breakInfo(rt) {
  const m = String(rt || "").match(/\b(no|\d+)\s+(interval|intermission)s?\b/);
  return m ? { count: m[1] === "no" ? 0 : Number(m[1]), word: m[2] } : null;
}
function durationText(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  return [h ? `${h} hour${h === 1 ? "" : "s"}` : "", m ? `${m} minutes` : ""].filter(Boolean).join(" ");
}
// "about 2 hours 45 minutes, including one interval"
function runtimeSentence(rt) {
  const mins = runtimeMinutes(rt);
  if (!mins) return "";
  const b = breakInfo(rt);
  const tail = !b ? "" : b.count === 0 ? ` with no ${b.word}` : `, including ${b.count === 1 ? "one" : b.count} ${b.word}${b.count === 1 ? "" : "s"}`;
  return `about ${durationText(mins)}${tail}`;
}
const toMin = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
export const addMin = (t, mins) => { const x = (toMin(t) + mins) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
// "14:30" -> "2:30 pm"
export function clock(t) {
  if (!/^\d{2}:\d{2}$/.test(String(t))) return String(t || "TBC");
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}
const isMatinee = t => !!t && t < "17:00";
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const weekday = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
const andList = a => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
// Start times grouped by session, most frequent first: [{ time: "14:30", days: ["Wednesday", "Saturday"], n: 8 }]
function typicalTimes(perfs, matinee) {
  const by = new Map();
  for (const p of perfs) {
    if (!/^\d{2}:\d{2}$/.test(p.time) || isMatinee(p.time) !== matinee || p.status === "cancelled") continue;
    const g = by.get(p.time) || { time: p.time, days: new Set(), n: 0 };
    g.days.add(weekday(p.date)); g.n++;
    by.set(p.time, g);
  }
  return [...by.values()].filter(g => g.n >= 2 || by.size === 1)
    .map(g => ({ ...g, days: WEEK.filter(d => g.days.has(d)) }))
    .sort((a, b) => b.n - a.n || a.time.localeCompare(b.time));
}
// ["Tuesday", ..., "Saturday"] -> "Tuesday to Saturday"; otherwise "Wednesday and Saturday"
function daysText(days) {
  const idx = days.map(d => WEEK.indexOf(d));
  const run = days.length >= 3 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return run ? `${days[0]} to ${days[days.length - 1]}` : andList(days);
}
// "2:30 pm on Wednesday and Saturday, and 3:00 pm on Sunday"
function timesText(groups) {
  const parts = groups.map(g => `${clock(g.time)} on ${daysText(g.days)}`);
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

export const plannerLink = (citySlug, show) =>`/?city=${CITIES[citySlug].data}${show ? "&show=" + encodeURIComponent(show.id) : ""}#/plan`;

// Visible only with ?check=1: what the Ticketmaster request returned for this page.
function checkHtml(tm) {
  const d = tm.diag || {};
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`;
  return `<div class="card" style="margin-top:20px;border-color:#b45309"><b>Ticketmaster check</b><table>${[
    row("API key set on server", d.key ? "yes" : "NO"),
    row("Search keyword", d.keyword || ""), row("City", d.city || ""),
    row("HTTP status", d.httpStatus ?? "no request"),
    row("Allowance: a day / left / over / starts again", (d.limit || []).map((v, i) => i === 3 && Number(v) > 1e12 ? new Date(Number(v)).toISOString() : v).join(" / ") || "not told"),
    row("Day's allowance used up", d.quota ? "YES" : "no"),
    row("Events returned", d.returned ?? 0), row("Matched to this show", d.matched ?? 0),
    row("Names Ticketmaster returned", (d.sampleNames || []).join(" | ") || "none"),
    row("Error", d.error || "none")].join("")}</table></div>`;
}

// ---------- show page ----------
// Title and meta description of a show page, written around what people search for
// ("<show> matinee times", "what time does <show> finish", "how long is <show>"): the answers come
// first so Google's snippet already shows them, and the month signals the times are current.
const SHORT_DAY = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" };
const shortDays = set => {
  const days = WEEK.filter(d => set.has ? set.has(d) : [...set].includes(d));
  if (days.length === 7) return "daily";
  const idx = days.map(d => WEEK.indexOf(d));
  const run = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (days.length === 6 && !run) return `daily exc. ${SHORT_DAY[WEEK.find(d => !days.includes(d))]}`;
  return daysText(days).replace(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/g, d => SHORT_DAY[d]).replace(/ to /g, "–").replace(/ and /g, " & ");
};
const shortClock = t => clock(t).replace(":00 ", "").replace(" ", "");
// "2h 45m, 1 interval" -> "2h 45m, 1 Interval"; "1h 20m, no intermission" -> "1h 20m, No Intermission".
function runtimeShort(rt) {
  const mins = runtimeMinutes(rt);
  if (!mins) return "";
  const b = breakInfo(rt);
  const w = b ? b.word[0].toUpperCase() + b.word.slice(1) : "";
  return `${durText(mins)}${!b ? "" : b.count === 0 ? `, No ${w}` : `, ${b.count} ${w}${b.count === 1 ? "" : "s"}`}`;
}
// A limited run whose announced last performance is within CLOSING_NOTICE_DAYS: days left (else -1).
// Open-ended shows are left out: their bookingUntil is how far ahead tickets are sold, not a closing date.
export const CLOSING_NOTICE_DAYS = 60;
export function closingDays(show, now = Date.now()) {
  if (!show || show.closed || !show.limitedRun || !show.bookingUntil) return -1;
  const today = new Date(now).toISOString().slice(0, 10);
  if (show.bookingUntil < today) return -1;
  const d = Math.round((Date.parse(show.bookingUntil + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86400000);
  return d <= CLOSING_NOTICE_DAYS ? d : -1;
}
// "3 Jan" for a show closing soon, else "".
function closingLabel(show, now) {
  if (closingDays(show, now) < 0) return "";
  return new Date(show.bookingUntil + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}
const closingYear = (show, now) => show.bookingUntil.slice(0, 4) === new Date(now).toISOString().slice(0, 4) ? "" : ` ${show.bookingUntil.slice(0, 4)}`;
// Shows to suggest instead of one that closes soon or has closed (14 Dec 2026: High School Musical,
// Jesus Christ Superstar and Stranger Things in London, SIX, Much Ado and others in New York close by
// mid-January, and their pages get thousands of Google visits a month). Same city and kind, on sale now,
// and still playing at least 30 days after this one's last date (or after today, once it has closed);
// ranked by shared vibes, then the same audience. Only shows sharing a vibe or the audience are offered, so the list stays "similar".
export function similarShows(citySlug, show, { now = Date.now(), n = 3 } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const from = show.bookingUntil && show.bookingUntil > today ? show.bookingUntil : today;
  const after = new Date(Date.parse(from + "T12:00:00Z") + 30 * 86400000).toISOString().slice(0, 10);
  const vibes = show.vibes || [];
  return guide(citySlug)
    .filter(g => g.id !== show.id && !g.closed && g.status !== "upcoming" && kindOf(g) === kindOf(show) && g.parts !== 2
      && !(g.bookingUntil && g.bookingUntil < today) && !(g.limitedRun && g.bookingUntil && g.bookingUntil < after))
    .map(g => ({ g, score: (g.vibes || []).filter(v => vibes.includes(v)).length * 2 + (show.audience && g.audience === show.audience ? 1 : 0) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.g.familiar ? 1 : 0) - (a.g.familiar ? 1 : 0) || a.g.title.localeCompare(b.g.title))
    .slice(0, n).map(x => x.g);
}
const durText = mins => (mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ""}` : `${mins}m`);
export function showMeta({ show, c, venue, mats = [], eves = [], mins = 0, now = Date.now(), price = "", partial = false }) {
  const month = new Date(now).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const hasTimes = mats.length || eves.length;
  // "Running Time" too (23 Nov 2026): the "<show> running time / run time / how long" searches
  // ranked 12–25 while the same pages' "finish" searches ranked 5–9, and the title only said "Finish".
  const what = hasTimes ? (mins ? (mats.length ? "Matinee, Finish & Running Times" : "Show, Finish & Running Times") : "Matinee & Evening Times") : (mins ? "Show Times & Running Time" : "Show Times & Theatre");
  // The answer in the title (14 Dec 2026): show pages sat around position 8 for "how long is <show>"
  // but only 0.1–0.9% clicked (Wicked on Broadway: 5,374 impressions, 8 clicks in 28 days), because
  // the title promised "Running Times" without saying it. Now it opens with the question people typed
  // and its answer from the show's own runtime in data/shows-*.json, e.g.
  // "How Long Is Wicked on Broadway? 2h 45m, 1 Intermission · Show Times". A show closing soon ends
  // "· Closes 3 Jan" instead. Two-part plays and shows without a runtime keep the old title.
  const answerTitle = mins && show.parts !== 2 ? runtimeShort(show.runtime) : "";
  const closes = closingLabel(show, now);
  // Kept short: Google shows about 60 characters, so the answer must come before the cut.
  const place = c.data === "london" ? "in London" : show.offBroadway ? "in New York" : "on Broadway";
  const title = answerTitle
    ? `How Long Is ${show.title} ${place}? ${answerTitle} · ${closes ? `Closes ${closes}` : "Show Times"}`
    : `${show.title} ${what} (${month}) · ${c.short}`;
  const ends = t => (mins && /^\d{2}:\d{2}$/.test(t) ? shortClock(addMin(t, mins)) : "");
  const slot = (label, g) => g ? `${label} ${shortDays(g.days)} ${shortClock(g.time)}${ends(g.time) ? `, ends ~${ends(g.time)}` : ""}.` : "";
  // The running-time answer comes first (5 Dec 2026): "how long is <show>" searches reached these
  // pages hundreds of times a month but were rarely clicked while the answer sat third, after the
  // times. It is the one sentence the 300-character cut can never drop.
  const rt = show.parts === 2 ? "" : (runtimeSentence(show.runtime) || (mins ? `about ${durationText(mins)}` : ""));
  const answer = rt ? `How long is ${show.title}? ${rt[0].toUpperCase()}${rt.slice(1)}.` : "";
  const bits = [
    mats.length ? slot("Matinees", mats[0]) : (eves.length && !partial ? "No matinees listed." : ""),
    slot("Evenings", eves[0]),
    mins && !answer ? `Running time ${durText(mins)}.` : "",
    price ? `Tickets from ${price}.` : ""
  ].filter(Boolean).join(" ");
  const where = `${String(venue || show.venue || "").replace(/\s*·\s*Off-Broadway$/, "")}, ${c.short}`;
  const tail = "Plan two shows a day, free.";
  // A show closing soon says so right after the answer, so the cut never drops it.
  const lead = answer && closes ? `${answer} Closes ${closes}${closingYear(show, now)}.` : answer;
  const description = answer
    ? (hasTimes ? `${lead} ${bits} ${where}. ${tail}` : `${lead} Upcoming matinee and evening times at ${where}. ${tail}`)
    : hasTimes
    ? `${show.title}: ${bits} ${where}. ${tail}`
    : `${show.title} at ${where}: upcoming matinee and evening times${mins ? `, running time ${durText(mins)}` : ""}, and the theatre. ${tail}`;
  return { title, description: description.length > 300 ? description.slice(0, 297) + "…" : description };
}

// Our own drawing of a bed under a moon, the same as in the finished plan (booking-checklist.js); not Booking.com's logo.
const STAY_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v10M3 16.5h18M21 19v-4a3 3 0 0 0-3-3h-7v4.5"/><circle cx="7" cy="12.6" r="1.9"/><path d="M19.6 7.2A3.6 3.6 0 1 1 16 2.8a2.9 2.9 0 0 0 3.6 4.4z" fill="currentColor" stroke="none"/></svg>';

export async function renderShow(citySlug, id, opts = {}) {
  const c = CITIES[citySlug];
  const show = c && findShow(citySlug, id);
  if (!show) return null;
  const [tm, sp] = await Promise.all([showPerformances(citySlug, show, opts), ("seatPlanPage" in opts ? opts.seatPlanPage : seatPlanPage(citySlug, show))]);
  if (opts.meta) { opts.meta.tmOk = tm.ok; opts.meta.seatplan = !!sp; }
  // Seller order (Yuval, 9 Dec 2026): London Theatre Direct first in London (it pays the highest
  // commission), then SeatPlan, then Ticketmaster. Its link goes to the show's page there, where the
  // visitor picks the date; it is the same for every performance.
  const ltd = ltdPage(citySlug, show);
  const ltdBtn = ltd ? `<a class="btn ltd" href="${esc(goPath(ltd, `show-${show.id}`))}" target="_blank" rel="noopener nofollow sponsored"><span>Tickets on <span translate="no">${LTD_NAME}</span> ↗</span></a>` : "";
  const spBtn = ltdBtn + (sp ? `<a class="btn sp" href="${esc(goPath(sp, `show-${show.id}`))}" target="_blank" rel="noopener nofollow sponsored"><span>Tickets on <span translate="no">SeatPlan</span> ↗</span></a>`
    : (show.tickets && !ltdBtn ? `<a class="btn sp" href="${esc(show.tickets)}" target="_blank" rel="noopener">Tickets ↗</a>` : ""));
  // Ticketmaster lists nothing (or can't be read): the times the planner already has, from the stored
  // schedules only, so the page never waits for a listing site. opts.laterWeeks reads the weeks after
  // this one, and is only called for these shows.
  let perfs = tm.performances, fromSchedule = false;
  if (!perfs.length && !show.closed) {
    const later = opts.laterWeeks ? await Promise.resolve().then(opts.laterWeeks).catch(() => []) : [];
    perfs = schedulePerformances(citySlug, show, [opts.schedule, ...(later || [])], opts.now ?? Date.now());
    fromSchedule = perfs.length > 0;
  }
  if (opts.meta) opts.meta.hasTimes = perfs.length > 0;
  // As in the planner: when no partner sells the show, the listing's own seller (no commission).
  const officialUrl = p => {
    if (!fromSchedule || ltd || sp) return "";
    return [p.listingUrl, show.tickets].find(u => u && OFFICIAL_NAME[sellerOf(u)]) || "";
  };
  if (fromSchedule) perfs = perfs.map(p => ({ ...p, bookable: !!(ltd || sp || officialUrl(p)) }));
  const timed = perfs.some(p => p.until);
  // Prices (1 Jan 2027, Yuval: "we don't trust these numbers", $944 on Hamilton next to SeatPlan and
  // Ticketmaster buttons was Broadway.com's): a price is shown only when it comes from a seller whose own
  // button is right beside it, and it names that seller. That is Ticketmaster's own price, or the listing
  // site's when the listing site itself is the button (no partner sells the show). Otherwise no price.
  const sched = schedulePrices(citySlug, show, opts.schedule);
  const priceOf = p => {
    if (p.from) return p.url ? { text: p.from, seller: "Ticketmaster" } : null;
    const u = officialUrl(p), seller = u ? OFFICIAL_NAME[sellerOf(u)] : "";
    if (!seller || seller !== PRICE_SOURCE[citySlug]) return null;
    const text = p.times ? lowestPrice(p.times.map(t => ({ from: sched[`${p.date} ${t}`] || "", bookable: true }))) : sched[`${p.date} ${p.time}`];
    return text ? { text, seller } : null;
  };
  const startText = p => clock(p.time) + (p.until ? ` to ${clock(p.until)}` : "");
  const bookable = perfs.some(p => p.url || p.bookable);
  const venue = perfs[0]?.venue || show.venue;
  const address = perfs.find(p => p.address)?.address || "";
  const days = {};
  for (const p of perfs) (days[p.date] ||= []).push(p);
  const dayKeys = Object.keys(days).sort();
  const mins = runtimeMinutes(show.runtime);
  const rtText = runtimeSentence(show.runtime);
  const mats = typicalTimes(perfs, true), eves = typicalTimes(perfs, false);
  const ends = t => mins && /^\d{2}:\d{2}$/.test(t) ? clock(addMin(t, mins)) : "";

  const pills = [show.offWestEnd ? "Off-West End" : "", AUD[show.audience], ...(show.vibes || []).map(v => VIBE[v]), show.runtime].filter(Boolean);
  let times;
  if (dayKeys.length) {
    // Usual start times, which days they fall on and roughly when the show comes down.
    const byTime = gs => [...gs].sort((a, b) => a.time.localeCompare(b.time));
    const typRows = [...byTime(mats).map(g => ["Matinee", g]), ...byTime(eves).map(g => ["Evening", g])].map(([s, g]) =>
      `<tr><td>${s}</td><td class="t nw">${timed ? "from " : ""}${esc(clock(g.time))}</td>${mins ? `<td class="nw">${esc(ends(g.time))}</td>` : ""}<td>${esc(daysText(g.days))}</td></tr>`).join("");
    const typical = typRows ? `<div class="card"><h3 style="margin-top:0">Usual start and finish times</h3><table><thead><tr><th>Show</th><th>Starts</th>${mins ? "<th>Ends about</th>" : ""}<th>Days</th></tr></thead><tbody>${typRows}</tbody></table>
<p class="muted" style="margin:10px 0 0;font-size:14px">${mins ? `Running time ${esc(rtText)}. Finish times add the running time to the start time; allow a few extra minutes for applause and late starts.` : "The running time hasn't been published yet, so we can't estimate finish times."} Times can change, so check your exact date in the table below.</p></div>` : "";
    const rows = dayKeys.slice(0, 28).map(d => {
      const ps = days[d];
      const cell = sess => ps.filter(p => sess === "m" ? isMatinee(p.time) : !isMatinee(p.time))
        .map(p => {
          const t = esc(startText(p));
          const e = ends(p.time);
          // Both sellers under every time, in their own colours (Yuval, 27 Nov: tapping a time always
          // went to Ticketmaster). SeatPlan opens the same performance (seatPlanPerformanceUrl).
          const spP = sp ? seatPlanPerformanceUrl(sp, p.date, p.time) : "";
          const chip = (url, cls, name) => `<a class="chip ${cls}" href="${esc(goPath(url, `show-${show.id}`))}" target="_blank" rel="noopener nofollow sponsored" translate="no">${name}</a>`;
          const closed = NOT_BOOKABLE.has(String(p.status).toLowerCase()), pr = priceOf(p);
          const chips = closed ? "" : [ltd ? chip(ltd, "ltd", LTD_NAME) : "", spP ? chip(spP, "sp", "SeatPlan") : "", p.url ? chip(p.url, "tm", "Ticketmaster") : "", officialUrl(p) ? chip(officialUrl(p), "sp", OFFICIAL_NAME[sellerOf(officialUrl(p))]) : ""].join("");
          return `<span class="tt${p.until ? " range" : ""}">${t}</span>` + (closed ? `<span class="end">${esc(String(p.status).toLowerCase() === "offsale" ? "off sale" : p.status === "soldout" ? "sold out" : String(p.status).toLowerCase())}</span>` : "") + (pr && chips ? `<span class="end price">from <span translate="no">${esc(pr.text)}</span> on <span translate="no">${esc(pr.seller)}</span></span>` : "") + (chips ? `<span class="sellers">${chips}</span>` : "") + (e ? `<span class="end">ends ~${esc(e)}</span>` : "");
        }).join(" ") || '<span class="muted">–</span>';
      return `<tr><td>${esc(fmtDate(d))}</td><td class="t">${cell("m")}</td><td class="t">${cell("e")}</td></tr>`;
    }).join("");
    const sessDays = m => WEEK.filter(d => perfs.some(p => p.time && isMatinee(p.time) === m && weekday(p.date) === d));
    const matDays = sessDays(true), eveDays = sessDays(false);
    const official = fromSchedule ? perfs.map(officialUrl).find(Boolean) : "";
    const sellers = [ltd ? LTD_NAME : "", sp ? "SeatPlan" : "", official ? OFFICIAL_NAME[sellerOf(official)] : ""].filter(Boolean).map(n => `<span translate="no">${n}</span>`);
    const sellersText = !fromSchedule ? `Under each time, choose ${ltd ? `<span translate="no">${LTD_NAME}</span>, ` : ""}SeatPlan or Ticketmaster.`
      : sellers.length ? `Under each time you'll find tickets on ${sellers.join(" or ")}.` : "";
    times = `${typical}<p>${matDays.length ? `Matinees in the coming weeks fall on <b>${esc(daysText(matDays))}</b>. ` : fromSchedule ? "" : "No matinees are listed in the coming weeks. "}${eveDays.length ? `Evening performances on <b>${esc(daysText(eveDays))}</b>.` : ""} ${sellersText}</p>${fromSchedule ? `<p class="muted" id="timesNote" style="font-size:14px">${timed ? "People are let in at several times in each session; the table gives the first and the last. " : ""}These are the times our planner has from the ticket listings. A performance that is sold out can be missing, so if your date isn't here, check with the theatre.</p>` : ""}
<div class="card" id="dates"><table><thead><tr><th>Date</th><th>Matinee</th><th>Evening</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  } else if (tm.ok) {
    times = `<div class="card"><p>No performances of <span translate="no">${esc(show.title)}</span> are listed by our ticket-data partner for the next few weeks. ${show.status === "upcoming" && show.dates ? esc(show.dates) + ". " : ""}Many theatres sell their own tickets, so the show may still be on. The planner checks live listings for your exact dates.</p><div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug, show))}">Check live times in the planner</a>${spBtn}</div></div>`;
  } else {
    times = `<div class="card"><p>Performance times are temporarily unavailable. The planner checks live listings for your exact dates.</p><div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug, show))}">Check live times in the planner</a></div></div>`;
  }

  // Shows that pair well: same city, sharing a vibe, playing the other session.
  const others = guide(citySlug).filter(g => g.id !== show.id && kindOf(g) === kindOf(show) && g.status !== "upcoming" && !isPastBooking(g) && (g.vibes || []).some(v => (show.vibes || []).includes(v))).slice(0, 6);
  const othersHtml = others.length ? `<h2>If you like <span translate="no">${esc(show.title)}</span></h2><div class="grid">${others.map(g => `<div class="card"><h3 translate="no"><a href="/${citySlug}/${esc(g.id)}/">${esc(g.title)}</a></h3><div class="muted"><span translate="no">${esc(g.venue)}</span></div><p>${esc(g.blurb)}</p></div>`).join("")}</div>` : "";

  // Quick answers to what people search for: "how long is X", "X matinee times", "what time does X finish".
  const faq = [];
  if (show.parts === 2) faq.push([`Is ${show.title} one show or two?`, show.partsNote || "It is a two-part play: Part One and Part Two are separate tickets, and you need both to see the whole story."]);
  if (show.parts === 2) faq.push([`How long is ${show.title}?`, `${show.runtime || "Each part runs about two and a half hours with an interval"}. The two parts together are a full day of theatre, so allow time to eat between them.`]);
  else if (rtText) faq.push([`How long is ${show.title}?`, `The running time of ${show.title} is ${rtText}.`]);
  const theShow = /^the\s/i.test(show.title) ? show.title.replace(/^the/i, "the") : "the " + show.title;
  if (mats.length) faq.push([`What time does ${theShow} matinee start?`, `In the coming weeks, ${timed ? `the first entry to a ${show.title} matinee is at` : `matinees of ${show.title} start at`} ${timesText(mats)}.`]);
  else if (dayKeys.length && eves.length && !fromSchedule) faq.push([`Does ${show.title} have matinees?`, `No matinees are listed in the coming weeks. Evening performances start at ${timesText(eves)}.`]);
  if (mins && (mats.length || eves.length)) {
    const parts = [mats[0] && `a ${clock(mats[0].time)} matinee ends around ${ends(mats[0].time)}`, eves[0] && `a ${clock(eves[0].time)} evening performance ends around ${ends(eves[0].time)}`].filter(Boolean);
    const a = parts.join(", and ");
    faq.push([`What time does ${show.title} finish?`, `${a[0].toUpperCase()}${a.slice(1)}. That's based on the running time of ${rtText}.`]);
    // People search the matinee separately ("what time does <show> matinee finish"): answer every matinee slot.
    if (mats.length) faq.push([`What time does ${theShow} matinee finish?`, `${andList(mats.map(g => `a ${clock(g.time)} matinee (${daysText(g.days)}) ends around ${ends(g.time)}`)).replace(/^a/, "A")}. Allow a few extra minutes for applause.`]);
  }
  if (mins && mats.length && eves.length) {
    const matEnd = addMin(mats[0].time, mins);
    if (matEnd <= "18:00") faq.push([`Can I see ${show.title} and another show on the same day?`, `Yes. A ${clock(mats[0].time)} matinee ends around ${clock(matEnd)}, which leaves time for dinner before an evening show elsewhere ${c.area}. The planner lists what else is playing that evening.`]);
  }
  const faqHtml = faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : "";

  // One-line answer at the top: running time, usual matinee and evening start, and when each comes down.
  const slotText = g => `${clock(g.time)} ${/ to /.test(daysText(g.days)) ? "" : "on "}${daysText(g.days)}${ends(g.time) ? ` (ending about ${ends(g.time)})` : ""}`;
  const glance = show.parts === 2 ? "" : [
    rtText && `running time ${rtText}`,
    mats[0] && `matinees ${slotText(mats[0])}`,
    eves[0] && `evenings ${slotText(eves[0])}`
  ].filter(Boolean).join("; ").replace(/^./, ch => ch.toUpperCase()) + (rtText || mats[0] || eves[0] ? "." : "");

  // Ticket box at the very top (27 Nov 2026): most ticket clicks come from show pages, so the next
  // matinee and the next evening each get a direct ticket button before anything else; the planner
  // is the second step underneath. subId "top-<show>" tells these clicks apart in the reports.
  const next = show.closed ? { matinee: null, evening: null } : nextPerformances(perfs, opts.now ?? Date.now());
  // Seller order (Yuval, 5 Dec 2026): SeatPlan always before Ticketmaster when both sell the show
  // (SeatPlan pays the higher commission). This applies to every seller list on the site.
  // Two sellers, equal buttons (Yuval, 27 Nov): Ticketmaster's page for that performance and
  // SeatPlan's page for the same date and time (seatPlanPerformanceUrl; /go falls back to the show's
  // SeatPlan page if the nightly link check finds those date links broken). A price sits above the
  // buttons with its seller named, and only when that seller has a button here (see priceOf).
  const slotHtml = (label, p) => {
    if (!p) return "";
    const e = ends(p.time), pr = priceOf(p);
    const tix = (url, name) => `<a class="btn tix ${name === "Ticketmaster" ? "tm" : name === LTD_NAME ? "ltd" : "sp"}" href="${esc(goPath(url, `top-${show.id}`))}" target="_blank" rel="noopener nofollow sponsored"><span><span translate="no">${name}</span> ↗</span></a>`;
    const spUrl = sp ? seatPlanPerformanceUrl(sp, p.date, p.time) : "";
    return `<div class="slot"><b>${label}</b><span class="when">${esc(fmtDate(p.date))} · ${esc(startText(p))}</span>`
      + (e ? `<span class="muted">ends about ${esc(e)}</span>` : "")
      // The price in big type above the buttons (Yuval, 27 Nov: the "Tickets from" was missed), with its seller.
      + (pr ? `<span class="from">Tickets from <span translate="no">${esc(pr.text)}</span><small>lowest price seen on <span translate="no">${esc(pr.seller)}</span></small></span>` : "")
      + `<span class="btns">${ltd ? tix(ltd, LTD_NAME) : ""}${spUrl ? tix(spUrl, "SeatPlan") : ""}${p.url ? tix(p.url, "Ticketmaster") : ""}${officialUrl(p) ? tix(officialUrl(p), OFFICIAL_NAME[sellerOf(officialUrl(p))]) : ""}</span></div>`;
  };
  const hasBox = !!(next.matinee || next.evening);
  const nextBox = hasBox ? `<section class="card nexttix" id="nextTickets" aria-labelledby="nextTicketsH">
<h2 id="nextTicketsH">Next performances</h2>
<div class="slots">${slotHtml("Next matinee", next.matinee)}${slotHtml("Next evening", next.evening)}</div>
<p class="compare">Each seller sets its own prices, so compare before you pay.</p>
<p class="more"><a href="#dates">Other dates ↓</a><a href="${esc(plannerLink(citySlug, show))}">Seeing more than one show? Plan your trip around <span translate="no">${esc(show.title)}</span> →</a></p>
</section>` : "";

  // Christmas & New Year (29 Nov 2026, marketing plan): while the holidays are within the listings'
  // reach, the show page says what this show has on each holiday and links that day's page, which
  // lists every show playing then. "No performance listed" only for dates the listings already cover.
  const holidayRows = show.closed || isPastBooking(show) ? [] : holidayDayUrls(new Date(opts.now ?? Date.now())).filter(d => d.citySlug === citySlug).map(d => {
    const ps = (days[d.date] || []).filter(p => /^\d{2}:\d{2}$/.test(p.time) && !NOT_BOOKABLE.has(String(p.status).toLowerCase())).sort((a, b) => a.time.localeCompare(b.time));
    const what = ps.length ? andList(ps.map(p => `${startText(p)}${ends(p.time) ? ` (ends about ${ends(p.time)})` : ""}`))
      : fromSchedule ? ((days[d.date] || []).some(p => p.status === "soldout") ? "sold out" : "no times found yet")
      : (dayKeys.length && d.date <= dayKeys[dayKeys.length - 1] ? "no performance listed" : "times not listed yet");
    return `<tr><td>${esc(HOLIDAY_DAYS[d.slug].name)}<br><span class="muted">${esc(fmtDate(d.date))}</span></td><td>${esc(what)}</td><td class="nw"><a href="${d.url}" title="Every ${esc(AREA[citySlug])} show on ${esc(HOLIDAY_DAYS[d.slug].name)}, with finish times">All shows →</a></td></tr>`;
  });
  const holidayHtml = holidayRows.length ? `<h2 id="holidays"><span translate="no">${esc(show.title)}</span> over ${christmasOver(citySlug, new Date(opts.now ?? Date.now())) ? "New Year" : "Christmas &amp; New Year"}</h2>
<div class="card"><table><thead><tr><th>Day</th><th translate="no">${esc(show.title)}</th><th></th></tr></thead><tbody>${holidayRows.join("")}</tbody></table>
<p class="muted" style="margin:10px 0 0;font-size:14px">Holiday schedules often differ from a normal week. “All shows” opens that day's page: every ${esc(AREA[citySlug])} show playing then, with finish times and ticket links.</p></div>` : "";

  // Closing soon or closed (14 Dec 2026): say the last date plainly near the top, and offer up to three
  // similar shows that keep playing, so a visitor whose dates come later still finds a show to book.
  const daysLeft = closingDays(show, opts.now ?? Date.now());
  const gone = show.closed || isPastBooking(show);
  const alts = daysLeft >= 0 || (gone && show.limitedRun) || show.closed ? similarShows(citySlug, show, { now: opts.now ?? Date.now() }) : [];
  const altLinks = andList(alts.map(g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`));
  const lastDate = show.bookingUntil ? `${fmtDate(show.bookingUntil)} ${show.bookingUntil.slice(0, 4)}` : "";
  const closingHtml = daysLeft >= 0
    ? `<div class="card closing" id="closing" style="border-color:#c2410c;background:#fff4ec"><p style="margin:0"><b>Closing ${esc(fmtDate(show.bookingUntil).replace(/^\w+ /, ""))}.</b> The last performance of <span translate="no">${esc(show.title)}</span> is on ${esc(lastDate)}${daysLeft === 0 ? ", today" : daysLeft === 1 ? ", tomorrow" : `, ${daysLeft} days from now`}.${alts.length ? ` Visiting later? Similar shows still playing then: ${altLinks}.` : ""}</p><p class="muted" style="margin:6px 0 0;font-size:14px">See every <a href="/${citySlug}/${CLOSING_SOON_SLUG}/">${esc(AREA[citySlug])} show closing soon</a>.</p></div>`
    : gone && alts.length
    ? `<div class="card closing" id="closing" style="border-color:#c2410c;background:#fff4ec"><p style="margin:0"><b>${show.closed || show.limitedRun ? "This show has closed." : "Looking for something else?"}</b> Similar shows playing now: ${altLinks}.</p></div>`
    : "";

  // Steps, lifts and step-free seats at this theatre (30 Dec 2026): only when the guide's own venue is in lib/theatre-access.js.
  const seats = theatreFor(show.venue, citySlug);
  const seatsLink = seats ? `<br><a href="/${citySlug}/${STEP_FREE_SLUG}/#${seats.id}">${citySlug === "london" ? "Stairs, lifts" : "Stairs, elevators"} and step-free seats here</a>` : "";
  const mapQ = encodeURIComponent([String(venue).replace(/\s*·\s*Off-Broadway$/, ""), address || c.tm.city].filter(Boolean).join(", "));
  // One line above the ticket box answers "how long is <show>?" (5 Dec 2026), so a visitor who came
  // from that search sees the answer at once; a single line keeps the ticket box on the first screen.
  const rtAnswer = rtText && show.parts !== 2 ? `<p class="rt-answer" style="margin:0 0 10px;font-size:16px"><b>How long is <span translate="no">${esc(show.title)}</span>?</b> ${esc(rtText[0].toUpperCase() + rtText.slice(1))}.</p>` : "";
  // Hotels near this theatre (1 Jan 2027, Yuval's choice): one box under the tickets, never above them, and
  // none for a show that has closed. The guide's own theatre name: the live listings often only say "New York".
  const hotels = gone ? "" : hotelPage(citySlug, show.venue);
  const hotelLine = hotels ? `<p class="stay-line" id="hotels"><span class="stay-icon" aria-hidden="true">${STAY_ICON}</span><span><a href="${esc(goPath(hotels, `hotelshow-${show.id}`))}" target="_blank" rel="noopener nofollow sponsored">Hotels near this theatre ↗</a> <span class="muted">on <span translate="no">${HOTEL_NAME}</span> · affiliate link</span></span></p>` : "";
  const body = `${rtAnswer}${gone ? closingHtml : ""}${nextBox}${hasBox ? hotelLine : ""}${gone ? "" : closingHtml}
<div class="card">
<div class="pills">${pills.map(p => `<span class="pill">${esc(p)}</span>`).join("")}</div>
<p style="font-size:17px;margin:6px 0">${esc(show.blurb)}</p>${glance ? `<p class="glance" style="margin:10px 0 0;padding:8px 12px;border-radius:10px;background:#eef3ef;color:#1f4b3f"><b>At a glance:</b> ${esc(glance)}</p>` : ""}${show.parts === 2 ? `<p class="muted" style="background:#fff2d9;border:1px solid #e5c681;border-radius:10px;padding:8px 12px;color:#73520b"><b>Two-part play.</b> ${esc((show.partsNote || "").replace(/^Two-part play\.\s*/, ""))}</p>` : ""}
${show.offBroadway ? `<p class="muted"><b>Off-Broadway show.</b> To add it to your plan, tick <b>Off-Broadway</b> on the planner's opening screen. Times can be missing for some Off-Broadway shows, so check with the theatre too.</p>` : ""}
${show.closed ? `<p><b>This production has closed${show.bookingUntil ? ` (final performance ${esc(fmtDate(show.bookingUntil))})` : ""}.</b> The planner shows what else is playing ${esc(c.area)} on your dates.</p>` : isPastBooking(show) ? `<p><b>${show.limitedRun ? "This limited run has ended." : "The booking period we have on file has passed."}</b> ${show.limitedRun ? "" : "The show may still be running: "}check live times in the planner for your dates.</p>` : show.status === "upcoming" && show.dates ? `<p class="muted">Coming soon · ${esc(show.dates)} · <a href="/${citySlug}/${COMING_SOON_SLUG}/">More new ${esc(AREA[citySlug])} shows</a></p>` : show.limitedRun && show.dates ? `<p class="muted">Limited run · ${esc(show.dates)}</p>` : ""}
<div class="cta">${dayKeys.length && bookable && !hasBox ? `<a class="btn tix" href="#dates"><span>Tickets: choose a\u00a0date\u00a0↓</span></a>` : ""}<a class="btn primary" href="${esc(plannerLink(citySlug, show))}"><span>Plan a trip around <span translate="no">${esc(show.title)}</span></span></a>${spBtn}${kindOf(show) === "musical" || show.listen ? `<a class="btn" href="https://open.spotify.com/search/${encodeURIComponent(show.listen || show.title)}" target="_blank" rel="noopener">${kindOf(show) === "musical" ? "Listen to the cast recording" : "Listen to the music"} ↗</a>` : ""}</div>
</div>${hasBox ? "" : hotelLine}
<h2>Matinee and evening times</h2>
${times}
${holidayHtml}
${faqHtml}
<h2>Theatre</h2>
<div class="card"><b translate="no">${esc(venue)}</b>${address ? `<br><span class="muted" translate="no">${esc(address)}</span>` : ""}<br><a href="https://www.google.com/maps/search/?api=1&query=${mapQ}" target="_blank" rel="noopener">Open in Google Maps ↗</a>${seatsLink}</div>
<h2>Seeing two shows in one day?</h2>
<p>With a matinee and an evening performance you can fit two shows into one day ${esc(c.area)}. The <a href="${esc(plannerLink(citySlug, show))}">trip planner</a> shows what else is playing on each date you're in town and warns you about clashes. See <a href="/${citySlug}/${TWO_SHOWS_SLUG}/">this week's ${esc(AREA[citySlug])} matinees with their finish times</a>, read <a href="/guides/two-shows-one-day/">how to see two shows in one day</a>, see <a href="/${citySlug}/matinees/">which ${esc(AREA[citySlug])} musicals have matinees on each day</a>, or compare the <a href="/${citySlug}/running-times/">running times of every ${esc(AREA[citySlug])} show</a>.</p>
${othersHtml}
<p class="note">${esc(fromSchedule ? DISCLAIMER.replace("Ticketmaster's listings", "ticket sellers' listings") : DISCLAIMER)}</p>${opts.check ? checkHtml(tm) : ""}`;

  // No price in the search snippet (Yuval, 21 Nov): it can't say where the price comes from.
  const { title, description } = showMeta({ show, c, venue, mats, eves, mins, now: opts.now, partial: fromSchedule });
  const canonical = `/${citySlug}/${show.id}/`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: show.title, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  for (const p of perfs.slice(0, 10)) {
    if (!p.dateTime) continue;
    jsonld.push({
      "@context": "https://schema.org", "@type": "TheaterEvent", name: show.title, startDate: p.dateTime,
      eventStatus: p.status === "cancelled" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode", description: show.blurb,
      location: { "@type": "PerformingArtsTheater", name: p.venue || show.venue, address: p.address || c.tm.city },
      ...(p.url ? { offers: { "@type": "Offer", url: p.url, availability: "https://schema.org/InStock" } } : {})
    });
  }
  return layout({ title, description, canonical, h1: show.title, lead: `${venue} · ${c.label}`, crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: show.title }], body, jsonld, properName: true, pin: pinButton(citySlug, show.id) });
}

// ---------- "Save to Pinterest" ----------
// 21 Dec 2026 (Yuval's yes): show pages and guides have a "Save to Pinterest" button. The site has no
// photos, so the picture Pinterest saves is drawn for the page by api/og.js, in Pinterest's 2:3 shape.
// It is served at /pin/<section>/<slug> because robots.txt keeps crawlers out of /api/.
// pinCard() gives the words on that picture; null for pages that have none, so the address can't be
// used to draw a picture with somebody else's words.
export function pinCard(section, slug) {
  if (section === "guides") {
    const g = GUIDES.find(x => x.slug === slug);
    return g ? { title: g.title, place: "Theatre trip guide", facts: ["London and New York"], page: `/guides/${g.slug}/`, text: `${g.title}. ${g.description}` } : null;
  }
  const c = Object.hasOwn(CITIES, section) ? CITIES[section] : null, show = c && findShow(section, slug);
  if (!show || show.closed || isPastBooking(show)) return null;
  const rt = show.parts === 2 ? "" : runtimeSentence(show.runtime);
  return {
    title: show.title, place: `${show.venue} · ${c.short}`,
    facts: [rt ? `Running time ${rt}` : "", "Matinee and evening times", rt ? "When the show ends" : ""].filter(Boolean),
    page: `/${section}/${show.id}/`,
    text: `${show.title} in ${c.short}: matinee and evening times${rt ? `, running time (${rt}) and when the show ends` : ""}. Free ${c.short} theatre trip planner.`
  };
}
// Sits at the top, beside the page's title: lower down Yuval could not find it (22 Dec 2026).
// Not on iPhone and iPad (30 Dec 2026): there the link opens Pinterest's app, which shows its own feed
// or the person's pins and no way to save the page. Same device check as static/ios-install.js. The
// script runs before the page is drawn, so the button never flashes up.
const PIN_NOT_ON_IOS = `<script>(function(){var u=navigator.userAgent,b=document.getElementById("pinSave");if(b&&(/iPhone|iPad|iPod/.test(u)||(/Macintosh/.test(u)&&navigator.maxTouchPoints>1)))b.remove()})();</script>`;
function pinButton(section, slug) {
  const card = pinCard(section, slug);
  if (!card) return "";
  const q = new URLSearchParams({ url: `${SITE}${card.page}?utm_source=pinterest-save`, media: `${SITE}/pin/${section}/${slug}`, description: card.text.slice(0, 480) });
  return `<a class="btn pin" id="pinSave" href="${esc(`https://www.pinterest.com/pin/create/button/?${q}`)}" target="_blank" rel="noopener nofollow">Save to Pinterest ↗</a>${PIN_NOT_ON_IOS}`;
}

// ---------- city hub ----------
// Christmas gift card (planner "Make it a gift", PR #116): from 15 Nov to 24 Dec the city and holiday
// pages point gift-givers to the guide that explains it.
export const GIFT_GUIDE_URL = "/guides/theatre-trip-gift/";
export function giftSeason(now = new Date()) {
  const m = now.getUTCMonth(), d = now.getUTCDate();
  return (m === 10 && d >= 15) || (m === 11 && d <= 24);
}
const giftLine = () => `<p class="giftline">🎁 <b>Giving a theatre trip for Christmas?</b> Plan it here, book the tickets from the ticket seller, and print a gift card to wrap. <a href="${GIFT_GUIDE_URL}">How it works</a></p>`;

export function renderCity(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = new Date(opts.now ?? Date.now());
  const shows = [...guide(citySlug)].sort((a, b) => a.title.localeCompare(b.title));
  const musicals = shows.filter(s => kindOf(s) === "musical");
  const running = musicals.filter(s => s.status !== "upcoming" && !isPastBooking(s) && !s.offBroadway);
  const upcoming = musicals.filter(s => s.status === "upcoming" && !isPastBooking(s) && !s.offBroadway);
  const offBway = musicals.filter(s => s.offBroadway && !isPastBooking(s));
  const extras = ["play", "spectacular", "family"].map(k => [k, shows.filter(s => kindOf(s) === k && !isPastBooking(s))]).filter(([, l]) => l.length);
  const cards = list => `<div class="grid">${list.map(g => `<div class="card"><h3 translate="no"><a href="/${citySlug}/${esc(g.id)}/">${esc(g.title)}</a></h3><div class="muted"><span translate="no">${esc(g.venue)}</span>${g.limitedRun && g.dates ? " · " + esc(g.dates) : ""}</div><div class="pills">${[AUD[g.audience], ...(g.vibes || []).map(v => VIBE[v])].filter(Boolean).map(p => `<span class="pill">${esc(p)}</span>`).join("")}</div><p>${esc(g.blurb)}</p></div>`).join("")}</div>`;
  const body = `
<p>Every musical in our ${esc(c.short)} guide, with a short description, the theatre and upcoming performance times${extras.length ? ", plus the big plays and spectaculars many visitors fit into the same trip" : ""}. Not sure what to pick? The planner's <a href="/#/helper">Help me choose</a> quiz suggests shows in about a minute.</p>
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} theatre trip</a><a class="btn" href="/${citySlug}/${WEEK_SLUG}/">This week's timetable</a><a class="btn" href="/${citySlug}/${WEEKEND_SLUG}/">This weekend</a><a class="btn" href="/${citySlug}/matinees/">${esc(AREA[citySlug])} matinees by day</a><a class="btn" href="/${citySlug}/running-times/">Running times</a><a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day</a><a class="btn" href="/${citySlug}/${NO_BREAK_SLUGS[citySlug]}/">No ${citySlug === "london" ? "interval" : "intermission"}</a><a class="btn" href="/${citySlug}/${CLOSING_SOON_SLUG}/">Closing soon</a><a class="btn" href="/${citySlug}/${COMING_SOON_SLUG}/">Coming soon</a><a class="btn" href="/${citySlug}/${KIDS_SLUG}/">Shows for kids</a><a class="btn" href="/${citySlug}/${STEP_FREE_SLUG}/">Stairs &amp; step-free seats</a>${monthPageMonths(now).map(m => `<a class="btn" href="/${citySlug}/${m.slug}/">${esc(AREA[citySlug])} in ${m.slug[0].toUpperCase() + m.slug.slice(1, m.slug.indexOf("-"))} ${m.year}</a>`).join("")}${MONDAY_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${MONDAY_SLUG}/">On Mondays</a>` : ""}${SUNDAY_EVENING_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${SUNDAY_EVENING_SLUG}/">Sunday evening</a>` : ""}${SUNDAY_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${SUNDAY_SLUG}/">On Sundays</a>` : ""}${(() => { const d = holidayDayUrls(now).find(x => x.citySlug === citySlug); return d ? `<a class="btn" href="${d.url}">Shows over ${christmasOver(citySlug, now) ? "New Year" : "Christmas &amp; New Year"}</a>` : ""; })()}${(() => { const w = christmasWeekUrls(now).find(x => x.citySlug === citySlug); return w ? `<a class="btn" href="${w.url}">${christmasOver(citySlug, now) ? "New Year" : "Christmas"} week, day by day</a>` : ""; })()}<a class="btn" href="/guides/">Read our guides</a></div>
${giftSeason(now) ? giftLine() : ""}
${newYearLinks(citySlug, now)}
${holidayWeekendLinks(citySlug, now)}
<h2>Now playing</h2>
${cards(running)}
${upcoming.length ? `<h2>Coming soon</h2><p class="muted">By opening date: <a href="/${citySlug}/${COMING_SOON_SLUG}/">new ${esc(AREA[citySlug])} shows coming soon</a>.</p>${cards(upcoming)}` : ""}
${extras.map(([k, l]) => `<h2>${esc(KINDS[k].plural)}</h2>${k === "play" ? `<p>Not musicals, but the plays visitors most often plan a day around. </p>` : ""}${cards(l)}`).join("")}
${offBway.length ? `<h2>Off-Broadway</h2><p>Smaller theatres away from the Broadway houses, often cheaper and more intimate. Tick <b>Off-Broadway</b> on the planner's opening screen to add them to your plan alongside the Broadway shows. Times can be missing for some of them, so check with the theatre too.</p>${cards(offBway)}` : ""}
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/`;
  return layout({
    title: `${c.hub}: what's on, times & theatres | Musical Trip Planner`,
    description: `All ${c.hub.toLowerCase()} in one place: short descriptions, theatres and upcoming performance times, plus a free planner for fitting a matinee and an evening show into each day.`,
    canonical, h1: `${c.hub}: what's on`, lead: `${running.length} musicals now playing${upcoming.length ? ` · ${upcoming.length} coming soon` : ""}${extras.length ? ` · ${extras.reduce((n, [, l]) => n + l.length, 0)} plays & spectaculars` : ""}`,
    crumbs: [{ name: c.hub }], body,
    jsonld: [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: canonical }]), { "@context": "https://schema.org", "@type": "ItemList", itemListElement: running.map((g, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${g.id}/`, name: g.title })) }]
  });
}

// ---------- matinees by day ----------
// data: output of loadSchedule() (lib/schedule-data.js): the planner's live schedule for 7 days.
export const AREA = { london: "West End", "new-york": "Broadway" };
export const longDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
export const GENERIC_VENUE = /^(london|broadway, new york|new york)$/i;
// Listing sites decorate names ("Disney's The Lion King", "Hamilton on Broadway", "Galileo the Musical").
export const cleanListingName = n => String(n || "").replace(/^disney'?s\s+/i, "").replace(/\s+on broadway$/i, "").replace(/[:\s-]+the musical$/i, "").trim();
export const matchListing = (citySlug, name) => entryForName(citySlug, name) || entryForName(citySlug, cleanListingName(name));

// Names the guide check ignores (plays, concerts, circus shows the listing sites file under
// "musicals"): never shown on the matinee grid. Same file and rules as lib/guide-check.js.
export function ignoredListingKeys(citySlug) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(process.cwd(), "data", "guide-ignore.json"), "utf8"));
    const today = new Date().toISOString().slice(0, 10);
    return new Set((j[CITIES[citySlug].data] || [])
      .filter(x => typeof x === "string" || (x && x.name && (!x.until || x.until >= today)))
      .map(x => key(typeof x === "string" ? x : x.name)).filter(Boolean));
  } catch { return new Set(); }
}

export function matineeWeek(citySlug, data) {
  const showInfo = new Map((data.shows || []).map(s => [s.name, s]));
  const ignored = ignoredListingKeys(citySlug);
  const dates = Object.keys(data.schedule || {}).sort();
  const playing = new Set();            // every show with any performance this week
  const byDay = new Map(WEEK.map(d => [d, { date: "", rows: [], plays: [] }]));
  for (const date of dates) {
    const day = byDay.get(weekday(date));
    if (!day || day.date) continue;     // 7-day window: one date per weekday
    day.date = date;
    const seen = new Map(), seenPlays = new Map();
    for (const [name, time] of data.schedule[date] || []) {
      const g = matchListing(citySlug, name);
      // Plays the guide knows get a table of their own (people search "broadway plays with matinees
      // this week"); they are not counted with the musicals.
      if (g && !g.offBroadway && kindOf(g) === "play") {
        if (!/^\d{2}:\d{2}$/.test(time) || !isMatinee(time)) continue;
        const row = seenPlays.get(g.id) || { key: g.id, title: g.title, id: g.id, venue: g.venue || "", mins: g.parts === 2 ? 0 : runtimeMinutes(g.runtime), times: [] };
        if (!row.times.includes(time)) row.times.push(time);
        seenPlays.set(g.id, row);
        continue;
      }
      // Off-Broadway shows are not on the Broadway grid (the footer says so); ignored names are not musicals.
      if (g ? (g.offBroadway || kindOf(g) !== "musical") : (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      const k = g ? g.id : key(name);
      playing.add(k);
      if (!/^\d{2}:\d{2}$/.test(time) || !isMatinee(time)) continue;
      const row = seen.get(k) || { key: k, title: g?.title || name, id: g?.id || "", venue: g?.venue || (GENERIC_VENUE.test(showInfo.get(name)?.venue || "") ? "" : showInfo.get(name)?.venue || ""), mins: runtimeMinutes(g?.runtime), times: [] };
      if (!row.times.includes(time)) row.times.push(time);
      seen.set(k, row);
    }
    const sorted = m => [...m.values()].map(r => ({ ...r, times: r.times.sort() }))
      .sort((a, b) => a.times[0].localeCompare(b.times[0]) || a.title.localeCompare(b.title));
    day.rows = sorted(seen);
    day.plays = sorted(seenPlays);
  }
  return { byDay, playing: playing.size, start: data.start, end: data.end, refreshedAt: data.refreshedAt };
}

// Weeks the matinee page can show besides the rolling "next 7 days": the next `n` Mondays (UTC).
// A short fixed list, so ?week= cannot be used to trigger unlimited live scrapes; api/pages.js
// redirects anything else to the main page.
export function matineeWeekOptions(now = new Date(), n = 8) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12));
  const first = ((8 - d.getUTCDay()) % 7) || 7;      // days until the next Monday, never today
  return Array.from({ length: n }, (_, i) => new Date(d.getTime() + (first + 7 * i) * 86400000).toISOString().slice(0, 10));
}
export const addIso = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
// Holiday weeks change the usual pattern (Friday matinees at Thanksgiving, extra ones at Christmas).
// For the dates start..end: the holiday's name and its named days that fall inside the range.
export function holidayInfo(citySlug, start, end) {
  const has = iso => iso >= start && iso <= end;
  const named = list => list.filter(([iso]) => has(iso)).map(([date, name]) => ({ date, name }));
  for (const y of [...new Set([Number(start.slice(0, 4)), Number(end.slice(0, 4))])]) {
    const nov1 = new Date(Date.UTC(y, 10, 1, 12)).getUTCDay();
    const thanksgiving = `${y}-11-${String(1 + ((4 - nov1 + 7) % 7) + 21).padStart(2, "0")}`;   // 4th Thursday of November
    if (citySlug === "new-york" && has(thanksgiving)) return { label: "Thanksgiving", year: y, days: named([[thanksgiving, "Thanksgiving Day"], [addIso(thanksgiving, 1), "the Friday after Thanksgiving"]]) };
    if (has(`${y}-12-25`)) return { label: "Christmas", year: y, days: named([[`${y}-12-24`, "Christmas Eve"], [`${y}-12-25`, "Christmas Day"], ...(citySlug === "london" ? [[`${y}-12-26`, "Boxing Day"]] : [])]) };
    if (has(`${y}-01-01`)) return { label: "New Year", year: y, days: named([[`${y - 1}-12-31`, "New Year's Eve"], [`${y}-01-01`, "New Year's Day"]]) };
  }
  return null;
}
export const holidayLabel = (citySlug, monday) => holidayInfo(citySlug, monday, addIso(monday, 6))?.label || "";
// Holiday weeks offered in the week picker right now: they are indexable pages of their own.
export function holidayWeekUrls(now = new Date()) {
  return Object.keys(CITIES).flatMap(citySlug => matineeWeekOptions(now).filter(w => holidayLabel(citySlug, w)).map(w => `/${citySlug}/matinees/?week=${w}`));
}

// opts.week: "" for the rolling next 7 days, or the Monday (YYYY-MM-DD) of a later week.
// opts.weeks: the Mondays offered in the week picker (matineeWeekOptions()).
export function renderMatinees(citySlug, data, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const area = AREA[citySlug];
  const wk = matineeWeek(citySlug, data);
  // In date order, starting today: the 7-day window rarely starts on a Monday, and Monday-first
  // put e.g. Thursday 12 Nov after Wednesday 18 Nov (and gave "between 18 November and 12 November").
  const days = WEEK.map(d => ({ name: d, ...wk.byDay.get(d) })).filter(d => d.date).sort((a, b) => a.date.localeCompare(b.date));
  const range = `${longDate(wk.start)} – ${longDate(wk.end)} ${wk.end.slice(0, 4)}`;
  const shortDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const shortRange = wk.start.slice(0, 7) === wk.end.slice(0, 7) ? `${Number(wk.start.slice(8))}–${shortDate(wk.end)}` : `${shortDate(wk.start)} – ${shortDate(wk.end)}`;
  const week = opts.week || "";
  const when = week ? `in the week of ${shortRange}` : "this week";
  const canonical = `/${citySlug}/matinees/`;
  const weekLabel = iso => { const e = addIso(iso, 6); return iso.slice(0, 7) === e.slice(0, 7) ? `${Number(iso.slice(8))}–${shortDate(e)}` : `${shortDate(iso)} – ${shortDate(e)}`; };
  const picker = (opts.weeks || []).length ? `<nav class="weeks" aria-label="Choose a week"><a href="${canonical}"${week ? "" : ' aria-current="page"'}>Next 7 days</a>${opts.weeks.map(w => {
    const h = holidayLabel(citySlug, w);
    return `<a href="${canonical}?week=${w}"${w === week ? ' aria-current="page"' : ""}>${esc(weekLabel(w))}${h ? `<small>${esc(h)}</small>` : ""}</a>`;
  }).join("")}</nav>
<p id="weekLoading" class="note" role="status" hidden>Loading that week… the first time can take a few seconds.</p>
<script>(function(){var n=document.querySelector('.weeks'),m=document.getElementById('weekLoading');if(!n)return;
n.addEventListener('click',function(e){var a=e.target.closest?e.target.closest('a'):null;if(!a||a.hasAttribute('aria-current')||e.metaKey||e.ctrlKey||e.shiftKey)return;n.classList.add('busy');a.classList.add('loading');if(m)m.hidden=false});
window.addEventListener('pageshow',function(){n.classList.remove('busy');var l=n.querySelector('.loading');if(l)l.classList.remove('loading');if(m)m.hidden=true})})();</script>` : "";
  const withMat = days.filter(d => d.rows.length);
  const busiest = [...withMat].sort((a, b) => b.rows.length - a.rows.length)[0];
  // Most common matinee start time across the week.
  const startCount = {};
  for (const d of days) for (const r of d.rows) for (const t of r.times) startCount[t] = (startCount[t] || 0) + 1;
  const starts = Object.entries(startCount).sort((a, b) => b[1] - a[1]);
  const totalMat = starts.reduce((s, [, n]) => s + n, 0);
  const anyShowWithMat = new Set(days.flatMap(d => d.rows.map(r => r.key))).size;

  // 13 Dec 2026 (UX review, batch A): the strip showed "Thu 11 · Fri 6", matinee counts that read as
  // dates. Each day now shows its real date, and the count says what it counts.
  const stripDate = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const strip = `<div class="daystrip">${days.map(d => `<a href="#${d.name.toLowerCase()}"${d.rows.length ? "" : ' class="none"'} aria-label="${esc(d.name)} ${esc(stripDate(d.date))}: ${d.rows.length} matinee${d.rows.length === 1 ? "" : "s"}"><b>${d.name.slice(0, 3)}</b><i>${esc(stripDate(d.date))}</i><span>${d.rows.length}</span><small>matinee${d.rows.length === 1 ? "" : "s"}</small></a>`).join("")}</div>`;
  // Holiday weeks: say what happens on the holiday itself before the usual facts.
  const holiday = wk.playing ? holidayInfo(citySlug, wk.start, wk.end) : null;
  const holidayDays = (holiday?.days || []).map(h => ({ ...h, day: days.find(d => d.date === h.date) })).filter(h => h.day);
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const holidayText = holidayDays.map(h => h.day.rows.length
    ? `${h.day.rows.length} musical${h.day.rows.length === 1 ? " has" : "s have"} a matinee on ${h.name} (${h.day.name} ${longDate(h.date)})`
    : `no musical matinees are listed on ${h.name} (${h.day.name} ${longDate(h.date)})`);
  const holidaySentence = holidayText.length ? `${cap(holidayText.join("; "))}.` : "";
  const facts = [
    holidaySentence ? `<b>${esc(holiday.label)} week:</b> ${esc(holidaySentence)} Evening performances are not counted here${(() => { const l = holidayDays.filter(x => HOLIDAY_SLUG_BY_NAME[x.name] && HOLIDAY_DAYS[HOLIDAY_SLUG_BY_NAME[x.name]].cities.includes(citySlug)); return l.length ? `; for every show including evenings, see ${andList(l.map(x => `<a href="/${citySlug}/${HOLIDAY_SLUG_BY_NAME[x.name]}/">${esc(x.name)}</a>`))}` : ""; })()}.` : "",
    busiest ? `<b>${esc(busiest.name)}</b> is the busiest matinee day: ${busiest.rows.length} of the ${wk.playing} musicals playing ${esc(when)} have a ${esc(busiest.name)} matinee.` : "",
    starts.length ? `The most common matinee start time is <b>${esc(clock(starts[0][0]))}</b> (${starts[0][1]} of ${totalMat} matinees)${starts[1] ? `, followed by ${esc(clock(starts[1][0]))}` : ""}.` : "",
    `${anyShowWithMat} of ${wk.playing} musicals have at least one matinee ${esc(when)}.`
  ].filter(Boolean);

  const sections = days.map(d => {
    const head = `<h2 id="${d.name.toLowerCase()}">${esc(d.name)} matinees <span class="muted" style="font:400 16px Inter,system-ui,sans-serif">· ${esc(longDate(d.date))}</span></h2>`;
    if (!d.rows.length) return `${head}<p class="muted">No musical matinees are listed on ${esc(d.name)} ${esc(longDate(d.date))}.</p>`;
    const rows = d.rows.map(r => `<tr><td translate="no">${r.id ? `<a href="/${citySlug}/${esc(r.id)}/">${esc(r.title)}</a>` : esc(r.title)}</td><td class="nw">${r.times.map(t => esc(clock(t))).join("<br>")}</td><td class="nw">${r.mins ? r.times.map(t => esc(clock(addMin(t, r.mins)))).join("<br>") : '<span class="muted">not published</span>'}</td><td class="venue" translate="no">${esc(r.venue)}</td></tr>`).join("");
    return `${head}<p>${d.rows.length} musical${d.rows.length === 1 ? "" : "s"} with a ${esc(d.name)} matinee.</p><div class="card"><table><thead><tr><th>Show</th><th>Starts</th><th>Ends about</th><th class="venue">Theatre</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join("\n");

  // Plays with a matinee, one table for the week: show, its matinee days and times, finish time.
  const playRows = new Map();
  for (const d of days) for (const r of d.plays || []) {
    const p = playRows.get(r.key) || playRows.set(r.key, { ...r, slots: [] }).get(r.key);
    for (const t of r.times) p.slots.push({ day: d.name, time: t });
  }
  const plays = [...playRows.values()].sort((a, b) => a.title.localeCompare(b.title));
  const slotList = p => p.slots.map(s => `${s.day.slice(0, 3)} ${clock(s.time)}`);
  // Times never break inside ("2:00 pm"); a finish-time line may break after the arrow, on a phone only (td.ends).
  const nb = t => t.replace(/ /g, "\u00a0");
  if (plays.length) facts.push(`${plays.length} play${plays.length === 1 ? " also has" : "s also have"} a matinee ${esc(when)}: see <a href="#plays">plays with a matinee</a>.`);
  const playsHtml = plays.length ? `<h2 id="plays">Plays with a matinee ${esc(when)}</h2>
<p>${plays.length} play${plays.length === 1 ? " has" : "s have"} at least one matinee ${esc(when)}. They are not counted in the musical totals above.</p>
<div class="card"><table><thead><tr><th>Play</th><th>Matinees</th><th>Ends about</th><th class="venue">Theatre</th></tr></thead><tbody>${plays.map(p => {
    const uniq = [...new Set(p.slots.map(s => s.time))].sort();
    return `<tr><td><a href="/${citySlug}/${esc(p.id)}/" translate="no">${esc(p.title)}</a></td><td class="nw">${slotList(p).map(esc).join("<br>")}</td><td class="ends">${p.mins ? uniq.map(t => esc(`${nb(clock(t))}\u00a0→ ${nb(clock(addMin(t, p.mins)))}`)).join("<br>") : '<span class="muted">not published</span>'}</td><td class="venue">${esc(p.venue)}</td></tr>`;
  }).join("")}</tbody></table></div>` : "";

  // Quick answers for "which <area> musicals have a <day> matinee" searches.
  const faq = withMat.map(d => {
    const names = d.rows.map(r => `${r.title} (${r.times.map(clock).join(", ")})`);
    const list = names.length > 15 ? `${names.slice(0, 15).join(", ")} and ${names.length - 15} more` : andList(names);
    return [`Which ${area} musicals have a matinee on ${d.name}?`, `For ${d.name} ${longDate(d.date)}: ${list}.`];
  });
  // Finish-time range from this week's matinees that have a known running time.
  const ends = days.flatMap(d => d.rows.flatMap(r => r.mins ? r.times.map(t => addMin(t, r.mins)) : [])).sort();
  const endText = ends.length >= 3 ? ` ${week ? "That week's" : "This week's"} matinees finish between about ${clock(ends[0])} and ${clock(ends[ends.length - 1])}, so most leave time for an evening show.` : "";
  // "weekend matinee broadway", "broadway musicals with weekday matinees": group the week the way people search it.
  const groupFaq = (label, names) => {
    const ds = withMat.filter(d => names.includes(d.name));
    if (!ds.length) return;
    const shows = new Map();
    for (const d of ds) for (const r of d.rows) (shows.get(r.title) || shows.set(r.title, []).get(r.title)).push(`${d.name.slice(0, 3)} ${r.times.map(clock).join(", ")}`);
    const list = [...shows].map(([t, slots]) => `${t} (${slots.join("; ")})`);
    const shown = list.length > 15 ? `${list.slice(0, 15).join(", ")} and ${list.length - 15} more` : andList(list);
    faq.push([`Which ${area} musicals have ${label} matinees ${when}?`, `${shows.size} musical${shows.size === 1 ? " has" : "s have"} a ${label} matinee ${ds.length === 1 ? `on ${ds[0].name} ${longDate(ds[0].date)}` : `between ${longDate(ds[0].date)} and ${longDate(ds[ds.length - 1].date)}`}: ${shown}.`]);
  };
  groupFaq("weekend", ["Saturday", "Sunday"]);
  groupFaq("weekday", ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
  for (const h of holidayDays) {
    const names = h.day.rows.map(r => `${r.title} (${r.times.map(clock).join(", ")})`);
    const list = names.length > 15 ? `${names.slice(0, 15).join(", ")} and ${names.length - 15} more` : andList(names);
    const dayText = `${h.day.name} ${longDate(h.date)} ${h.date.slice(0, 4)}`;
    faq.unshift([`Which ${area} musicals have a matinee on ${h.name.replace(/^the /, "")} ${h.date.slice(0, 4)}?`, names.length
      ? `On ${h.name}, ${dayText}: ${list}.`
      : `No ${area} musical lists a matinee on ${h.name}, ${dayText}. This page shows performances starting before 5 pm, so check the planner for evening performances.`]);
  }
  if (plays.length) {
    const list = plays.map(p => `${p.title} (${slotList(p).join("; ")})`);
    faq.push([`Which ${area} plays have matinees ${when}?`, `${andList(list.length > 15 ? [...list.slice(0, 15), `${list.length - 15} more`] : list)}.`]);
  }
  if (starts.length) faq.push([`What time do ${area} matinees start?`, `Most ${area} matinees start at ${clock(starts[0][0])}${starts[1] ? `; others start at ${starts.slice(1, 4).map(([t]) => clock(t)).join(", ")}` : ""}.${endText}`]);
  const faqHtml = faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : "";

  const updated = new Date(wk.refreshedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const body = `
<p>Which ${esc(area)} musicals have a matinee on each day of the week, with start times and roughly when each show finishes. A matinee here is any performance starting before 5 pm. This page covers <b>${esc(range)}</b> and updates automatically from the same live listings the planner uses.${week ? " Schedules this far ahead can still change, and holiday weeks often differ from a normal week." : ""}</p>
${picker}
${wk.playing ? "" : `<p class="note">No performances are listed for these dates yet. Try an earlier week.</p>`}
${strip}
${facts.length ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${f}</li>`).join("")}</ul></div>` : ""}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan a matinee and an evening show</a><a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day: finish times</a><a class="btn" href="/${citySlug}/${WEEKEND_SLUG}/">${esc(area)} shows this weekend</a><a class="btn" href="/guides/two-shows-one-day/">How to see two shows in one day</a></div>
${newYearLinks(citySlug, opts.now ?? Date.now())}
${holidayWeekendLinks(citySlug, opts.now ?? Date.now())}
${sections}
${playsHtml}
${faqHtml}
<p class="note">Times last checked ${esc(updated)}. They come from public listings and can change, so always confirm with the theatre or ticket seller before booking. Finish times add each show's published running time to the start time.${citySlug === "new-york" ? " Broadway shows only; Off-Broadway shows are on their own pages." : ""} The day-by-day tables list musicals; plays have their own table${plays.length ? "" : " when any has a matinee"}, and every show is in the <a href="/${citySlug}/">${esc(AREA[citySlug])} guide</a>. Musical Trip Planner is a free planning tool, not a ticket seller.</p>`;

  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Matinees by day", href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  const dayCounts = withMat.map(d => `${d.name} ${d.rows.length}`).join(", ");
  // A holiday week (?week= with Thanksgiving, Christmas or New Year in it) is a page of its own:
  // people search "Broadway Thanksgiving week matinees", and the week's pattern is not the usual one.
  // It is indexable with its own address, title and description. Other later weeks stay noindex and
  // keep the main page as canonical, so they don't compete with it.
  const holidayPage = !!(week && holiday);
  const year = wk.end.slice(0, 4);
  return layout({
    // The searches the main page gets are "<area> matinees this week", "weekend matinee", "weekday matinees":
    // say "this week" with the actual dates, and lead the description with the per-day counts.
    title: holidayPage ? `${area} Matinees ${holiday.label} Week ${holiday.year} (${shortRange}): Musicals by Day, Start & Finish Times`
      : week ? `${area} Matinees, Week of ${shortRange} ${year}: Musicals by Day, Start & Finish Times`
      // 14 Dec 2026: /new-york/matinees/ had 7,502 impressions at position 8.3 but 0.7% clicks; the
      // title now gives the answer (how many musicals have a matinee, and on which day most do).
      : anyShowWithMat && busiest ? `${area} Matinees This Week (${shortRange}): ${anyShowWithMat} Musicals, Most on ${busiest.name}s`
      : `${area} Matinees This Week (${shortRange}): Musicals by Day, Start & Finish Times`,
    noindex: !!week && !holidayPage,
    description: (holidayPage
      ? `${area} musical matinees in ${holiday.label} week, ${range}. ${holidaySentence}${dayCounts ? ` Musicals with a matinee: ${dayCounts}.` : ""} Start and finish times, updated from live listings.`
      : `${area} musical matinees ${week ? `for the week of ${range}` : `this week (${range})`}, day by day with start and finish times.${dayCounts ? ` Musicals with a matinee: ${dayCounts}.` : ""} ${plays.length ? `Plus ${plays.length} play${plays.length === 1 ? "" : "s"}. ` : ""}Weekday and weekend, updated from live listings.`).slice(0, 300),
    canonical: holidayPage ? `${canonical}?week=${week}` : canonical,
    h1: holidayPage ? `${area} matinees in ${holiday.label} week` : `${area} matinees by day`, lead: `Which musicals have a matinee on each day · ${range}`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Matinees by day" }], body, jsonld
  });
}

// ---------- running times ----------
// "How long is <show>?" was the biggest new search pattern in the 30 Nov 2026 Search Console report
// (Slam Frank, SIX, The Outsiders, Other Desert Cities, Wicked, Inter Alia, MJ, Much Ado About
// Nothing, Cursed Child…: positions 5–11, about 1,100 impressions, no clicks). One page per city
// lists every show's published running time, shortest first, and links each show page, which
// answers the comparison questions ("which shows are under 2 hours / have no interval?") and points
// each "how long" search to the show page with its matinee and finish times.
export const RUNNING_TIMES_SLUG = "running-times";
// Start times per guide show in one stored week of the planner's schedule (Phrase Scout, 5 Dec 2026:
// "what time do Broadway shows start", "shows that start at 8pm"; the cheap first test is a column on
// the running-times pages). { "<show id>": { eve: "19:30", eveAll: ["19:30", "20:00"], mat: ["14:30"] } }:
// eve is the show's most frequent evening start that week (the earlier one on a tie), eveAll every
// evening start, mat every matinee start (before 17:00).
export function weekStarts(citySlug, data) {
  const seen = new Map();
  for (const list of Object.values((data && data.schedule) || {})) {
    for (const e of list || []) {
      const time = e && e[1];
      if (!/^\d{2}:\d{2}$/.test(String(time))) continue;
      const g = matchListing(citySlug, e[0]);
      if (!g) continue;
      const s = seen.get(g.id) || { eve: new Map(), mat: new Set() };
      if (isMatinee(time)) s.mat.add(time); else s.eve.set(time, (s.eve.get(time) || 0) + 1);
      seen.set(g.id, s);
    }
  }
  const out = {};
  for (const [id, s] of seen) {
    const eveAll = [...s.eve.keys()].sort();
    const eve = eveAll.length ? [...s.eve].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0] : "";
    out[id] = { eve, eveAll, mat: [...s.mat].sort() };
  }
  return out;
}

export function renderRunningTimes(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const area = AREA[citySlug];
  const word = citySlug === "london" ? "interval" : "intermission";
  const live = guide(citySlug).filter(g => !g.closed && !isPastBooking(g));
  const rows = live.filter(g => g.parts !== 2 && runtimeMinutes(g.runtime))
    .map(g => ({ g, mins: runtimeMinutes(g.runtime), b: breakInfo(g.runtime) }))
    .sort((a, b) => a.mins - b.mins || a.g.title.localeCompare(b.g.title));
  const twoPart = live.filter(g => g.parts === 2);
  const unknown = live.filter(g => g.parts !== 2 && !runtimeMinutes(g.runtime)).sort((a, b) => a.title.localeCompare(b.title));
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : "", g.status === "upcoming" ? "coming soon" : ""].filter(Boolean).join(" · ");
  const breakText = b => !b ? "" : b.count === 0 ? `No ${b.word}` : `${b.count} ${b.word}${b.count === 1 ? "" : "s"}`;
  const dur = m => durationText(m);
  const named = list => andList(list.map(r => `${r.g.title} (${durText(r.mins)})`));
  // Typical musical: the median running time of the musicals (not plays or spectaculars).
  const mus = rows.filter(r => kindOf(r.g) === "musical").map(r => r.mins).sort((a, b) => a - b);
  const median = mus.length ? mus[Math.floor((mus.length - 1) / 2)] : 0;
  const musBreak = rows.filter(r => kindOf(r.g) === "musical" && r.b && r.b.count === 1).length;
  const under2 = rows.filter(r => r.mins < 120);
  const noBreak = rows.filter(r => r.b && r.b.count === 0);
  const longest = rows.length ? rows.filter(r => r.mins === rows[rows.length - 1].mins) : [];
  const shortest = rows.length ? rows.filter(r => r.mins === rows[0].mins) : [];
  // Start times from this week's stored schedule (opts.week); without it the page has no start column.
  const starts = opts.week && opts.week.schedule ? weekStarts(citySlug, opts.week) : null;
  const startOf = g => (starts && starts[g.id]) || null;
  const byEve = new Map();
  if (starts) for (const r of rows) { const s = startOf(r.g); if (s && s.eve) byEve.set(s.eve, [...(byEve.get(s.eve) || []), r.g.title]); }
  const eveTimes = [...byEve].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const matCount = new Map();
  if (starts) for (const r of rows) for (const t of (startOf(r.g) || { mat: [] }).mat) matCount.set(t, (matCount.get(t) || 0) + 1);
  const mainMat = [...matCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const weekOf = starts && opts.week.start ? new Date(opts.week.start + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const startText = g => {
    const s = startOf(g);
    if (!s) return "";
    const eve = s.eveAll.length ? `Evenings ${[s.eve, ...s.eveAll.filter(t => t !== s.eve)].map(clock).join(" or ")}` : "";
    const mat = s.mat.length ? `Matinees ${s.mat.map(clock).join(" or ")}` : "";
    return [eve, mat].filter(Boolean).join(" · ");
  };
  // 18 Dec 2026 (Phrase Scout, 15 Dec: "what time do broadway shows end / west end shows finish"):
  // when the show's usual evening and matinee performances end, from start time + running time.
  const endsOf = r => {
    const s = startOf(r.g);
    if (!s) return null;
    return { eve: s.eve ? addMin(s.eve, r.mins) : "", mat: s.mat.length ? addMin(s.mat[0], r.mins) : "" };
  };
  const endText = r => {
    const e = endsOf(r);
    if (!e) return "";
    return [e.eve ? `Evening about ${clock(e.eve)}` : "", e.mat ? `Matinee about ${clock(e.mat)}` : ""].filter(Boolean).join(" · ");
  };
  // Evening finishes, earliest first (a finish after midnight counts as late, not early).
  const lateKey = t => (t < "05:00" ? "24" + t.slice(2) : t);
  const eveEnds = starts ? rows.map(r => ({ r, end: (endsOf(r) || {}).eve })).filter(x => x.end).sort((a, b) => lateKey(a.end).localeCompare(lateKey(b.end)) || a.r.g.title.localeCompare(b.r.g.title)) : [];
  const matEnds = starts ? rows.map(r => ({ r, end: (endsOf(r) || {}).mat })).filter(x => x.end).sort((a, b) => a.end.localeCompare(b.end) || a.r.g.title.localeCompare(b.r.g.title)) : [];
  const midEnd = list => list.length ? list[Math.floor((list.length - 1) / 2)].end : "";

  const faq = [];
  if (median) faq.push([`How long are ${area} musicals?`, `A typical ${area} musical runs about ${dur(median)}${musBreak * 2 > mus.length ? `, including one ${word}` : ""}. Of the ${rows.length} shows on this page, running times range from ${dur(rows[0].mins)} (${andList(shortest.map(r => r.g.title))}) to ${dur(rows[rows.length - 1].mins)} (${andList(longest.map(r => r.g.title))}).`]);
  if (under2.length) faq.push([`Which ${area} shows are under 2 hours?`, `${under2.length} show${under2.length === 1 ? " runs" : "s run"} under two hours: ${named(under2)}.`]);
  if (noBreak.length) faq.push([`Which ${area} shows have no ${word}?`, `${noBreak.length} show${noBreak.length === 1 ? " plays" : "s play"} straight through with no ${word}: ${named(noBreak)}.`]);
  if (longest.length) faq.push([`What is the longest ${area} show?`, `${andList(longest.map(r => r.g.title))}, at ${dur(longest[0].mins)}${longest[0].b && longest[0].b.count ? ` including ${longest[0].b.count === 1 ? "one" : longest[0].b.count} ${word}${longest[0].b.count === 1 ? "" : "s"}` : ""}.${twoPart.length ? ` ${andList(twoPart.map(g => g.title))} is longer still: it is a two-part play, seen as two separate performances.` : ""}`]);
  if (eveTimes.length) {
    const counted = eveTimes.map(([time, names]) => `${clock(time)} (${names.length} show${names.length === 1 ? "" : "s"})`);
    faq.push([`What time do ${area} shows start?`, `Most ${area} evening performances start at ${clock(eveTimes[0][0])}: ${eveTimes[0][1].length} of the ${[...byEve.values()].flat().length} shows playing in the week of ${weekOf}.${eveTimes.length > 1 ? ` The others start at ${andList(counted.slice(1))}.` : ""}${mainMat ? ` Matinees most often start at ${clock(mainMat[0])}.` : ""} The table below gives each show's own start times.`]);
    for (const [time, names] of eveTimes.slice(1, 4)) {
      faq.push([`Which ${area} shows start at ${clock(time).replace(":00 ", " ")}?`, `In the week of ${weekOf}, ${andList(names.slice(0, 15))}${names.length > 15 ? ` and ${names.length - 15} more` : ""} ${names.length === 1 ? "starts its" : "start their"} evening performance at ${clock(time)}. Days can differ, so check your date on the show page.`]);
    }
  }
  if (eveEnds.length > 1) {
    const first = eveEnds.filter(x => x.end === eveEnds[0].end), last = eveEnds.filter(x => x.end === eveEnds[eveEnds.length - 1].end);
    faq.push([`What time do ${area} shows end?`, `Most ${area} evening performances end between about ${clock(eveEnds[Math.floor(eveEnds.length / 4)].end)} and ${clock(eveEnds[Math.floor((eveEnds.length * 3) / 4)].end)}; the middle of the ${eveEnds.length} shows playing in the week of ${weekOf} ends about ${clock(midEnd(eveEnds))}. The earliest finish is ${andList(first.map(x => x.r.g.title))} (about ${clock(first[0].end)}) and the latest ${andList(last.map(x => x.r.g.title))} (about ${clock(last[0].end)}). The table gives each show's own finish time.`]);
  }
  if (matEnds.length > 1) {
    faq.push([`What time do ${area} matinees finish?`, `Most ${area} matinees end between about ${clock(matEnds[Math.floor(matEnds.length / 4)].end)} and ${clock(matEnds[Math.floor((matEnds.length * 3) / 4)].end)} (week of ${weekOf}). The earliest finish is ${matEnds[0].r.g.title} (about ${clock(matEnds[0].end)}), the latest ${matEnds[matEnds.length - 1].r.g.title} (about ${clock(matEnds[matEnds.length - 1].end)}).`]);
  }
  faq.push([`How do I work out what time a show finishes?`, `Add the running time to the start time, then allow a few extra minutes for applause and a late start. Each show page does this for you: it lists the upcoming matinee and evening times with the time each performance ends.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;

  const table = `<div class="card"><table><thead><tr><th>Show</th><th>Running time</th><th>${esc(word[0].toUpperCase() + word.slice(1))}</th>${starts ? "<th>Starts at</th><th>Ends about</th>" : ""}<th class="venue">Type</th></tr></thead><tbody>${rows.map(r =>
    `<tr><td>${link(r.g)}</td><td class="nw">${esc(durText(r.mins))}</td><td>${esc(breakText(r.b)) || '<span class="muted">not published</span>'}</td>${starts ? `<td>${esc(startText(r.g)) || '<span class="muted">not playing this week</span>'}</td><td>${esc(endText(r))}</td>` : ""}<td class="venue">${esc(kindText(r.g))}</td></tr>`).join("")}</tbody></table></div>`;
  const facts = [
    median ? `A typical ${esc(area)} musical runs about <b>${esc(dur(median))}</b>${musBreak * 2 > mus.length ? ` including one ${word}` : ""}.` : "",
    under2.length ? `<b>${under2.length}</b> show${under2.length === 1 ? " runs" : "s run"} under two hours.` : "",
    noBreak.length ? `<b>${noBreak.length}</b> show${noBreak.length === 1 ? " has" : "s have"} no ${word}.` : "",
    eveTimes.length ? `Most evening shows start at <b>${esc(clock(eveTimes[0][0]))}</b>${mainMat ? `; most matinees at <b>${esc(clock(mainMat[0]))}</b>` : ""}.` : "",
    eveEnds.length > 1 ? `A typical evening show ends about <b>${esc(clock(midEnd(eveEnds)))}</b>${matEnds.length > 1 ? `; a typical matinee about <b>${esc(clock(midEnd(matEnds)))}</b>` : ""}.` : ""
  ].filter(Boolean);
  const body = `
<p>The running time of every show in our ${esc(c.short)} guide, shortest first. Times include the ${word} and come from the published running times; on the night a show can run a few minutes longer.${starts ? ` Start times are this week's (from ${esc(weekOf)}); a few shows change them on some days or in holiday weeks.` : ""} Tap a show for its upcoming matinee and evening times and the time each performance ends.</p>
${facts.length ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${f}</li>`).join("")}</ul></div>` : ""}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan a matinee and an evening show</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/${NO_BREAK_SLUGS[citySlug]}/">Shows with no ${word}</a><a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day</a></div>
${newYearLinks(citySlug, opts.now ?? Date.now())}
<h2>Running times, shortest first${starts ? ", with start and end times" : ""}</h2>
${table}
${twoPart.length ? `<h2>Two-part plays</h2><div class="card">${twoPart.map(g => `<p>${link(g)}: ${esc(g.runtime || "two separate performances")}. ${esc(String(g.partsNote || "").replace(/^Two-part play\.\s*/, ""))}</p>`).join("")}</div>` : ""}
${unknown.length ? `<h2>Running time not published yet</h2><p>${andList(unknown.map(link))}. We add the running time when the production announces it.</p>` : ""}
<h2>Seeing two shows in one day?</h2>
<p>A long matinee leaves less time before an evening show. Read <a href="/guides/two-shows-one-day/">how to see two shows in one day</a>, or let the <a href="${esc(plannerLink(citySlug))}">planner</a> show what plays on each date you're in town, with finish times.</p>
<p>London and New York side by side: <a href="${COMPARE_URL}">which city's shows finish earlier, and which nights are quiet</a>.</p>
${faqHtml}
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${RUNNING_TIMES_SLUG}/`;
  const month = new Date(opts.now ?? Date.now()).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = [`Running time of every ${area} show, shortest first${median ? `. A typical musical runs ${durText(median)}` : ""}.`,
    under2.length ? `${under2.length} shows under 2 hours.` : "", noBreak.length ? `${noBreak.length} with no ${word}.` : "",
    eveTimes.length ? `Most start at ${clock(eveTimes[0][0])}.` : "",
    eveEnds.length > 1 ? `Evening shows end about ${clock(midEnd(eveEnds))}.` : "",
    "Each show links to its matinee and finish times."].filter(Boolean).join(" ");
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Running times", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    { "@context": "https://schema.org", "@type": "ItemList", itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${r.g.id}/`, name: r.g.title })) }];
  return layout({
    title: `How Long Are ${area} Shows? Running Times & End Times (${month})`,
    description: description.slice(0, 300), canonical,
    h1: `${area} running times`, lead: `How long every ${area} show is, shortest first · ${rows.length} shows`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Running times" }], body, jsonld
  });
}

// ---------- New Year links (10 Dec 2026) ----------
// Yuval's choice on 10 Dec 2026 ("more links to the New Year pages before 31 Dec"): the pages that
// get the most visitors from Google link the New Year's Eve and New Year's Day pages while those days
// are listed (holidayDayUrls), so Google finds and weighs them before the night. Empty out of season.
export function newYearLinks(citySlug, now = new Date()) {
  const days = holidayDayUrls(new Date(now)).filter(d => d.citySlug === citySlug && (d.slug === "new-years-eve" || d.slug === "new-years-day"));
  if (!days.length) return "";
  const links = days.map(d => `<a href="${d.url}">${esc(HOLIDAY_DAYS[d.slug].name)}</a>`);
  return `<p class="ny-links card" style="background:#fff8e6;border-color:#e5c681">Here over New Year? See which ${esc(AREA[citySlug])} shows play on ${andList(links)}, with finish times${citySlug === "london" && days.some(d => d.slug === "new-years-eve") ? " and how to get home on New Year's Eve" : ""}.</p>`;
}

// ---------- shows with no interval, and two shows in one day (10 Dec 2026) ----------
// Phrase Scout, 8 Dec 2026: "broadway shows with no intermission" / "short broadway shows" (the
// results were mostly old lists) and "see two broadway shows in one day" (one dedicated article).
// Yuval chose both on 10 Dec 2026. One page of each per city:
//   /new-york/no-intermission/ and /london/no-interval/: every current show that plays straight
//     through, shortest first, with this week's start times and when each ends; then the shows under
//     two hours that do have a break. From the show guide's running times.
//   /new-york/two-shows-one-day/ and /london/two-shows-one-day/: this week's matinees, day by day,
//     with when each ends and how many evening shows still start at least an hour later. From the
//     stored schedule the planner uses.
export const NO_BREAK_SLUGS = { london: "no-interval", "new-york": "no-intermission" };
export const TWO_SHOWS_SLUG = "two-shows-one-day";
// The gap the two-shows page counts as enough between a matinee's end and an evening's start.
const TWO_SHOWS_GAP = 60;

export function renderNoBreak(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const area = AREA[citySlug];
  const word = citySlug === "london" ? "interval" : "intermission";
  const Word = word[0].toUpperCase() + word.slice(1);
  const live = guide(citySlug).filter(g => !g.closed && !isPastBooking(g) && g.parts !== 2 && runtimeMinutes(g.runtime))
    .map(g => ({ g, mins: runtimeMinutes(g.runtime), b: breakInfo(g.runtime) }))
    .sort((a, b) => a.mins - b.mins || a.g.title.localeCompare(b.g.title));
  const rows = live.filter(r => r.b && r.b.count === 0);
  const shortWithBreak = live.filter(r => r.mins < 120 && r.b && r.b.count > 0);
  const starts = opts.week && opts.week.schedule ? weekStarts(citySlug, opts.week) : null;
  const weekOf = starts && opts.week.start ? new Date(opts.week.start + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : "", g.status === "upcoming" ? "coming soon" : ""].filter(Boolean).join(" · ");
  const timesText = r => {
    const s = starts && starts[r.g.id];
    if (!s) return "";
    const all = [...s.mat, ...s.eveAll];
    return all.map(t => `${clock(t)} (ends about ${clock(addMin(t, r.mins))})`).join(", ");
  };
  const table = list => `<div class="card"><table><thead><tr><th>Show</th><th>Running time</th>${starts ? "<th>This week: starts (ends about)</th>" : ""}<th class="venue">Type</th></tr></thead><tbody>${list.map(r =>
    `<tr><td>${link(r.g)}</td><td class="nw">${esc(durText(r.mins))}</td>${starts ? `<td>${esc(timesText(r)) || '<span class="muted">not playing this week</span>'}</td>` : ""}<td class="venue">${esc(kindText(r.g))}</td></tr>`).join("")}</tbody></table></div>`;
  const named = list => andList(list.map(r => `${r.g.title} (${durText(r.mins)})`));
  const musicals = rows.filter(r => kindOf(r.g) === "musical");
  const faq = [];
  if (rows.length) {
    faq.push([`Which ${area} shows have no ${word}?`, `${rows.length} current show${rows.length === 1 ? " plays" : "s play"} straight through with no ${word}: ${named(rows)}.`]);
    if (musicals.length && musicals.length < rows.length) faq.push([`Which ${area} musicals have no ${word}?`, `${andList(musicals.map(r => r.g.title))}. The others on this page are plays or other shows.`]);
    faq.push([`What is the shortest ${area} show?`, `${andList(rows.filter(r => r.mins === rows[0].mins).map(r => r.g.title))}, at ${durationText(rows[0].mins)} with no ${word}.`]);
  }
  if (shortWithBreak.length) faq.push([`Which short ${area} shows have an ${word}?`, `These run under two hours including one ${word}: ${named(shortWithBreak)}.`]);
  faq.push([`Is a show with no ${word} good before or after another show?`, `Often, yes. A short show finishes earlier, which leaves more time between a matinee and an evening performance, or gets you home earlier after an evening one. Each show page lists its upcoming times and when each performance ends.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const body = `
<p>Every show in our ${esc(c.short)} guide that plays straight through, with no ${word}, shortest first. Times come from the published running times; on the night a show can run a few minutes longer.${starts ? ` Start times are this week's (from ${esc(weekOf)}), with roughly when each performance ends.` : ""} Tap a show for its tickets and other dates.</p>
${rows.length ? `<div class="card"><ul style="margin:0;padding-left:20px"><li><b>${rows.length}</b> show${rows.length === 1 ? " has" : "s have"} no ${word}.</li><li>The shortest runs <b>${esc(durationText(rows[0].mins))}</b>.</li>${shortWithBreak.length ? `<li><b>${shortWithBreak.length}</b> more run${shortWithBreak.length === 1 ? "s" : ""} under two hours with one ${word}.</li>` : ""}</ul></div>` : ""}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} theatre trip</a><a class="btn" href="/${citySlug}/${RUNNING_TIMES_SLUG}/">All running times</a><a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day</a></div>
${newYearLinks(citySlug, opts.now ?? Date.now())}
${rows.length ? `<h2>${esc(area)} shows with no ${word}</h2>${table(rows)}` : `<div class="card"><p>No current ${esc(area)} show in our guide plays without an ${word}. See the <a href="/${citySlug}/${RUNNING_TIMES_SLUG}/">running times of every show</a>.</p></div>`}
${shortWithBreak.length ? `<h2>Also short: under 2 hours with an ${word}</h2>${table(shortWithBreak)}` : ""}
${faqHtml}
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${NO_BREAK_SLUGS[citySlug]}/`;
  const month = new Date(opts.now ?? Date.now()).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = rows.length
    ? `${rows.length} ${area} shows with no ${word}, shortest first: ${rows.slice(0, 4).map(r => `${r.g.title} (${durText(r.mins)})`).join(", ")}${rows.length > 4 ? "…" : "."} With start times and when each ends.`
    : `Which ${area} shows have no ${word}, and the shortest shows in the ${area}.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: `No ${word}`, href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  if (rows.length) jsonld.push({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${r.g.id}/`, name: r.g.title })) });
  return layout({
    title: `${area} Shows With No ${Word}: Every Short Show (${month})`,
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: `${area} shows with no ${word}`, lead: `${rows.length} show${rows.length === 1 ? "" : "s"} that play straight through, shortest first`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: `No ${word}` }], body, jsonld, noindex: !rows.length
  });
}

// ---------- shows for kids and families (18 Dec 2026) ----------
// Yuval's yes to the bigger Google push (18 Dec 2026): "with kids" is one of the frequent searches
// the site had no page for ("broadway shows for kids", "west end shows for families"). One page
// per city lists every current show the guide marks as good for families ("audience": "family"),
// shortest first, with its interval and this week's matinees with finish times, then the shows the
// guide marks teens and up. Age guidance is each production's own, so the page sends readers there.
export const KIDS_SLUG = "shows-for-kids";
export function renderKidsShows(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const area = AREA[citySlug];
  const word = citySlug === "london" ? "interval" : "intermission";
  const Word = word[0].toUpperCase() + word.slice(1);
  const live = guide(citySlug).filter(g => !g.closed && !isPastBooking(g));
  const rows = live.filter(g => g.audience === "family")
    .map(g => ({ g, mins: g.parts === 2 ? 0 : runtimeMinutes(g.runtime), b: breakInfo(g.runtime) }))
    .sort((a, b) => (a.mins || 9999) - (b.mins || 9999) || a.g.title.localeCompare(b.g.title));
  const teens = live.filter(g => g.audience === "teens").sort((a, b) => a.title.localeCompare(b.title));
  const starts = opts.week && opts.week.schedule ? weekStarts(citySlug, opts.week) : null;
  const weekOf = starts && opts.week.start ? new Date(opts.week.start + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }) : "";
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : "", g.status === "upcoming" ? "coming soon" : ""].filter(Boolean).join(" · ");
  const breakText = b => !b ? "" : b.count === 0 ? `No ${word}` : `${b.count} ${word}${b.count === 1 ? "" : "s"}`;
  const matText = r => {
    const s = starts && starts[r.g.id];
    if (!s) return "";
    if (!s.mat.length) return "No matinee this week";
    return s.mat.map(t => `${clock(t)}${r.mins ? ` (ends about ${clock(addMin(t, r.mins))})` : ""}`).join(", ");
  };
  const timed = rows.filter(r => r.mins);
  const under2 = timed.filter(r => r.mins < 120);
  const noBreak = timed.filter(r => r.b && r.b.count === 0);
  const withMat = starts ? rows.filter(r => starts[r.g.id] && starts[r.g.id].mat.length) : [];
  const named = list => andList(list.map(r => `${r.g.title} (${durText(r.mins)})`));
  const table = `<div class="card"><table><thead><tr><th>Show</th><th>Running time</th><th>${esc(Word)}</th>${starts ? "<th>Matinees this week (ends about)</th>" : ""}<th class="venue">Type</th></tr></thead><tbody>${rows.map(r =>
    `<tr><td>${link(r.g)}</td><td class="nw">${r.mins ? esc(durText(r.mins)) : r.g.parts === 2 ? "two parts" : '<span class="muted">not published</span>'}</td><td>${esc(breakText(r.b)) || '<span class="muted">not published</span>'}</td>${starts ? `<td>${esc(matText(r)) || '<span class="muted">not playing this week</span>'}</td>` : ""}<td class="venue">${esc(kindText(r.g))}</td></tr>`).join("")}</tbody></table></div>`;
  const faq = [];
  if (rows.length) faq.push([`What are good ${area} shows for kids?`, `Our guide marks ${rows.length} current ${area} show${rows.length === 1 ? "" : "s"} as good for families: ${andList(rows.slice(0, 20).map(r => r.g.title))}${rows.length > 20 ? ` and ${rows.length - 20} more` : ""}. Check each production's own age guidance before you book.`]);
  if (under2.length) faq.push([`Which ${area} family shows are under 2 hours?`, `${named(under2)}. Shorter shows suit younger children and leave time for dinner afterwards.`]);
  if (noBreak.length) faq.push([`Which ${area} family shows have no ${word}?`, `${named(noBreak)} play${noBreak.length === 1 ? "s" : ""} straight through.`]);
  if (withMat.length) faq.push([`Are there ${area} matinees for families?`, `Yes: in the week of ${weekOf}, ${withMat.length} of these show${withMat.length === 1 ? " has" : "s have"} at least one matinee, which finishes in the late afternoon. The table gives each show's matinee times and when they end; the matinee page lists them day by day.`]);
  faq.push([`What age can children see ${area} shows?`, `Each production sets its own age guidance, and some give a minimum age. Check it on the show's official site or with the ticket seller before you book; everyone, babies included, usually needs a ticket.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const facts = [
    `<b>${rows.length}</b> current show${rows.length === 1 ? " is" : "s are"} good for families.`,
    under2.length ? `<b>${under2.length}</b> run${under2.length === 1 ? "s" : ""} under two hours.` : "",
    noBreak.length ? `<b>${noBreak.length}</b> ha${noBreak.length === 1 ? "s" : "ve"} no ${word}.` : "",
    withMat.length ? `<b>${withMat.length}</b> ha${withMat.length === 1 ? "s" : "ve"} a matinee this week.` : ""
  ].filter(Boolean);
  const body = `
<p>Every show in our ${esc(c.short)} guide that we mark as good for families, shortest first, with its ${word} and${starts ? ` this week's matinees (from ${esc(weekOf)}) and roughly when each ends` : " a link to its matinee and evening times"}. Running times come from the published ones; on the day a show can run a few minutes longer. Age guidance is each production's own, so check it before you book.</p>
${rows.length ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${f}</li>`).join("")}</ul></div>` : ""}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan a family theatre trip</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/${NO_BREAK_SLUGS[citySlug]}/">Shows with no ${word}</a><a class="btn" href="/${citySlug}/${RUNNING_TIMES_SLUG}/">All running times</a></div>
${newYearLinks(citySlug, opts.now ?? Date.now())}
${rows.length ? `<h2>${esc(area)} shows for kids and families</h2>${table}` : `<div class="card"><p>No current ${esc(area)} show in our guide is marked as a family show. See <a href="/${citySlug}/">all ${esc(area)} shows</a>.</p></div>`}
${teens.length ? `<h2>For teenagers</h2><p>Our guide marks these as teens and up (check each show's guidance): ${andList(teens.map(link))}.</p>` : ""}
${faqHtml}
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${KIDS_SLUG}/`;
  const month = new Date(opts.now ?? Date.now()).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = rows.length
    ? `${rows.length} ${area} shows for kids and families, shortest first: ${rows.slice(0, 4).map(r => r.g.title).join(", ")}${rows.length > 4 ? "…" : "."} Running times, ${word}s and matinee times.`
    : `${area} shows for kids and families: running times and matinees.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Shows for kids", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  if (rows.length) jsonld.push({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${r.g.id}/`, name: r.g.title })) });
  return layout({
    title: `${area} Shows for Kids & Families: Running Times & Matinees (${month})`,
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: `${area} shows for kids and families`, lead: `${rows.length} family show${rows.length === 1 ? "" : "s"}, shortest first`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Shows for kids" }], body, jsonld, noindex: !rows.length
  });
}

// ---------- stairs, lifts and step-free seats, West End and Broadway (30 Dec 2026) ----------
// Yuval's "do it". General "best seats" articles are everywhere; no page we found compares, theatre by
// theatre, how many steps each level takes and where the step-free seats are. Facts and their rules:
// lib/theatre-access.js and lib/theatre-access-ny.js (Broadway, his "yes" the same day). Shows come from the guide, so a new show in a listed theatre appears by itself.
// Named "Where to sit" (/<city>/where-to-sit/) for its first hours; Yuval, 30 Dec: that sounds like help with
// choosing the best seat, and the page is only for people who need to know about the stairs. No general seat tips here.
export const STEP_FREE_SLUG = "step-free-seats";
const LONDON_LEVELS = `<h2>Choosing a level when stairs matter</h2>
<div class="card picks"><ul>
<li><b>Do not simply pick the stalls.</b> They are often below the street. Look up your theatre below and take the level marked step-free.</li>
<li><b>The grand or upper circle and the balcony</b> usually mean many stairs, and often a steep slope between the rows.</li>
<li><b>If heights bother you,</b> avoid the top level. The Phoenix says its Grand Circle is not suitable for people with vertigo.</li>
<li><b>Some wheelchair spaces have a restricted view,</b> which means something hides part of the stage. Ask how much before you book.</li></ul></div>`;
const LONDON_BOOKING = `<h2>Booking an access seat</h2>
<div class="card picks"><ul>
<li><b>Call the theatre first,</b> even if you buy the ticket elsewhere. Wheelchair spaces are few, sometimes only one or two.</li>
<li><b>Have your numbers ready:</b> the width, length and weight of your chair with you in it. The lift at the Trafalgar, for example, takes nothing wider than 65cm.</li>
<li><b>Say what you can do:</b> how many steps, whether you can move to a theatre seat, and whether you need a handrail. Lifts are not only for wheelchair users, but you have to ask.</li>
<li><b>Ask which door to use</b> and when it opens. It is often a side door that staff must open.</li>
<li><b>Ask about a companion ticket</b> and about audio-described, captioned, signed and relaxed performances. Each theatre has its own rules.</li></ul></div>`;
const NY_LEVELS = `<h2>Choosing a level when stairs matter</h2>
<div class="card picks"><ul>
<li><b>The orchestra, the lowest level, is usually the answer,</b> but check the row. At the Richard Rodgers only rows A to K are step-free, and at the Majestic steps begin at row I.</li>
<li><b>The mezzanine</b> can only be reached by stairs in most theatres, then there are often about 2 more steps for each row.</li>
<li><b>The balcony and the back of the mezzanine</b> mean the most stairs. Avoid them if heights bother you.</li></ul></div>`;
const NY_BOOKING = `<h2>Booking an access seat</h2>
<div class="card picks"><ul>
<li><b>Know the words:</b> a wheelchair space has no fixed seat. An aisle transfer seat has an armrest that lifts or comes off, so you can move across from a wheelchair. Some transfer seats are up stairs, so ask.</li>
<li><b>Call first,</b> even if you buy the ticket elsewhere. Each theatre has only a few of these places.</li>
<li><b>Say what you can do:</b> how many steps, whether you can move to a theatre seat, and whether you need a handrail.</li>
<li><b>Ask which door to use.</b> The Ambassador and the Belasco have 2 steps at the main door and a side door without any. The Lyric’s accessible door is on 42nd Street.</li>
<li><b>Ask about the restroom.</b> At the Shubert, the John Golden and the Eugene O’Neill the accessible one is in another building.</li>
<li><b>Ask about captions and audio description</b> too. Many shows only have them a few weeks after opening night.</li></ul></div>`;
const nyFaq = (theatres, names) => {
  const id = x => theatres.find(t => t.id === x);
  const none = theatres.filter(t => t.levels.some(l => /no elevator/.test(l[2] || "")) && !t.levels.some(l => /by (the same )?elevator/.test(l[2] || "")));
  return [
    ["Do Broadway theatres have elevators?", `Many do not. The theatres' own pages say there is no elevator to the upper level at these: ${names(none)}. The James Earl Jones and the Palace have one to every level.`],
    ["Which Broadway seats have no stairs?", "Usually the orchestra. In many theatres every part of it is step-free. But at the Richard Rodgers only orchestra rows A to K are, at the Majestic steps begin at row I, and at the Minskoff only the wheelchair and companion seats avoid stairs."],
    ["How many stairs are there to the mezzanine?", `It differs a lot. By the theatres' own counts it is ${id("imperial").levels[1][1]} at the Imperial, ${id("walter-kerr").levels[1][1]} at the Walter Kerr and ${id("majestic").levels[1][1]} at the Majestic, usually with about 2 more for each row once you are there.`],
    ["What is the difference between orchestra, mezzanine and balcony?", "The orchestra is the lowest level, called the stalls in London. The mezzanine is the first level above it, and the balcony, where there is one, is higher still. Many Broadway theatres have only an orchestra and a mezzanine."],
    ["Can I book a wheelchair space online?", "Often yes, on the theatre's official ticket site. Calling the theatre first is the safest way: they can tell you which door to use and whether an elevator or lift is working."]
  ];
};
export function renderStepFree(citySlug, opts = {}) {
  const THEATRES = THEATRES_BY_CITY[citySlug];
  if (!THEATRES) return null;
  const ny = citySlug === "new-york";
  const now = new Date(opts.now ?? Date.now());
  const c = CITIES[citySlug];
  const live = guide(citySlug).filter(g => !g.closed && !(g.bookingUntil && g.bookingUntil < now.toISOString().slice(0, 10)));
  const byTheatre = new Map(THEATRES.map(t => [t.id, []]));
  const without = new Map();
  for (const g of live) {
    const t = theatreFor(g.venue, citySlug);
    if (t) byTheatre.get(t.id).push(g);
    else if (g.venue) without.set(g.venue, [...(without.get(g.venue) || []), g]);
  }
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>${g.status === "upcoming" ? ' <span class="muted">(coming)</span>' : ""}`;
  const theatres = [...THEATRES].sort((a, b) => a.name.replace(/^(Theatre Royal|London) /, "").localeCompare(b.name.replace(/^(Theatre Royal|London) /, "")));
  const jump = t => `<a href="#${t.id}" translate="no">${esc(t.name)}</a>`;
  const dayText = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const checked = dayText(THEATRES.map(t => t.checked).sort()[0]);
  const steps = n => n === 0 ? "step-free seats" : n === null ? "" : `${n} step${n === 1 ? "" : "s"}`;
  const levelLine = ([name, n, note]) => `<li><b>${esc(name)}:</b> ${esc([steps(n), note].filter(Boolean).join(", "))}</li>`;
  const ways = w => theatres.filter(t => t.way === w);
  // The longest climbs (or descents) the theatres publish, for the "stairs" section.
  const climbs = THEATRES.flatMap(t => t.levels.filter(l => l[1] >= (ny ? 35 : 70)).map(l => ({ t, level: l[0], n: l[1], note: l[2] || "" }))).sort((a, b) => b.n - a.n);
  const showRows = live.filter(g => theatreFor(g.venue, citySlug)).sort((a, b) => a.title.localeCompare(b.title)).map(g => {
    const t = theatreFor(g.venue, citySlug);
    return `<tr><td>${link(g)}<br><span class="muted">${jump(t)}</span></td><td>${esc(t.stepFree ? t.stepFree[0].toUpperCase() + t.stepFree.slice(1) : "Ask the theatre")}</td></tr>`;
  }).join("");
  const source = t => t.copy === "undated" ? `Read ${dayText(t.checked)} from a saved copy with no date, so confirm the details.`
    : /^\d{4}-/.test(t.copy || "") ? `Read ${dayText(t.checked)} from a copy saved on ${dayText(t.copy)}.`
    : t.copy ? `Read ${dayText(t.checked)} (${t.copy}).` : `Read ${dayText(t.checked)}.`;
  const card = t => {
    const shows = byTheatre.get(t.id);
    return `<div class="card theatre" id="${t.id}"><h3 translate="no">${esc(t.name)}</h3>${t.also ? `<p class="muted">${esc(t.also[0].toUpperCase() + t.also.slice(1))}.</p>` : ""}
${shows.length ? `<p>${andList(shows.map(link))}</p>` : ""}
<p class="sf"><b>Step-free seats:</b> ${t.way === "none" ? "⚠️ " : ""}${esc(t.stepFree || "the theatre's page is not clear enough to say, so ask before you book")}.</p>
<ul>${t.levels.map(levelLine).join("")}</ul>
<p><b>Wheelchair spaces:</b> ${esc(t.wheelchair)}</p>
${t.toilet ? `<p><b>Accessible ${ny ? "restroom" : "toilet"}:</b> ${esc(t.toilet)}</p>` : ""}${t.tip ? `<p><b>Good to know:</b> ${esc(t.tip)}</p>` : ""}
<p><b>${ny ? "Questions" : "Access bookings"}:</b> <a class="nw" href="tel:${ny ? "+1" + t.phone.replace(/\D/g, "") : "+44" + t.phone.replace(/\D/g, "").slice(1)}">${esc(t.phone)}</a>${t.hours || t.phoneOf ? ` (${esc([t.phoneOf, t.hours].filter(Boolean).join(", "))})` : ""}${t.email ? ` · <a href="mailto:${esc(t.email)}">${esc(t.email)}</a>` : ""}</p>
<p class="muted src"><a href="${esc(t.url)}" target="_blank" rel="noopener">${t.via ? esc(t.via) : "The theatre's own access page"} ↗</a> ${esc(source(t))}</p></div>`;
  };
  const names = list => andList(list.map(t => t.name));
  const faq = ny ? nyFaq(theatres, names) : [
    ["Are the stalls always the easiest seats to reach?", "No. In many West End theatres the stalls are below the street. The Savoy counts 75 steps down to its stalls and the Criterion 54, while their step-free places are in a circle. At His Majesty's, the Adelphi and the Lyceum the stalls do have a level way in."],
    ["Which West End theatres have step-free seats without using a lift?", `By the theatres' own pages: ${names(ways("level"))}. Often this is only certain rows or a box, sometimes over a ramp, through a side door that staff open for you.`],
    ["Do West End theatres have lifts?", "Some do, but many are small platform lifts to one level, with a limit on the size and weight of a wheelchair. Theatre Royal Drury Lane, the London Coliseum and the Lyceum have lifts that serve their upper levels too, though many rows there still have steps after the lift. The Criterion, the Savoy, the Cambridge and the Playhouse say they have none."],
    ["Can I book a wheelchair space online?", "At some theatres, yes, often after joining a free access scheme. Phoning the theatre's access line is the safest way: they can check your chair against the lift and tell you which door to use."]
  ];
  const body = `<style>.theatre{scroll-margin-top:12px}.theatre h3{margin:0 0 4px;font:700 20px/1.25 Georgia,serif}.theatre p{margin:8px 0 0}.theatre ul,.picks ul{margin:8px 0 0;padding-left:20px}.theatre li,.picks li{margin:4px 0}.theatre .sf{padding:8px 12px;border-radius:10px;background:#eef3ef;color:#1f4b3f}.theatre a,.picks a{overflow-wrap:anywhere}.theatre .src{font-size:13px}.theatre p a:not(.nw),.jump a{display:inline-block;padding:3px 0}</style>
${ny ? `<p>Most Broadway theatres are old, and many have no elevator, so the level you choose decides how many stairs you climb. This page gives, for ${THEATRES.length} New York theatres, the stairs to each level where the theatre counts them, which seats are step-free, where there is an elevator and who to call.</p>`
    : `<p>In a West End theatre the level you choose also decides how many stairs you climb. This page gives, for ${THEATRES.length} London theatres, how many steps lead to each level, which seats are step-free, where the lift goes and who to call.</p>`}
<div class="card" style="border-color:#c2410c;background:#fff4ec"><p style="margin:0"><b>Confirm before you book if access matters to you.</b> These facts come from the theatres' own ${ny ? "" : "access "}pages${ny ? " (two come from another official theatre site, named on their cards)" : ""}, read on ${esc(checked)}. We have not measured anything ourselves. ${ny ? "Elevators" : "Lifts"} break, and a new show can change the seating.</p></div>
<div class="cta"><a class="btn primary" href="#shows">Find your show</a><a class="btn" href="#theatres">All theatres, A to Z</a><a class="btn" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} theatre trip</a></div>
${ny ? NY_LEVELS : LONDON_LEVELS}
<h2 id="shows">Step-free seats, show by show</h2>
<p>Tap the theatre for its ${ny ? "stairs, elevator" : "steps, lift"} and phone number, or the show for its dates and tickets.</p>
<div class="card"><table><thead><tr><th>Show and theatre</th><th>Step-free seats</th></tr></thead><tbody>${showRows}</tbody></table></div>
<h2>The longest stairs</h2>
<p>Levels where the theatre counts ${ny ? 35 : 70} steps or more${ny ? ". Many other theatres have long stairs too but give no number" : ""}:</p>
<div class="card picks"><ul>${climbs.map(x => `<li>${jump(x.t)}, ${esc(x.level)}: <b>${x.n} steps</b>${x.note ? ` (${esc(x.note)})` : ""}</li>`).join("")}</ul></div>
${ny ? NY_BOOKING : LONDON_BOOKING}
<h2 id="theatres">Theatre by theatre</h2>
<p class="jump">${theatres.map(jump).join(" · ")}</p>
<p class="muted">Step counts are the theatre's own. ${ny ? "Most count from the Orchestra, and there are often about 2 more steps for each row." : "Most count from the foyer, a few from the street."} “Step-free” does not always mean every row.</p>
${theatres.map(card).join("\n")}
${without.size ? `<h2>Theatres not on this page yet</h2><p>We have not checked these, so ask the theatre: ${andList([...without.keys()].sort((a, b) => a.localeCompare(b)).map(v => `<span translate="no">${esc(v)}</span>`))}.</p>` : ""}
<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>
<h2>Where this comes from</h2>
<p>Each theatre's card links to the page it was read from.${ny ? "" : ` Phone numbers and email addresses missing there come from the <a href="${DIRECTORY}" target="_blank" rel="noopener">Official London Theatre access guide</a> (April 2026).`} Found a mistake? <a href="/about/">Tell us</a> and we will fix it.</p>
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${STEP_FREE_SLUG}/`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Stairs and step-free seats", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  return layout({
    title: ny ? "Broadway Theatres: Stairs, Elevators & Step-Free Seats" : "West End Theatres: Stairs, Lifts & Step-Free Seats",
    description: ny ? `Which of ${THEATRES.length} New York theatres have an elevator, how many stairs lead to the mezzanine and balcony, and which seats are step-free, show by show.` : `How many steps to the stalls and circles in ${THEATRES.length} London theatres, which seats are step-free, where the lifts go and who to call, show by show.`, canonical,
    h1: ny ? "Stairs, elevators and step-free seats in Broadway theatres" : "Stairs, lifts and step-free seats in West End theatres", lead: "For anyone who needs to avoid stairs, theatre by theatre",
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Stairs and step-free seats" }], body, jsonld
  });
}

// ---------- month pages (18 Dec 2026) ----------
// Google push, batch 2 (Yuval's yes, 18 Dec 2026): "broadway shows january 2027", "west end shows
// january 2027" and the like (Phrase Scout, 15 Dec). One page per city for this month and
// each of the next two, /<city>/<month>-<year>/ (e.g. /new-york/january-2027/): which guide shows close
// that month, which open, and which play all month, from the guide's own dates, plus the winter ticket
// sales in January and February. (Until 1 Jan 2027 this month was left out, so a month's page
// disappeared on its first day, just when posts and Google sent people to it.)
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// The months that get a page: today's month and the next two.
export function monthPageMonths(now = new Date()) {
  const d = new Date(now);
  const out = [];
  for (let i = 0; i <= 2; i++) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1));
    out.push({ year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, slug: `${MONTH_NAMES[x.getUTCMonth()]}-${x.getUTCFullYear()}` });
  }
  return out;
}
// The address an old month link moves to: a month that has passed (pins and posts live on after it) goes to
// this month's page. "" for a month still to come or a slug that is no month.
export function pastMonthTarget(citySlug, slug, now = new Date()) {
  const m = String(slug || "").match(/^([a-z]+)-(\d{4})$/), i = m ? MONTH_NAMES.indexOf(m[1]) : -1;
  const [current] = monthPageMonths(now);
  return CITIES[citySlug] && i >= 0 && Number(m[2]) * 12 + i < current.year * 12 + current.month - 1 ? `/${citySlug}/${current.slug}/` : "";
}
export function monthPageUrls(now = new Date()) {
  return monthPageMonths(now).flatMap(m => Object.keys(CITIES).map(citySlug => ({ citySlug, ...m, url: `/${citySlug}/${m.slug}/` })));
}
// The first date in a guide entry's "dates" text ("19 Jan – 24 Apr 2027", "From 28 Jan 2027, …",
// "Previews from 27 Feb 2027"), as YYYY-MM-DD; "" when it names no day ("Spring 2027"). A date
// without a year takes the next year named in the text, else the year of bookingUntil.
export function firstDate(g) {
  const text = String((g && g.dates) || "");
  const m = text.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?(?:\s+(\d{4}))?/i);
  if (!m) return "";
  const year = m[3] || (text.slice(m.index + m[0].length).match(/\b(20\d\d)\b/) || [])[1] || String(g.bookingUntil || "").slice(0, 4);
  if (!year) return "";
  return `${year}-${String(MON3[m[2].slice(0, 3).toLowerCase()]).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
}
// Ticket sales held in winter. `text` names the sale without dates and is right in any year. `season`
// holds one winter's announced dates, read on the sale's own official page (28 Dec 2026), and is used
// only on that year's January and February pages; next winter the pages go back to `text` until new
// dates are added here. From the day after `from` the page says `after` instead, and nothing once `until`
// has passed (London has not given an end date). London's sale was called Get Into London Theatre until the 2027 one:
// https://officiallondontheatre.com/sale/faqs/
const WINTER_SALES = {
  "new-york": { name: "NYC Broadway Week", url: "https://www.nyctourism.com/broadway-week/",
    text: "NYC Broadway Week, run by New York's tourism office, offers 2-for-1 tickets to a list of Broadway shows. In recent years its winter edition has run from late January into February. This season's dates and shows are announced on its official page.",
    season: { year: 2027, from: "2027-01-06", until: "2027-02-11", short: "runs 19 January to 11 February; tickets go on sale on 6 January",
      after: { short: "runs 19 January to 11 February; tickets went on sale on 6 January",
        text: "NYC Broadway Week, run by New York's tourism office, runs from Tuesday 19 January to Thursday 11 February 2027. Tickets to the shows taking part are half price when you buy at least two. They went on sale on Wednesday 6 January; the list of shows and the codes to use are on its official page." },
      text: "NYC Broadway Week, run by New York's tourism office, runs from Tuesday 19 January to Thursday 11 February 2027. Tickets to the shows taking part are half price when you buy at least two. They go on sale on Wednesday 6 January at 10 am New York time, when the list of shows and the codes to use are published on its official page." } },
  london: { name: "Official London Theatre New Year Sale", url: "https://officiallondontheatre.com/sale/",
    text: "The Official London Theatre New Year Sale, run by the Society of London Theatre and called Get Into London Theatre in earlier years, offers lower-priced tickets to many West End shows. This season's dates and shows are announced on its official page.",
    season: { year: 2027, from: "2027-01-05", short: "starts on 5 January at 10 am",
      after: { short: "started on 5 January",
        text: "The Official London Theatre New Year Sale, run by the Society of London Theatre and called Get Into London Theatre in earlier years, started on Tuesday 5 January 2027. See its official page for the shows taking part, the prices and the performance dates on offer." },
      text: "The Official London Theatre New Year Sale, run by the Society of London Theatre and called Get Into London Theatre in earlier years, starts on Tuesday 5 January 2027 at 10 am. Its official page already names the shows taking part; the prices and the performance dates on offer are published when it starts." } }
};
// The sale to name on a month page: with its dates in the winter they were announced for, else without.
// today: YYYY-MM-DD in the city.
export function winterSale(citySlug, m, today = "") {
  const sale = m.month === 1 || m.month === 2 ? WINTER_SALES[citySlug] : null;
  if (!sale) return null;
  const { season, ...base } = sale;
  if (!season || season.year !== m.year) return { ...base, short: "" };
  if (season.until && today > season.until) return null;
  const { text, short } = today > season.from ? season.after : season;
  return { ...base, text, short };
}
export function renderMonthPage(citySlug, slug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = new Date(opts.now ?? Date.now());
  const m = monthPageMonths(now).find(x => x.slug === slug);
  if (!m) return null;
  const area = AREA[citySlug];
  const first = `${m.year}-${String(m.month).padStart(2, "0")}-01`;
  const last = new Date(Date.UTC(m.year, m.month, 0)).toISOString().slice(0, 10);
  const Month = slug[0].toUpperCase() + slug.slice(1, slug.indexOf("-"));
  const label = `${Month} ${m.year}`;
  const where = citySlug === "london" ? "in the West End" : "on Broadway";
  // During the month itself, a show whose last performance has passed is left out.
  const today = cityClock(citySlug, now).date;
  const isNow = today >= first;
  const from = isNow ? today : first;
  const all = guide(citySlug).filter(g => !g.closed && !(g.bookingUntil && g.bookingUntil < from));
  // A show that began earlier this month still counts as opening in it, while its dates name the first day.
  const startOf = g => g.status === "upcoming" || (isNow && /^(from |previews from )?\d/i.test(g.dates || "")) ? firstDate(g) : "";
  const closing = all.filter(g => g.limitedRun && g.bookingUntil && g.bookingUntil <= last && !(startOf(g) && startOf(g) > last))
    .sort((a, b) => a.bookingUntil.localeCompare(b.bookingUntil) || a.title.localeCompare(b.title));
  const opening = all.filter(g => { const d = startOf(g); return d && d >= first && d <= last; })
    .sort((a, b) => startOf(a).localeCompare(startOf(b)) || a.title.localeCompare(b.title));
  const allMonth = all.filter(g => !closing.includes(g) && !opening.includes(g) && (g.status !== "upcoming" || (startOf(g) && startOf(g) < first)))
    .sort((a, b) => a.title.localeCompare(b.title));
  const musicals = allMonth.filter(g => kindOf(g) === "musical"), others = allMonth.filter(g => kindOf(g) !== "musical");
  const family = allMonth.filter(g => g.audience === "family");
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const day = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const venueOf = g => String(g.venue || "").replace(/\s*·\s*Off-(Broadway|West End)$/, "");
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : ""].filter(Boolean).join(" · ");
  const table = (list, head, dateOf) => `<div class="card"><table><thead><tr><th>Show</th><th class="nw">${esc(head)}</th><th class="venue">Type</th></tr></thead><tbody>${list.map(g =>
    `<tr><td>${link(g)}<br><span class="muted" translate="no">${esc(venueOf(g))}</span></td><td class="nw">${esc(day(dateOf(g)))}</td><td class="venue">${esc(kindText(g))}</td></tr>`).join("")}</tbody></table></div>`;
  const sale = winterSale(citySlug, m, today);
  const faq = [];
  faq.push([`What's ${citySlug === "london" ? "on in the West End" : "on Broadway"} in ${label}?`, `Our guide has ${allMonth.length} ${area} show${allMonth.length === 1 ? "" : "s"} playing all through ${label}${musicals.length ? `, ${musicals.length} of them musicals` : ""}${closing.length ? `, ${closing.length} more that ${isNow ? "still have their last performance to come this month" : "play their last performance during the month"}` : ""}${opening.length ? ` and ${opening.length} that start${opening.length === 1 ? "s" : ""} during it` : ""}. The lists below link each show's page with its dates, times and tickets.`]);
  if (closing.length) faq.push([`Which ${area} shows close in ${label}?`, `${andList(closing.map(g => `${g.title} (${day(g.bookingUntil)})`))}. Closing dates can be extended, so check the show page.`]);
  if (opening.length) faq.push([`What opens ${where} in ${label}?`, `${andList(opening.map(g => `${g.title} (first performance ${day(startOf(g))})`))}.`]);
  if (family.length) faq.push([`Which ${area} shows suit families in ${label}?`, `${andList(family.slice(0, 12).map(g => g.title))}${family.length > 12 ? ` and ${family.length - 12} more` : ""} play all month. See all shows for kids and families for running times and matinees.`]);
  if (sale) faq.push([`Are there cheap ${area} tickets in ${label}?`, `${sale.text}`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const other = monthPageMonths(now).filter(x => x.slug !== slug).map(x => `<a class="btn" href="/${citySlug}/${x.slug}/">${esc(x.slug[0].toUpperCase() + x.slug.slice(1, x.slug.indexOf("-")))} ${x.year}</a>`).join("");
  const body = `
<p>What's on ${esc(where)} in ${esc(label)}, from our guide's dates: the shows that play their last performance during the month, the ones that start, and everything playing all month. Tap a show for its matinee and evening times in ${esc(Month)}, finish times and ticket links, or let the planner show what plays on each day of your trip.</p>
<div class="card"><ul style="margin:0;padding-left:20px"><li><b>${allMonth.length}</b> show${allMonth.length === 1 ? "" : "s"} play${allMonth.length === 1 ? "s" : ""} all month.</li>${closing.length ? `<li><b>${closing.length}</b> ${isNow ? "still to close" : `close${closing.length === 1 ? "s" : ""}`} during ${esc(Month)}${closing.length ? `, the ${isNow ? "next" : "first"} on ${esc(day(closing[0].bookingUntil))}` : ""}.</li>` : ""}${opening.length ? `<li><b>${opening.length}</b> open${opening.length === 1 ? "s" : ""} during ${esc(Month)}.</li>` : ""}${sale && sale.short ? `<li>Cheaper tickets: <a href="#tickets">${esc(sale.name)}</a> ${esc(sale.short)}.</li>` : ""}</ul></div>
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(Month)} trip</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/${KIDS_SLUG}/">Shows for kids</a><a class="btn" href="/${citySlug}/${CLOSING_SOON_SLUG}/">Closing soon</a><a class="btn" href="/${citySlug}/${COMING_SOON_SLUG}/">Coming soon</a>${other}</div>
${m.month === 1 ? mlkLink(citySlug, now) : m.month === 2 ? presidentsLink(citySlug, now) : ""}
${closing.length ? `<h2 id="closing">Closing in ${esc(label)}</h2>${table(closing, "Last performance", g => g.bookingUntil)}` : ""}
${opening.length ? `<h2 id="opening">Opening in ${esc(label)}</h2>${table(opening, "First performance", startOf)}` : ""}
<h2 id="all-month">Playing all of ${esc(label)}</h2>
${musicals.length ? `<h3>Musicals</h3><p>${andList(musicals.map(link))}.</p>` : ""}
${others.length ? `<h3>Plays and other shows</h3><p>${andList(others.map(link))}.</p>` : ""}
${sale ? `<h2 id="tickets">Cheaper tickets in ${esc(Month)}</h2><div class="card"><p>${esc(sale.text)} <a href="${esc(sale.url)}" rel="noopener">${esc(sale.name)}</a>.</p></div>` : ""}
${faqHtml}
<p class="note">Dates are the ones announced when we last checked; shows extend, close early and change their schedules, especially around holidays. Check your date with the ticket seller before you pay. ${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${slug}/`;
  const description = `${area} shows in ${label}: ${allMonth.length} shows playing all month${closing.length ? `, ${closing.length} closing (${closing.slice(0, 3).map(g => g.title).join(", ")}${closing.length > 3 ? "…" : ""})` : ""}${opening.length ? `, ${opening.length} opening` : ""}.${sale ? ` Plus ${sale.name}.` : ""} With times and tickets.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: label, href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  return layout({
    title: `${area} Shows in ${label}: What's On, Closing & Opening`,
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: `${area} shows in ${label}`, lead: `${allMonth.length + closing.length + opening.length} shows on in ${label}`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: label }], body, jsonld, noindex: !allMonth.length && !closing.length && !opening.length
  });
}

// data: the stored schedule for the week from today (cachedSchedule), or null when it can't be read.
export function renderTwoShows(citySlug, data, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const area = AREA[citySlug];
  const now = new Date(opts.now ?? Date.now());
  const today = now.toISOString().slice(0, 10);
  const ignored = ignoredListingKeys(citySlug);
  const dates = Object.keys((data && data.schedule) || {}).filter(d => d >= today).sort();
  const rowsOn = d => {
    const rows = new Map();
    for (const [name, time] of data.schedule[d] || []) {
      if (!/^\d{2}:\d{2}$/.test(String(time))) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      if (g && g.parts === 2) continue;
      const id = g ? g.id : key(name);
      if (rows.has(`${id}|${time}`)) continue;
      rows.set(`${id}|${time}`, { g, id, title: g?.title || cleanListingName(name) || name, time, mins: g ? runtimeMinutes(g.runtime) : 0 });
    }
    return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  };
  const days = dates.map(d => {
    const rows = rowsOn(d);
    const mats = rows.filter(r => isMatinee(r.time)), eves = rows.filter(r => !isMatinee(r.time));
    const withEnd = mats.map(m => {
      const end = m.mins ? addMin(m.time, m.mins) : "";
      const after = end ? new Set(eves.filter(e => e.id !== m.id && toMin(e.time) >= toMin(end) + TWO_SHOWS_GAP).map(e => e.id)).size : null;
      return { ...m, end, after };
    });
    return { date: d, mats: withEnd, eveShows: new Set(eves.map(e => e.id)).size };
  });
  const matDays = days.filter(x => x.mats.length);
  const listed = days.length > 0;
  const showLink = r => r.g ? `<a href="/${citySlug}/${esc(r.g.id)}/" translate="no">${esc(r.title)}</a>` : `<span translate="no">${esc(r.title)}</span>`;
  const dayName = d => `${weekday(d)} ${longDate(d)}`;
  const glance = listed ? `<div class="card"><table class="hd"><thead><tr><th>Day</th><th>Matinees</th><th>Evening shows</th></tr></thead><tbody>${days.map(x =>
    `<tr><td class="nw">${x.mats.length ? `<a href="#d-${x.date}">${esc(dayName(x.date))}</a>` : esc(dayName(x.date))}</td><td>${x.mats.length ? x.mats.length : "<b>None</b>"}</td><td>${x.eveShows}</td></tr>`).join("")}</tbody></table></div>` : "";
  const sections = matDays.map(x => `<h2 id="d-${x.date}">${esc(dayName(x.date))}</h2>
<div class="card"><table><thead><tr><th>Matinee</th><th>Starts</th><th>Ends about</th><th>Evening shows starting an hour or more later</th></tr></thead><tbody>${x.mats.map(m =>
    `<tr><td>${showLink(m)}</td><td class="nw">${esc(clock(m.time))}</td><td class="nw">${m.end ? esc(clock(m.end)) : '<span class="muted">not published</span>'}</td><td>${m.after === null ? '<span class="muted">running time not known</span>' : `${m.after} of ${x.eveShows}`}</td></tr>`).join("")}</tbody></table></div>`).join("\n");
  // Quick answers from the week's numbers.
  const faq = [];
  if (listed) {
    const byDay = new Map();
    for (const x of matDays) byDay.set(weekday(x.date), Math.max(byDay.get(weekday(x.date)) || 0, x.mats.length));
    const best = [...byDay].sort((a, b) => b[1] - a[1]);
    faq.push([`Can you see two ${area} shows in one day?`, matDays.length
      ? `Yes, on a day with a matinee: see one show in the afternoon and another in the evening. In the days shown here, ${matDays.length} of ${days.length} ${matDays.length === 1 ? "has" : "have"} matinees${best.length ? `, the most on ${andList(best.filter(b => b[1] === best[0][1]).map(b => b[0]))} (${best[0][1]} matinee${best[0][1] === 1 ? "" : "s"})` : ""}.`
      : `Only on a day with a matinee, and none are listed for the days shown here. Try the planner with your own dates.`]);
    const ends = matDays.flatMap(x => x.mats.filter(m => m.end).map(m => m.end)).sort();
    const eveStarts = days.flatMap(x => rowsOn(x.date).filter(r => !isMatinee(r.time)).map(r => r.time));
    const count = new Map();
    for (const t of eveStarts) count.set(t, (count.get(t) || 0) + 1);
    const mainEve = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    if (ends.length && mainEve) {
      const mid = ends[Math.floor((ends.length - 1) / 2)];
      faq.push([`How much time is there between a matinee and an evening show?`, `This week a typical ${area} matinee ends about ${clock(mid)}, and most evening shows start at ${clock(mainEve[0])}: about ${durationText(Math.max(0, toMin(mainEve[0]) - toMin(mid)))} for a meal and the walk to the next theatre. A long matinee or an early evening show leaves less; the tables above count the evening shows that start at least an hour after each matinee ends.`]);
    }
  }
  faq.push([`Which shows suit a two-show day?`, `A shorter matinee leaves more time before the evening. See the ${area} shows with no ${citySlug === "london" ? "interval" : "intermission"}, the running times of every show, or let the planner check your own dates: it shows only what plays each day and warns about clashes.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const range = listed ? `${longDate(days[0].date)} to ${longDate(days[days.length - 1].date)}` : "";
  const body = `
<p>To see two ${esc(area)} shows in one day, pair a matinee with an evening show. This page lists every ${esc(area)} matinee ${listed ? `from <b>${esc(range)}</b>` : "this week"}, when it ends, and how many evening shows still start at least an hour later, from the same live listings the planner uses. For your own dates, the <a href="${esc(plannerLink(citySlug))}">planner</a> does the same and warns you about clashes.</p>
${listed ? glance : `<div class="card"><p>This week's listings aren't available right now. Please try again later, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p></div>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan a matinee and an evening show</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/${NO_BREAK_SLUGS[citySlug]}/">Shows with no ${citySlug === "london" ? "interval" : "intermission"}</a></div>
${newYearLinks(citySlug, now)}
${holidayWeekendLinks(citySlug, now)}
${sections}
${faqHtml}
<p>More tips: <a href="/guides/two-shows-one-day/">how to see two shows in one day</a>, and the <a href="/${citySlug}/${RUNNING_TIMES_SLUG}/">running times of every ${esc(area)} show</a>.</p>
<p class="note">Times can change, especially in holiday weeks: check your date and time with the ticket seller before you pay. Finish times are worked out from the published running times. ${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${TWO_SHOWS_SLUG}/`;
  const month = now.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = listed && matDays.length
    ? `How to see two ${area} shows in one day: every matinee this week (${matDays.map(x => weekday(x.date).slice(0, 3)).join(", ")}) with its finish time and the evening shows you can still make.`
    : `How to see two ${area} shows in one day: matinee finish times and evening start times.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Two shows in one day", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  return layout({
    title: `Two ${area} Shows in One Day: This Week's Matinee Finish Times (${month})`,
    description, canonical,
    h1: `Two ${area} shows in one day`, lead: listed ? `${matDays.length} matinee day${matDays.length === 1 ? "" : "s"} this week` : "Matinee and evening times",
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Two shows in one day" }], body, jsonld, noindex: !listed
  });
}

// ---------- Broadway on Mondays, and on Sunday evenings ----------
// "broadway shows on mondays" (Phrase Scout, 5 Dec 2026: the most open gap it found; Google shows
// one seller guide and old forum threads). Most Broadway shows are dark on Monday, so visitors with a
// Monday in New York need the few that play. The page reads the stored weekly schedules of the next
// four Mondays (each only while it is within 8 weeks, as the holiday pages) and lists, for each show
// that plays on any of them, its Monday times, which of those Mondays it plays and when it ends.
// 6 Dec 2026 (Yuval): the same for Sunday evening, when many Broadway shows have already played their
// last show of the week (a Sunday matinee) and visitors look for "broadway shows sunday night".
// Both pages are built by renderWeekdayPage from the settings in WEEKDAY_PAGES.
export const MONDAY_SLUG = "monday";
// 18 Dec 2026 (Phrase Scout, 15 Dec: "west end shows on mondays / on sundays"; Yuval's yes to the
// Google push): London gets a Monday page and an all-day Sunday page. In London the pattern is the
// other way round from Broadway: most shows play Monday to Saturday and Sunday is the usual day off,
// so the London Monday page also names the shows that take Monday off, and the Sunday page lists
// matinees too (few London shows play Sunday evening).
export const MONDAY_CITIES = ["new-york", "london"];
export const SUNDAY_EVENING_SLUG = "sunday-evening";
export const SUNDAY_EVENING_CITIES = ["new-york"];
export const SUNDAY_SLUG = "sunday";
export const SUNDAY_CITIES = ["london"];
// The next n dates that fall on `weekday` (0 = Sunday … 6 = Saturday); today counts if it is one.
export function nextWeekdays(weekday, now = new Date(), n = 4) {
  const today = new Date(now).toISOString().slice(0, 10);
  const ahead = (weekday - new Date(today + "T12:00:00Z").getUTCDay() + 7) % 7;
  const first = addIso(today, ahead);
  return Array.from({ length: n }, (_, i) => addIso(first, 7 * i));
}
export function nextMondays(now = new Date(), n = 4) { return nextWeekdays(1, now, n); }
export function nextSundays(now = new Date(), n = 4) { return nextWeekdays(0, now, n); }
const WEEKDAY_PAGES = {
  [MONDAY_SLUG]: {
    cities: MONDAY_CITIES, dates: now => nextMondays(now), keep: () => true,
    day: "Monday", days: "Mondays", timesHead: "Monday times", glanceHead: ["Monday", "Shows", "Matinees"], crumb: "Mondays",
    title: (area, month) => `${area} Shows on Mondays: What Plays & When (${month})`, h1: area => `${area} shows on Mondays`, lead: "Monday listings",
    intro: (area, n) => `Most ${area} shows take Monday off. These are the ones that play on the next ${n} Mondays, with start times and roughly when they finish, from the sellers' current listings. Tap a show for its tickets and other dates, or let the planner build your trip around your Monday.`,
    unavailable: "The Monday listings aren't available right now.", plan: "Plan a trip with a Monday in it", tableHead: area => `${area} shows on Mondays`,
    description: (area, n, when, names) => `${n} ${area} shows play on Mondays (${when}): ${names} Start and finish times.`,
    emptyDescription: (area, n) => `Which ${area} shows play on Mondays: start and finish times for the next ${n} Mondays.`,
    faq: (area, x) => [
      [`Which ${area} shows play on Mondays?`, x.shows.length ? `${x.shows.length} show${x.shows.length === 1 ? " plays" : "s play"} on at least one of the next ${x.listedDays.length} Monday${x.listedDays.length === 1 ? "" : "s"} (${x.when}): ${x.names}.${x.every.length && x.listedDays.length > 1 ? ` ${x.every.length} of them play every one of those Mondays.` : ""}` : `No ${area} shows are listed on the next ${x.listedDays.length} Monday${x.listedDays.length === 1 ? "" : "s"}.`],
      [`Are ${area} shows dark on Mondays?`, `Most are: Monday is the usual day off on ${area}, and most shows play a Tuesday-to-Sunday week. The shows above are the exceptions on the Mondays listed. Holiday weeks change the pattern, so check your exact date.`],
      [`What time do Monday shows start?`, x.shows.length ? `Mostly in the evening: ${x.starts} on the Mondays listed. Each show's finish time is in the table, worked out from its running time.` : `No Monday performances are listed yet.`]
    ],
    city: {
      london: {
        showOff: true,
        intro: (area, n) => `Most ${area} shows play on Monday: in London, Sunday is the usual day off. These are the shows that play on the next ${n} Mondays, with start times and roughly when they finish, from the sellers' current listings, followed by the shows that take Monday off. Tap a show for its tickets and other dates, or let the planner build your trip around your Monday.`,
        faq: (area, x) => [
          [`Which ${area} shows play on Mondays?`, x.shows.length ? `${x.shows.length} show${x.shows.length === 1 ? " plays" : "s play"} on at least one of the next ${x.listedDays.length} Monday${x.listedDays.length === 1 ? "" : "s"} (${x.when}): ${x.names}.` : `No ${area} shows are listed on the next ${x.listedDays.length} Monday${x.listedDays.length === 1 ? "" : "s"}.`],
          [`Are ${area} shows on on Mondays?`, `Yes, most are. ${area} shows usually play Monday to Saturday, often with matinees on Wednesday or Thursday and Saturday, and take Sunday off. A few, mostly family shows that play on Sunday, take Monday off instead. Holiday weeks change the pattern, so check your exact date.`],
          [`Which ${area} shows don't play on Mondays?`, x.off.length ? `On the Mondays listed, ${andList(x.off.slice(0, 20))}${x.off.length > 20 ? ` and ${x.off.length - 20} more` : ""} ${x.off.length === 1 ? "has" : "have"} no Monday performance, though ${x.off.length === 1 ? "it plays" : "they play"} on other days of the same weeks.` : `Every show listed in those weeks plays on at least one of the Mondays shown.`],
          [`What time do Monday shows start?`, x.shows.length ? `Mostly in the evening: ${x.starts} on the Mondays listed. Each show's finish time is in the table, worked out from its running time.` : `No Monday performances are listed yet.`]
        ]
      }
    }
  },
  [SUNDAY_SLUG]: {
    cities: SUNDAY_CITIES, dates: now => nextSundays(now), keep: () => true,
    day: "Sunday", days: "Sundays", timesHead: "Sunday times", glanceHead: ["Sunday", "Shows", "Matinees"], crumb: "Sundays",
    title: (area, month) => `${area} Shows on Sundays: What Plays & When (${month})`, h1: area => `${area} shows on Sundays`, lead: "Sunday listings",
    intro: (area, n) => `Sunday is the usual day off in the ${area}, but a good number of shows do play, mostly in the afternoon. These are the ones on the next ${n} Sundays, with start times and roughly when they finish, from the sellers' current listings. Tap a show for its tickets and other dates, or let the planner build your trip around your Sunday.`,
    unavailable: "The Sunday listings aren't available right now.", plan: "Plan a trip with a Sunday in it", tableHead: area => `${area} shows on Sundays`,
    description: (area, n, when, names) => `${n} ${area} shows play on Sundays (${when}): ${names} Start and finish times.`,
    emptyDescription: (area, n) => `Which ${area} shows play on Sundays: start and finish times for the next ${n} Sundays.`,
    faq: (area, x) => [
      [`Which ${area} shows play on Sundays?`, x.shows.length ? `${x.shows.length} show${x.shows.length === 1 ? " plays" : "s play"} on at least one of the next ${x.listedDays.length} Sunday${x.listedDays.length === 1 ? "" : "s"} (${x.when}): ${x.names}.${x.every.length && x.listedDays.length > 1 ? ` ${x.every.length} of them play every one of those Sundays.` : ""}` : `No ${area} shows are listed on the next ${x.listedDays.length} Sunday${x.listedDays.length === 1 ? "" : "s"}.`],
      [`Are ${area} theatres open on Sundays?`, `Some are. Most ${area} shows play Monday to Saturday and take Sunday off, but the shows above play on the Sundays listed, mostly as matinees. Holiday weeks change the pattern, so check your exact date.`],
      [`What time do Sunday shows start?`, x.shows.length ? `${x.starts} on the Sundays listed${x.eveCount ? "" : ", all of them in the afternoon"}. Each show's finish time is in the table, worked out from its running time.` : `No Sunday performances are listed yet.`]
    ]
  },
  [SUNDAY_EVENING_SLUG]: {
    cities: SUNDAY_EVENING_CITIES, dates: now => nextSundays(now), keep: time => !isMatinee(time),
    day: "Sunday evening", days: "Sunday evenings", timesHead: "Sunday evening times", glanceHead: ["Sunday", "Evening shows"], crumb: "Sunday evening",
    title: (area, month) => `${area} Shows on Sunday Evening: What Plays & When (${month})`, h1: area => `${area} shows on Sunday evening`, lead: "Sunday evening listings",
    intro: (area, n) => `Many ${area} shows end their week with a Sunday matinee and have no Sunday evening performance. These are the ones that play on Sunday evening (from 5 pm) on the next ${n} Sundays, with start times and roughly when they finish, from the sellers' current listings. Tap a show for its tickets and other dates, or let the planner build your trip around your Sunday.`,
    unavailable: "The Sunday listings aren't available right now.", plan: "Plan a trip with a Sunday in it", tableHead: area => `${area} shows on Sunday evening`,
    description: (area, n, when, names) => `${n} ${area} shows play on Sunday evening (${when}): ${names} Start and finish times.`,
    emptyDescription: (area, n) => `Which ${area} shows play on Sunday evening: start and finish times for the next ${n} Sundays.`,
    faq: (area, x) => [
      [`Which ${area} shows play on Sunday evening?`, x.shows.length ? `${x.shows.length} show${x.shows.length === 1 ? " plays" : "s play"} on at least one of the next ${x.listedDays.length} Sunday evening${x.listedDays.length === 1 ? "" : "s"} (${x.when}): ${x.names}.${x.every.length && x.listedDays.length > 1 ? ` ${x.every.length} of them play every one of those Sunday evenings.` : ""}` : `No ${area} shows are listed on the next ${x.listedDays.length} Sunday evening${x.listedDays.length === 1 ? "" : "s"}.`],
      [`Are there ${area} shows on Sunday night?`, x.shows.length ? `Yes, but fewer than on other evenings: many shows play only a Sunday matinee and then take Monday off. The shows above play on the Sunday evenings listed. Holiday weeks change the pattern, so check your exact date.` : `None are listed on the Sundays shown yet. Many shows play only a Sunday matinee, so check again closer to your date.`],
      [`What time do Sunday evening shows start?`, x.shows.length ? `${x.starts} on the Sundays listed. Each show's finish time is in the table, worked out from its running time.` : `No Sunday evening performances are listed yet.`]
    ]
  }
};
export function renderMondays(citySlug, weeks, opts = {}) { return renderWeekdayPage(MONDAY_SLUG, citySlug, weeks, opts); }
export function renderSundayEvenings(citySlug, weeks, opts = {}) { return renderWeekdayPage(SUNDAY_EVENING_SLUG, citySlug, weeks, opts); }
export function renderSundays(citySlug, weeks, opts = {}) { return renderWeekdayPage(SUNDAY_SLUG, citySlug, weeks, opts); }
function renderWeekdayPage(slug, citySlug, weeks, opts = {}) {
  const base = WEEKDAY_PAGES[slug];
  const c = CITIES[citySlug];
  if (!base || !c || !base.cities.includes(citySlug)) return null;
  const P = { ...base, ...((base.city && base.city[citySlug]) || {}) };
  const now = opts.now || new Date();
  const area = AREA[citySlug];
  const dates = P.dates(now);
  const sources = (weeks || []).filter(d => d && d.schedule);
  const dataFor = d => sources.find(x => d >= x.start && d <= x.end) || null;
  const ignored = ignoredListingKeys(citySlug);
  const venueOf = new Map(sources.flatMap(x => (x.shows || []).map(s => [s.name, s.venue || ""])));
  const rowsOn = d => {
    const data = dataFor(d);
    if (!data) return null; // not listed yet
    const rows = new Map();
    for (const [name, time] of data.schedule[d] || []) {
      if (!/^\d{2}:\d{2}$/.test(time) || !P.keep(time)) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      const k = `${g ? g.id : key(name)}|${time}`;
      if (rows.has(k)) continue;
      const v = venueOf.get(name) || "";
      rows.set(k, { g, id: g ? g.id : key(name), name, title: g?.title || cleanListingName(name) || name, date: d, time,
        venue: g?.venue || (GENERIC_VENUE.test(v) ? "" : v), mins: g && g.parts !== 2 ? runtimeMinutes(g.runtime) : 0 });
    }
    return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  };
  const days = dates.map(d => ({ date: d, rows: rowsOn(d) })).map(x => ({ ...x, listed: x.rows !== null }));
  const listedDays = days.filter(x => x.listed);
  const listed = listedDays.length > 0;
  const shortDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const showLink = r => r.g ? `<a href="/${citySlug}/${esc(r.g.id)}/" translate="no">${esc(r.title)}</a>` : `<span translate="no">${esc(r.title)}</span>`;
  const venueText = v => String(v || "").replace(/\s*·\s*Off-(Broadway|West End)$/, "");

  // One row per show: its times on that day and which of the listed dates it plays.
  const byShow = new Map();
  for (const x of listedDays) for (const r of x.rows) {
    const s = byShow.get(r.id) || { r, times: new Set(), on: new Set() };
    s.times.add(r.time); s.on.add(x.date); byShow.set(r.id, s);
  }
  const shows = [...byShow.values()].sort((a, b) => b.on.size - a.on.size || [...a.times].sort()[0].localeCompare([...b.times].sort()[0]) || a.r.title.localeCompare(b.r.title));
  const every = shows.filter(s => s.on.size === listedDays.length);
  const timesText = s => [...s.times].sort().map(t => `${clock(t)}${s.r.mins ? ` (ends about ${clock(addMin(t, s.r.mins))})` : ""}`).join(", ");
  const onText = s => s.on.size === listedDays.length ? (listedDays.length > 1 ? `all ${listedDays.length} ${P.days}` : "yes") : [...s.on].sort().map(shortDay).join(", ");
  const table = shows.length ? `<div class="card"><table class="hd"><thead><tr><th>Show</th><th>${esc(P.timesHead)}</th><th>Plays on</th><th class="venue">Theatre</th></tr></thead><tbody>${shows.map(s =>
    `<tr><td>${showLink(s.r)}</td><td>${esc(timesText(s))}</td><td class="nw">${esc(onText(s))}</td><td class="venue">${esc(venueText(s.r.venue))}</td></tr>`).join("")}</tbody></table></div>` : "";
  const cols = P.glanceHead.length;
  const perDay = listedDays.map(x => {
    const n = new Set(x.rows.map(r => r.id)).size;
    return `<tr><td class="nw">${esc(longDate(x.date))}</td><td>${n ? `${n} show${n === 1 ? "" : "s"}` : "<b>No shows</b>"}</td>${cols > 2 ? `<td>${x.rows.filter(r => isMatinee(r.time)).length}</td>` : ""}</tr>`;
  }).concat(days.filter(x => !x.listed).map(x => `<tr><td class="nw">${esc(longDate(x.date))}</td><td colspan="${cols - 1}" class="muted">not listed yet</td></tr>`)).join("");
  const glance = `<div class="card"><table class="hd"><thead><tr>${P.glanceHead.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${perDay}</tbody></table></div>`;

  const titles = shows.map(s => s.r.title);
  // Guide shows that play on other days of the same stored weeks but on none of the listed days.
  const offShows = [];
  if (P.showOff && listed) {
    const seen = new Map();
    for (const src of sources) for (const [d, list] of Object.entries(src.schedule || {})) {
      if (dates.includes(d)) continue;
      for (const [name, time] of list || []) {
        if (!/^\d{2}:\d{2}$/.test(String(time))) continue;
        const g = matchListing(citySlug, name);
        if (g && !byShow.has(g.id) && !seen.has(g.id)) seen.set(g.id, g);
      }
    }
    offShows.push(...[...seen.values()].sort((a, b) => a.title.localeCompare(b.title)));
  }
  const offHtml = offShows.length ? `<h2 id="off">${esc(area)} shows with no ${esc(P.day)} performance</h2><p>These play on other days of the same weeks but not on the ${esc(P.days)} listed: ${andList(offShows.map(g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`))}.</p>` : "";
  const faq = !listed ? [] : P.faq(area, { shows, listedDays, every, off: offShows.map(g => g.title), eveCount: shows.filter(s => [...s.times].some(t => !isMatinee(t))).length, when: andList(listedDays.map(x => longDate(x.date))),
    names: `${andList(titles.slice(0, 20))}${titles.length > 20 ? ` and ${titles.length - 20} more` : ""}`,
    starts: andList([...new Set(shows.flatMap(s => [...s.times]))].sort().map(clock)) });
  const faqHtml = faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : "";
  const body = `
<p>${P.intro(esc(area), days.length)}</p>
${listed ? glance : `<div class="card"><p>${P.unavailable} Please try again later, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p></div>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">${esc(P.plan)}</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/${WEEKEND_SLUG}/">This weekend</a><a class="btn" href="/${citySlug}/">All ${esc(area)} shows</a></div>
${newYearLinks(citySlug, now)}
${holidayWeekendLinks(citySlug, now)}
${shows.length ? `<h2 id="shows">${esc(P.tableHead(area))}</h2>${table}` : ""}
${offHtml}
${faqHtml}
<p class="note">Times can change, especially in holiday weeks: check your date and time with the ticket seller before you pay. ${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${slug}/`;
  const month = new Date(now).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = shows.length
    ? P.description(area, shows.length, andList(listedDays.map(x => shortDay(x.date))), `${titles.slice(0, 5).join(", ")}${titles.length > 5 ? "…" : "."}`)
    : P.emptyDescription(area, days.length);
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: P.crumb, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return layout({
    title: P.title(area, month),
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: P.h1(area), lead: listed ? `The next ${days.length} ${P.days} · ${shows.length} show${shows.length === 1 ? "" : "s"}` : P.lead,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: P.crumb }], body, jsonld, noindex: !shows.length
  });
}

// The performances of single days, and their table with ticket buttons (the "this weekend" and
// Martin Luther King weekend pages). sources: stored schedules, any of them null; src: the word the
// ticket links are tagged with.
//   rowsOn(date): that day's performances by start time, or null when no source covers the day.
//   table(rows): the performances as a table.
// SeatPlan's page for a show, looked up by every name the show goes by; "" when SeatPlan doesn't list it.
export function seatPlanFor(citySlug, g, name, spShows) {
  if (!spShows?.length) return "";
  for (const n of [g?.title, ...(g?.match || []), name].filter(Boolean)) {
    const m = matchSeatPlanShow(CITIES[citySlug].data, n, spShows);
    if (m) return m.href;
  }
  return "";
}
function dayListings(citySlug, sources, { spShows, src }) {
  const c = CITIES[citySlug];
  const list = (sources || []).filter(d => d && d.schedule);
  const ignored = ignoredListingKeys(citySlug);
  const venueOf = new Map(list.flatMap(x => (x.shows || []).map(s => [s.name, s.venue || ""])));
  const rowsOn = d => {
    const data = list.find(x => d >= x.start && d <= x.end);
    if (!data) return null;
    const rows = new Map();
    for (const [name, time] of data.schedule[d] || []) {
      if (!/^\d{2}:\d{2}$/.test(time)) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      const k = `${g ? g.id : key(name)}|${time}`;
      if (rows.has(k)) continue;
      const v = venueOf.get(name) || "";
      rows.set(k, { g, id: g ? g.id : key(name), name, title: g?.title || cleanListingName(name) || name, date: d, time,
        venue: g?.venue || (GENERIC_VENUE.test(v) ? "" : v), mins: g && g.parts !== 2 ? runtimeMinutes(g.runtime) : 0 });
    }
    return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  };
  // Ticket buttons, as on the holiday pages: SeatPlan's page for that performance, London Theatre
  // Direct's show page (London), and Ticketmaster's, which the page asks /api/tm-link for and keeps
  // hidden until then. All go through /go, tagged <src>-<show>.
  const spFor = r => {
    const page = seatPlanFor(citySlug, r.g, r.name, spShows);
    return page ? seatPlanPerformanceUrl(page, r.date, r.time) : "";
  };
  const sub = r => `${src}-${r.g ? r.g.id : "show"}`;
  const chips = r => {
    const sp = spFor(r);
    const tm = r.g ? `<a class="chip tm" hidden data-tm="${esc(r.g.title)}" data-date="${esc(r.date)}" data-time="${esc(r.time)}" target="_blank" rel="noopener nofollow sponsored" translate="no">Ticketmaster</a>` : "";
    const spA = sp ? `<a class="chip sp" href="${esc(goPath(sp, sub(r)))}" target="_blank" rel="noopener nofollow sponsored" translate="no">SeatPlan</a>` : "";
    const lt = r.g ? ltdPage(citySlug, r.g) : "";
    const ltA = lt ? `<a class="chip ltd" href="${esc(goPath(lt, sub(r)))}" target="_blank" rel="noopener nofollow sponsored" translate="no">${LTD_NAME}</a>` : "";
    return tm || spA || ltA ? `<span class="sellers">${ltA}${spA}${tm}</span>` : "";
  };
  const tag = r => {
    const k = r.g ? kindOf(r.g) : "musical";
    return [k !== "musical" ? KINDS[k].label : "", r.g?.offBroadway ? "Off-Broadway" : "", r.g?.offWestEnd ? "Off-West End" : ""].filter(Boolean).map(x => ` <span class="tag">${esc(x)}</span>`).join("");
  };
  const table = rows => `<div class="card"><table class="hd"><thead><tr><th>Show</th><th>Starts</th><th>Ends about</th><th class="venue">Theatre</th></tr></thead><tbody>${rows.map(r =>
    `<tr><td>${r.g ? `<a href="/${citySlug}/${esc(r.g.id)}/" translate="no">${esc(r.title)}</a>` : `<span translate="no">${esc(r.title)}</span>`}${tag(r)}${chips(r)}</td><td class="nw">${esc(clock(r.time))}</td><td class="nw">${r.mins ? esc(clock(addMin(r.time, r.mins))) : '<span class="muted">not published</span>'}</td><td class="venue">${esc(r.venue)}</td></tr>`).join("")}</tbody></table></div>`;
  return { rowsOn, table };
}

// ---------- this weekend (15 Dec 2026) ----------
// "west end shows this weekend", "broadway shows this saturday / this sunday" (Phrase Scout, 15 Dec
// 2026: no big site has a dedicated London page for it). Yuval chose it the same day.
// /london/this-weekend/ and /new-york/this-weekend/: every show playing the coming Saturday and
// Sunday (by the city's own clock), matinee and evening, with finish times and ticket buttons, from
// the rolling 7-day schedule the planner and the matinee page use (it always holds the coming
// weekend). On a Sunday "this weekend" is that Sunday alone.
export const WEEKEND_SLUG = "this-weekend";
// /london/this-week/ and /new-york/this-week/ (1 Jan 2027): the week's timetable, in lib/week-page.js.
export const WEEK_SLUG = "this-week";
export function weekendDates(citySlug, now = new Date()) {
  const today = cityClock(citySlug, new Date(now).getTime()).date;
  const dow = new Date(today + "T12:00:00Z").getUTCDay();
  if (dow === 0) return [today];
  const sat = addIso(today, 6 - dow);
  return [sat, addIso(sat, 1)];
}
// data: the rolling schedule (cachedSchedule(city, now)), or null when it can't be read.
// opts.spShows: SeatPlan's show list for SeatPlan buttons; opts.now: for tests.
export function renderWeekend(citySlug, data, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = opts.now || new Date();
  const area = AREA[citySlug];
  const { rowsOn, table } = dayListings(citySlug, [data], { spShows: opts.spShows, src: "weekend" });
  // A Saturday that has already ended in UTC (late Saturday evening in New York) is not in the
  // listings any more: the page then covers the Sunday.
  const dates = weekendDates(citySlug, now).filter(d => !data || !data.start || d >= data.start);
  const days = dates.map(d => {
    const found = rowsOn(d), listed = found !== null, rows = found || [];
    return { date: d, name: weekday(d), listed, rows, mat: rows.filter(r => isMatinee(r.time)), eve: rows.filter(r => !isMatinee(r.time)), shows: new Set(rows.map(r => r.id)).size };
  });
  const listedDays = days.filter(x => x.listed);
  const listed = listedDays.length > 0;
  const all = listedDays.flatMap(x => x.rows);
  const allShows = new Set(all.map(r => r.id)).size;
  const dayText = x => `${x.name} ${longDate(x.date)}`;
  const shortRange = dates.length === 2
    ? `${new Date(dates[0] + "T12:00:00Z").getUTCDate()}–${new Date(dates[1] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`
    : new Date(dates[0] + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const longRange = dates.length === 2 ? `Saturday ${new Date(dates[0] + "T12:00:00Z").getUTCDate()} and Sunday ${longDate(dates[1])}` : `Sunday ${longDate(dates[0])}`;

  const id = x => x.name.toLowerCase();
  const perfText = x => andList([x.mat.length ? `${x.mat.length} matinee${x.mat.length === 1 ? "" : "s"}` : "no matinees", x.eve.length ? `${x.eve.length} evening performance${x.eve.length === 1 ? "" : "s"}` : "no evening performances"]);
  const dayBlocks = listedDays.map(x => `<h2 id="${id(x)}">${esc(dayText(x))}: ${x.shows ? `${x.shows} show${x.shows === 1 ? "" : "s"}` : "no shows"}</h2>${x.rows.length
    ? `<p>${esc(perfText(x))}${x.mat.length + x.eve.length > x.shows ? ` (${x.mat.length + x.eve.length - x.shows === 1 ? "one show plays" : "some shows play"} twice)` : ""}.</p>${x.mat.length ? `<h3 id="${id(x)}-matinees">${esc(x.name)} matinees</h3>${table(x.mat)}` : `<p class="muted">No matinees are listed on ${esc(x.name)}.</p>`}${x.eve.length ? `<h3 id="${id(x)}-evening">${esc(x.name)} evening</h3>${table(x.eve)}` : `<p class="muted">No evening performances are listed on ${esc(x.name)}.</p>`}`
    : `<p>No ${esc(area)} shows are listed on ${esc(dayText(x))}.</p>`}`).join("\n");
  const nav = listedDays.some(x => x.rows.length) ? `<nav class="hdnav" aria-label="Days and times">${listedDays.flatMap(x => [x.mat.length ? `<a href="#${id(x)}-matinees">${esc(x.name)} matinees</a>` : "", x.eve.length ? `<a href="#${id(x)}-evening">${esc(x.name)} evening</a>` : ""]).join("")}</nav>` : "";

  const sat = listedDays.find(x => x.name === "Saturday"), sun = listedDays.find(x => x.name === "Sunday");
  const both = sat && sun ? [...new Set(sat.rows.map(r => r.id))].filter(k => sun.rows.some(r => r.id === k)).length : 0;
  const lastEnd = all.filter(r => r.mins && !isMatinee(r.time)).map(r => addMin(r.time, r.mins)).sort().pop();
  const facts = [
    ...listedDays.map(x => x.rows.length ? `${dayText(x)}: ${x.shows} ${area} show${x.shows === 1 ? "" : "s"}, with ${perfText(x)}.` : `${dayText(x)}: no ${area} shows are listed.`),
    sat && sun && sun.shows < sat.shows ? `Fewer shows play on Sunday (${sun.shows}) than on Saturday (${sat.shows}); many take Sunday${citySlug === "new-york" ? " evening" : ""} off.` : "",
    sat && sun && both ? `${both} show${both === 1 ? " plays" : "s play"} on both days.` : "",
    all.length ? `The earliest show starts at ${clock(all.map(r => r.time).sort()[0])}${lastEnd ? `; the last evening show ends about ${clock(lastEnd)}` : ""}.` : "",
    "Weekend performances sell fastest, so check your date and time with the ticket seller before you pay."
  ].filter(Boolean);

  const listNames = l => { const n = l.map(r => `${r.title} (${clock(r.time)})`); return n.length > 20 ? `${n.slice(0, 20).join(", ")} and ${n.length - 20} more` : andList(n); };
  const faq = !all.length ? [] : [
    [`Which ${area} shows are on this weekend?`, `${allShows} show${allShows === 1 ? "" : "s"} on ${longRange}. ${listedDays.map(x => x.rows.length ? `${dayText(x)}: ${x.shows} show${x.shows === 1 ? "" : "s"}, ${perfText(x)}.` : `${dayText(x)}: none listed.`).join(" ")}`],
    ...listedDays.map(x => [`What ${area} shows are on this ${x.name}?`, x.rows.length ? `On ${dayText(x)}: ${listNames(x.rows)}.` : `No ${area} shows are listed on ${dayText(x)}.`]),
    [`Are there ${area} matinees this weekend?`, listedDays.some(x => x.mat.length) ? listedDays.map(x => x.mat.length ? `${x.name}: ${x.mat.length} matinee${x.mat.length === 1 ? "" : "s"}, the first at ${clock(x.mat[0].time)}.` : `${x.name}: none listed.`).join(" ") : `No matinees are listed this weekend.`],
    ...(lastEnd ? [[`What time do ${area} shows finish this weekend?`, `Matinees ${(() => { const m = all.filter(r => r.mins && isMatinee(r.time)).map(r => addMin(r.time, r.mins)).sort(); return m.length ? `finish between about ${clock(m[0])} and ${clock(m[m.length - 1])}` : "have no published finish times"; })()}; evening shows end by about ${clock(lastEnd)}. Each finish time adds the show's published running time to its start time.`]] : [])
  ];
  const faqHtml = faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : "";
  const updated = data?.refreshedAt ? new Date(data.refreshedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const script = `<script>(function(){${tmFillJs(c.data, "weekend")}tmFill(document.querySelectorAll('a.chip.tm[data-tm]'))})();</script>`;
  const sideLinks = [`<a class="btn" href="/${citySlug}/${WEEK_SLUG}/">The whole week</a>`, `<a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a>`,
    SUNDAY_EVENING_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${SUNDAY_EVENING_SLUG}/">Sunday evening</a>` : "",
    SUNDAY_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${SUNDAY_SLUG}/">On Sundays</a>` : "",
    MONDAY_CITIES.includes(citySlug) ? `<a class="btn" href="/${citySlug}/${MONDAY_SLUG}/">On Mondays</a>` : "",
    `<a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day</a>`].join("");
  const body = `
<p>Every ${esc(area)} show playing ${esc(dates.length === 2 ? "this Saturday and Sunday" : "this Sunday")} (${esc(longRange)}), matinee and evening, with start times and roughly when each finishes. It updates automatically from the same live listings the planner uses, so it always shows the coming weekend.</p>
${listed && all.length ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<div class="card"><p>${listed ? `No ${esc(area)} shows are listed for ${esc(longRange)}.` : "This weekend's listings aren't available right now."} Please try again later, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p></div>`}
${nav}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your weekend</a>${sideLinks}</div>
${newYearLinks(citySlug, now)}
${holidayWeekendLinks(citySlug, now)}
${dayBlocks}
${faqHtml}
<p class="note">${updated ? `Times last checked ${esc(updated)}. ` : ""}They come from public listings and can change, so always confirm with the theatre or ticket seller before booking. Finish times add each show's published running time to the start time. Ticket links go to third-party sellers, and some may be affiliate links that earn us a small commission at no extra cost to you. Musical Trip Planner is a free planning tool, not a ticket seller.</p>
${script}`;
  const canonical = `/${citySlug}/${WEEKEND_SLUG}/`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "This weekend", href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  const description = all.length
    ? `${allShows} ${area} shows this weekend (${listedDays.map(x => `${x.name.slice(0, 3)} ${x.shows}`).join(", ")}): every matinee and evening on ${longRange} with start and finish times and ticket links, updated from live listings.`
    : `Which ${area} shows play this weekend: matinee and evening times with finish times, updated from live listings.`;
  return layout({
    title: `${area} Shows This Weekend (${shortRange}): Times & Tickets`,
    description: description.slice(0, 300), canonical, noindex: !all.length,
    h1: `${area} shows this weekend`, lead: all.length ? `${longRange} · ${allShows} show${allShows === 1 ? "" : "s"}` : longRange,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "This weekend" }], body, jsonld
  });
}

// ---------- Martin Luther King weekend on Broadway (23 Dec 2026) ----------
// "broadway shows mlk weekend", "broadway shows mlk day" (Phrase Scout, 22 Dec 2026: only old articles
// and general guides came up). Yuval's yes on 23 Dec 2026. /new-york/mlk-weekend/: the Saturday, the
// Sunday and the holiday Monday (the third Monday of January), every matinee and evening with finish
// times and ticket buttons. The Monday is the real question: most of Broadway is dark on Mondays, and
// some shows add a performance on the holiday. Which ones is worked out from the listings, by comparing
// it with the Monday before.
//
// ---------- Valentine's and Presidents' Day weekend (28 Dec 2026) ----------
// The same page for the third Monday of February, on Yuval's yes of 28 Dec 2026:
// /new-york/presidents-day-weekend/. In the years when 14 February falls inside that weekend (2027: the
// Sunday) the page leads with Valentine's Day, because "broadway shows valentines day / weekend" is what
// people type (Phrase Scout, 22 Dec 2026). In other years it is about Presidents' Day only.
export const MLK_SLUG = "mlk-weekend";
export const PRESIDENTS_SLUG = "presidents-day-weekend";
export const MLK_CITIES = ["new-york"];
// src: the first word of the ticket clicks' tag and what the page asks /api/tm-link for.
const HOLIDAY_WEEKENDS = {
  mlk: { slug: MLK_SLUG, src: "mlk", month: 1, day: "Martin Luther King Day", weekend: () => "MLK weekend", longName: () => "Martin Luther King weekend", titleName: () => "MLK Weekend" },
  presidents: { slug: PRESIDENTS_SLUG, src: "presidents", month: 2, day: "Presidents' Day",
    // Some new plays are not in the guide (28 Dec 2026: Small Mouth Sounds, which plays that Monday).
    note: "Our listings have Broadway's musicals and many of its plays, but not every play.",
    weekend: v => v ? "Valentine's and Presidents' Day weekend" : "Presidents' Day weekend",
    longName: v => v ? "Valentine's and Presidents' Day weekend" : "Presidents' Day weekend",
    titleName: v => v ? "Valentine's Day Weekend" : "Presidents' Day Weekend" }
};
export const holidayWeekendKey = slug => Object.keys(HOLIDAY_WEEKENDS).find(k => HOLIDAY_WEEKENDS[k].slug === slug) || "";
// { year, dates: [Saturday, Sunday, Monday] } around the month's third Monday: this year's until its Monday
// is over in New York, then next year's.
export function holidayWeekend(which, now = new Date()) {
  const today = cityClock("new-york", new Date(now).getTime()).date;
  const month = String(HOLIDAY_WEEKENDS[which].month).padStart(2, "0");
  for (let year = Number(today.slice(0, 4)); ; year++) {
    const first = `${year}-${month}-01`;
    const monday = addIso(first, ((1 - new Date(first + "T12:00:00Z").getUTCDay() + 7) % 7) + 14);
    if (monday >= today) return { year, dates: [addIso(monday, -2), addIso(monday, -1), monday] };
  }
}
export const mlkWeekend = (now = new Date()) => holidayWeekend("mlk", now);
const valentinesIn = w => w.dates.includes(`${w.year}-02-14`);
// The page's address while the weekend is within the listings' reach (as the holiday day pages: 8 weeks).
export function holidayWeekendUrls(which, now = new Date(), withinDays = 56) {
  const w = holidayWeekend(which, now);
  if ((Date.parse(w.dates[0] + "T12:00:00Z") - new Date(now).getTime()) / 86400000 > withinDays) return [];
  return MLK_CITIES.map(citySlug => ({ citySlug, url: `/${citySlug}/${HOLIDAY_WEEKENDS[which].slug}/`, ...w }));
}
export const mlkWeekendUrls = (now, withinDays) => holidayWeekendUrls("mlk", now, withinDays);
const weekendRange = dates => `${new Date(dates[0] + "T12:00:00Z").getUTCDate()}–${longDate(dates[2])}`;
// One line for the related pages, only while the page is in season; empty for other cities.
function holidayWeekendLink(which, citySlug, now) {
  const w = holidayWeekendUrls(which, now).find(x => x.citySlug === citySlug);
  return w ? `<p class="mlk-link card">In New York for ${esc(HOLIDAY_WEEKENDS[which].longName(valentinesIn(w)))} (${esc(weekendRange(w.dates))})? See <a href="${w.url}">which Broadway shows play on Saturday, Sunday and the holiday Monday</a>, with finish times.</p>` : "";
}
export const mlkLink = (citySlug, now = new Date()) => holidayWeekendLink("mlk", citySlug, now);
export const presidentsLink = (citySlug, now = new Date()) => holidayWeekendLink("presidents", citySlug, now);
export const holidayWeekendLinks = (citySlug, now = new Date()) => [mlkLink(citySlug, now), presidentsLink(citySlug, now)].filter(Boolean).join("\n");

// weeks: [the stored schedule for the week with the Saturday and Sunday, the one for the week that
// starts on the holiday Monday] (either may be null). opts.spShows: SeatPlan's show list for SeatPlan
// buttons. opts.now: for tests.
export const renderMlkWeekend = (citySlug, weeks, opts = {}) => renderHolidayWeekend("mlk", citySlug, weeks, opts);
export function renderHolidayWeekend(which, citySlug, weeks, opts = {}) {
  const c = CITIES[citySlug];
  const cfg = HOLIDAY_WEEKENDS[which];
  if (!c || !cfg || !MLK_CITIES.includes(citySlug)) return null;
  const now = opts.now || new Date();
  const area = AREA[citySlug];
  const w = holidayWeekend(which, now), { year, dates } = w;
  const valentines = valentinesIn(w), valentine = valentines ? `${year}-02-14` : "";
  const weekendName = cfg.weekend(valentines);
  // The special days' names, for the headings and the table.
  const special = d => [d === valentine ? "Valentine's Day" : "", d === dates[2] ? cfg.day : ""].filter(Boolean).join(", ");
  const monday = dates[2];
  const today = cityClock(citySlug, new Date(now).getTime()).date;
  const sources = (weeks || []).filter(d => d && d.schedule);
  const { rowsOn, table } = dayListings(citySlug, sources, { spShows: opts.spShows, src: cfg.src });
  const count = rows => new Set(rows.map(r => r.id)).size;
  const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
  // Days that are over are left out once the weekend has begun.
  const days = dates.filter(d => d >= today).map(d => {
    const rows = rowsOn(d);
    return { date: d, name: weekday(d), text: `${weekday(d)} ${longDate(d)}`, listed: rows !== null, rows: rows || [],
      mat: (rows || []).filter(r => isMatinee(r.time)), eve: (rows || []).filter(r => !isMatinee(r.time)), shows: count(rows || []) };
  });
  const listedDays = days.filter(x => x.listed);
  const all = listedDays.flatMap(x => x.rows);
  const allShows = count(all);
  const mon = listedDays.find(x => x.date === monday);
  // Shows on the holiday Monday that have no performance on the Monday before: the holiday extras.
  const before = rowsOn(addIso(monday, -7));
  const titlesOf = rows => [...new Map(rows.map(r => [r.id, r.title])).values()].sort((a, b) => a.localeCompare(b));
  const usual = new Set((before || []).map(r => r.id));
  const extra = mon && before && before.length ? titlesOf(mon.rows.filter(r => !usual.has(r.id))) : [];
  const extraText = extra.length ? `${andList(extra)} ${extra.length === 1 ? "plays" : "play"} on the holiday Monday but not on the Monday before.` : "";
  const range = `Saturday ${new Date(dates[0] + "T12:00:00Z").getUTCDate()} to Monday ${longDate(monday)} ${year}`;
  const perfText = x => andList([x.mat.length ? plural(x.mat.length, "matinee") : "no matinees", x.eve.length ? plural(x.eve.length, "evening performance") : "no evening performances"]);
  const listNames = l => { const n = l.map(r => `${r.title} (${r.g?.offBroadway ? "Off-Broadway, " : ""}${clock(r.time)})`); return n.length > 20 ? `${n.slice(0, 20).join(", ")} and ${n.length - 20} more` : andList(n); };
  const lastEnd = x => x.rows.filter(r => r.mins && r.time >= "17:00").map(r => toMin(r.time) + r.mins).sort((a, b) => b - a)[0];

  // Valentine's Day, when it is one of the days: what plays that evening, the question people bring.
  const val = valentine && listedDays.find(x => x.date === valentine && x.rows.length);
  const valText = val ? `Valentine's Day is ${val.name === "Monday" ? "the holiday Monday" : `the ${val.name}`}: ${plural(count(val.eve), "show has", "shows have")} an evening performance and ${count(val.mat)} ${count(val.mat) === 1 ? "has" : "have"} a matinee.` : "";

  // "Most shows are off on Monday" is only said while the listings bear it out.
  const mostOff = !!(mon && listedDays.length > 1 && mon.shows * 2 < allShows);
  const perDay = (x, i) => `${i ? x.shows || "none" : plural(x.shows, "show")} on ${x.date === monday ? "the holiday Monday" : x.name}`;

  const id = x => x.name.toLowerCase();
  const glance = `<div class="card"><table class="hd"><thead><tr><th>Day</th><th>Shows</th><th>Matinees</th><th>Evening</th></tr></thead><tbody>${days.map(x => {
    const label = `${esc(x.text)}${special(x.date) ? `<br><span class="muted">${esc(special(x.date))}</span>` : ""}`;
    if (!x.listed) return `<tr><td>${label}</td><td colspan="3" class="muted">not listed yet</td></tr>`;
    if (!x.rows.length) return `<tr><td>${label}</td><td colspan="3"><b>No shows</b></td></tr>`;
    return `<tr><td>${label}</td><td><a href="#${id(x)}">${x.shows}</a></td><td>${x.mat.length}</td><td>${x.eve.length}</td></tr>`;
  }).join("")}</tbody></table></div>`;
  const facts = [
    mon ? (mon.rows.length ? `${plural(mon.shows, "show plays", "shows play")} on ${cfg.day}, ${mon.text}: ${listNames(mon.rows)}.` : `No ${area} shows are listed on ${cfg.day}, ${mon.text}.`) : "",
    valText,
    extraText,
    mostOff ? "Monday is the usual day off on Broadway, so there is far more to choose from earlier in the weekend." : "",
    cfg.note || "",
    "Holiday weekends sell fast and schedules can change, so check your date and time with the ticket seller before you pay."
  ].filter(Boolean);
  const dayBlocks = listedDays.map(x => `<h2 id="${id(x)}">${esc(x.text)}${special(x.date) ? ` (${esc(special(x.date))})` : ""}: ${x.shows ? plural(x.shows, "show") : "no shows"}</h2>${x.rows.length
    ? `<p>${esc(perfText(x))}.${x.date === monday && extraText ? ` ${esc(extraText)}` : ""}</p>${x.mat.length ? `<h3 id="${id(x)}-matinees">${esc(x.name)} matinees</h3>${table(x.mat)}` : ""}${x.eve.length ? `<h3 id="${id(x)}-evening">${esc(x.name)} evening</h3>${table(x.eve)}` : ""}`
    : `<p>No ${esc(area)} shows are listed on ${esc(x.text)}.</p>`}`).join("\n");
  const nav = all.length ? `<nav class="hdnav" aria-label="Days and times">${listedDays.flatMap(x => [x.mat.length ? `<a href="#${id(x)}-matinees">${esc(x.name)} matinees</a>` : "", x.eve.length ? `<a href="#${id(x)}-evening">${esc(x.name)} evening</a>` : ""]).join("")}</nav>` : "";

  const faq = !all.length ? [] : [
    ...(mon ? [
      [`Which ${area} shows play on ${cfg.day} ${year}?`, mon.rows.length ? `On ${mon.text} ${year}: ${listNames(mon.rows)}.${extraText ? ` ${extraText}` : ""}` : `No ${area} shows are listed on ${mon.text} ${year}.`],
      [`Is Broadway closed on ${cfg.day}?`, mon.rows.length ? `No${mostOff ? ", but most shows are off: Monday is the usual day off on Broadway" : ""}. ${plural(mon.shows, "show is", "shows are")} listed on ${mon.text}.` : `No shows are listed that day. Monday is the usual day off on Broadway.`],
      ...(mon.rows.length ? [[`Are there ${area} matinees on ${cfg.day}?`, mon.mat.length ? `Yes, ${mon.mat.length}: ${listNames(mon.mat)}.` : `No matinees are listed on ${mon.text}; ${plural(mon.eve.length, "evening performance is", "evening performances are")}.`]] : [])
    ] : []),
    ...(val ? [
      [`Which ${area} shows play on Valentine's Day ${year}?`, `On ${val.text} ${year}, ${plural(val.shows, "show has", "shows have")} at least one performance: ${perfText(val)}. The full list, with start and finish times, is above.`],
      [`Which ${area} shows have an evening performance on Valentine's Day?`, val.eve.length ? `On ${val.text}: ${listNames(val.eve)}.` : `No evening performances are listed on ${val.text}.`]
    ] : []),
    [`How many ${area} shows play on ${weekendName} ${year}?`, `${plural(allShows, "show has", "shows have")} at least one performance. ${listedDays.map(x => x.rows.length ? `${x.text}: ${plural(x.shows, "show")}, ${perfText(x)}.` : `${x.text}: none listed.`).join(" ")}`],
    ...(listedDays.some(x => lastEnd(x)) ? [[`What time do ${area} shows finish on ${weekendName}?`, `${listedDays.filter(x => lastEnd(x)).map(x => `On ${x.name} the last evening show ends at about ${clock(addMin("00:00", lastEnd(x)))}.`).join(" ")} Each finish time adds the show's published running time to its start time; a few shows have not published one.`]] : [])
  ];
  const updated = sources.map(x => x.refreshedAt).filter(Boolean).sort()[0];
  const updatedText = updated ? new Date(updated).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const script = `<script>(function(){${tmFillJs(c.data, cfg.src)}tmFill(document.querySelectorAll('a.chip.tm[data-tm]'))})();</script>`;
  const month = monthPageMonths(new Date(now)).find(m => m.month === cfg.month && m.year === year);
  const body = `
<p>Every ${esc(area)} show in our listings from ${esc(range)}, matinee and evening, with start times and roughly when each finishes. The Monday is a public holiday${mostOff ? ": most shows still take it off, but some play" : ""}.</p>
${all.length ? `${glance}<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<p class="note">Performances for ${esc(range)} aren't listed yet. Listings usually appear about eight weeks ahead; check back closer to the date, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p>`}
${nav}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your weekend</a><a class="btn" href="/${citySlug}/${MONDAY_SLUG}/">${esc(area)} on Mondays</a><a class="btn" href="/${citySlug}/${TWO_SHOWS_SLUG}/">Two shows in one day</a>${month ? `<a class="btn" href="/${citySlug}/${month.slug}/">${esc(area)} in ${longDate(monday).split(" ")[1]} ${year}</a>` : ""}<a class="btn" href="/${citySlug}/">All ${esc(area)} shows</a></div>
${dayBlocks}
${faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : ""}
<p class="note">${updatedText ? `Times last checked ${esc(updatedText)}. ` : ""}They come from the same live listings the planner uses and can change, especially on holiday weekends. Finish times add each show's published running time to the start time. Ticket links go to third-party sellers, and some may be affiliate links that earn us a small commission at no extra cost to you. Musical Trip Planner is a free planning tool, not a ticket seller.</p>
${script}`;
  const canonical = `/${citySlug}/${cfg.slug}/`;
  const crumb = `${weekendName[0].toUpperCase()}${weekendName.slice(1)} ${year}`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: crumb, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return layout({
    title: `${area} Shows ${cfg.titleName(valentines)} ${year} (${weekendRange(dates).replace(/(\d+ [A-Z][a-z]{2})[a-z]+$/, "$1")}): Times & Tickets`,
    description: (all.length ? `${area} shows on ${cfg.longName(valentines)} ${year}: ${andList(listedDays.map(perDay))}${mon && mon.rows.length ? ` (${mon.shows > 5 ? `${titlesOf(mon.rows).slice(0, 5).join(", ")} and more` : andList(titlesOf(mon.rows))})` : ""}. Start and finish times with ticket links.`
      : `${area} shows on ${cfg.longName(valentines)} ${year}: times are listed about eight weeks ahead.`).slice(0, 300),
    canonical, noindex: !all.length,
    h1: `${area} shows on ${weekendName} ${year}`, lead: `${range}${all.length ? ` · ${plural(allShows, "show")}` : ""}`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: crumb }], body, jsonld
  });
}

// ---------- closing soon ----------
// "When is the last performance of <show>?" / "<city> shows closing soon" (Audience Researcher,
// 1 and 5 Dec 2026: the top gap; about 25 shows in the guide end by the end of February). One page
// per city lists the shows with an announced last date (limitedRun with a bookingUntil) in the next
// 90 days, soonest first, and links each show page, where the last performances can be booked.
// Open-ended shows are left out on purpose: their bookingUntil is how far ahead tickets are sold,
// not a closing date.
export const CLOSING_SOON_SLUG = "closing-soon";
export const CLOSING_SOON_DAYS = 90;
export function closingSoon(citySlug, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const until = new Date(now + CLOSING_SOON_DAYS * 86400000).toISOString().slice(0, 10);
  return guide(citySlug)
    .filter(g => !g.closed && g.limitedRun && g.bookingUntil && g.bookingUntil >= today && g.bookingUntil <= until)
    .map(g => ({ g, days: Math.round((Date.parse(g.bookingUntil + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 86400000) }))
    .sort((a, b) => a.g.bookingUntil.localeCompare(b.g.bookingUntil) || a.g.title.localeCompare(b.g.title));
}
export function renderClosingSoon(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = opts.now ?? Date.now();
  const area = AREA[citySlug];
  const rows = closingSoon(citySlug, now);
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : "", g.status === "upcoming" ? "short season, not opened yet" : ""].filter(Boolean).join(" · ");
  const left = d => d === 0 ? "today" : d === 1 ? "tomorrow" : d < 14 ? `in ${d} days` : `in ${Math.round(d / 7)} weeks`;
  const fullDate = iso => `${fmtDate(iso)} ${iso.slice(0, 4)}`;
  const monthOf = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const months = [];
  for (const r of rows) { const m = monthOf(r.g.bookingUntil); (months.find(x => x.m === m) || months[months.push({ m, list: [] }) - 1]).list.push(r); }
  const tables = months.map(({ m, list }) => `<h2>Closing in ${esc(m)}</h2>
<div class="card"><table><thead><tr><th>Show</th><th>Last performance</th><th class="nw">Ends</th><th class="venue">Type</th></tr></thead><tbody>${list.map(r =>
    `<tr><td>${link(r.g)}<br><span class="muted" translate="no">${esc(String(r.g.venue || "").replace(/\s*·\s*Off-(Broadway|West End)$/, ""))}</span></td><td class="nw">${esc(fullDate(r.g.bookingUntil))}</td><td class="nw">${esc(left(r.days))}</td><td class="venue">${esc(kindText(r.g))}</td></tr>`).join("")}</tbody></table></div>`).join("\n");
  const in30 = rows.filter(r => r.days <= 30);
  const faq = [];
  if (rows.length) faq.push([`Which ${area} shows are closing soon?`, `${rows.length} show${rows.length === 1 ? " has" : "s have"} an announced last performance in the next ${CLOSING_SOON_DAYS} days. The first to close: ${andList(rows.filter(r => r.g.bookingUntil === rows[0].g.bookingUntil).map(r => r.g.title))} (${fullDate(rows[0].g.bookingUntil)}).${in30.length > 1 ? ` ${in30.length} close within the next 30 days: ${andList(in30.map(r => r.g.title))}.` : ""}`]);
  const venueOf = g => String(g.venue || "").replace(/\s*·\s*Off-(Broadway|West End)$/, "");
  for (const r of rows.slice(0, 8)) faq.push([`When is the last performance of ${r.g.title}?`, `${r.g.title} is due to play its last ${r.g.offBroadway ? "Off-Broadway" : r.g.offWestEnd ? "Off-West End" : area} performance on ${fullDate(r.g.bookingUntil)}${venueOf(r.g) ? ` at the ${venueOf(r.g).replace(/^the\s+/i, "")}` : ""}. Runs are sometimes extended, so check the date with the seller before you book.`]);
  faq.push([`Can a closing date change?`, `Yes. Productions often extend, and occasionally close early. The dates here are the last performances announced when we last checked; each show page lists the performances still on sale.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const body = `
<p>Every ${esc(area)} show in our guide with an announced last performance in the next ${CLOSING_SOON_DAYS} days, soonest first. Tap a show for its remaining matinee and evening times, finish times and ticket links, or let the planner fit the last chances into your trip.</p>
${rows.length ? `<div class="card"><ul style="margin:0;padding-left:20px"><li><b>${rows.length}</b> show${rows.length === 1 ? "" : "s"} close${rows.length === 1 ? "s" : ""} in the next ${CLOSING_SOON_DAYS} days.</li>${in30.length ? `<li><b>${in30.length}</b> of them within 30 days.</li>` : ""}<li>Dates are the last performances announced so far; runs are sometimes extended.</li></ul></div>` : `<div class="card"><p>No show in our ${esc(c.short)} guide has an announced last performance in the next ${CLOSING_SOON_DAYS} days.</p></div>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan a trip around the last chances</a><a class="btn" href="/${citySlug}/matinees/">${esc(area)} matinees by day</a><a class="btn" href="/${citySlug}/running-times/">Running times</a><a class="btn" href="/${citySlug}/${COMING_SOON_SLUG}/">Coming soon</a></div>
${newYearLinks(citySlug, now)}
${tables}
${faqHtml}
<p class="note">${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${CLOSING_SOON_SLUG}/`;
  const month = new Date(now).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const description = rows.length
    ? `${rows.length} ${area} shows closing in the next ${CLOSING_SOON_DAYS} days, soonest first: ${rows.slice(0, 4).map(r => `${r.g.title} (${fmtDate(r.g.bookingUntil).replace(/^\w+ /, "")})`).join(", ")}${rows.length > 4 ? "…" : "."} Last performances and ticket links.`
    : `${area} shows closing soon: none announced in the next ${CLOSING_SOON_DAYS} days. Plan your trip with every show's times.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Closing soon", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  if (rows.length) jsonld.push({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${r.g.id}/`, name: r.g.title })) });
  return layout({
    title: `${area} Shows Closing Soon: Last Performances (${month})`,
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: `${area} shows closing soon`, lead: `Last performances in the next ${CLOSING_SOON_DAYS} days · ${rows.length} show${rows.length === 1 ? "" : "s"}`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Closing soon" }], body, jsonld
  });
}

// ---------- coming soon ----------
// "New West End shows 2027", "upcoming Broadway shows" (Yuval, 21 Dec 2026: "shouldnt we build pages
// of 'coming up on West End' 'Coming up on Broadway'"; Phrase Scout saw "west end shows for 2027" and
// "broadway shows for 2027" in Google's suggestions on 15 Dec). One page per city lists every show in
// the guide marked upcoming, grouped by the month of its first performance. It reads the same show
// data Show-Data Keeper keeps, so a show leaves the page once it is switched to running.
export const COMING_SOON_SLUG = "coming-soon";
export function comingSoon(citySlug, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  return guide(citySlug)
    .filter(g => g.status === "upcoming" && !g.closed && !(g.bookingUntil && g.bookingUntil < today))
    .map(g => ({ g, start: firstDate(g) }))
    .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999") || a.g.title.localeCompare(b.g.title));
}
export function renderComingSoon(citySlug, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = opts.now ?? Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const area = AREA[citySlug];
  const where = citySlug === "london" ? "in the West End" : "on Broadway";
  const rows = comingSoon(citySlug, now);
  const started = rows.filter(r => r.start && r.start <= today);
  const ahead = rows.filter(r => r.start && r.start > today);
  const undated = rows.filter(r => !r.start);
  const venueOf = g => String(g.venue || "").replace(/\s*·\s*Off-(Broadway|West End)$/, "");
  const link = g => `<a href="/${citySlug}/${esc(g.id)}/" translate="no">${esc(g.title)}</a>`;
  const kindText = g => [KINDS[kindOf(g)].label, g.offBroadway ? "Off-Broadway" : "", g.offWestEnd ? "Off-West End" : "", g.limitedRun ? "limited run" : ""].filter(Boolean).join(" · ");
  const day = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const monthOf = iso => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  const runText = g => g.limitedRun && g.bookingUntil ? `Until ${day(g.bookingUntil)}` : g.bookingUntil ? `Booking until ${day(g.bookingUntil)}` : "Open run";
  const table = (list, head, dateOf) => `<div class="card"><table><thead><tr><th>Show</th><th class="nw">${esc(head)}</th><th class="nw">Run</th><th class="venue">Type</th></tr></thead><tbody>${list.map(r =>
    `<tr><td>${link(r.g)}<br><span class="muted" translate="no">${esc(venueOf(r.g))}</span>${r.g.blurb ? `<br><span class="muted" style="font-size:14px">${esc(r.g.blurb)}</span>` : ""}</td><td class="nw">${esc(dateOf(r))}</td><td class="nw">${esc(runText(r.g))}</td><td class="venue">${esc(kindText(r.g))}</td></tr>`).join("")}</tbody></table></div>`;
  const months = [];
  for (const r of ahead) { const m = monthOf(r.start); (months.find(x => x.m === m) || months[months.push({ m, list: [] }) - 1]).list.push(r); }
  const tables = [
    started.length ? `<h2 id="just-started">Just started</h2>${table(started, "First performance", r => day(r.start))}` : "",
    ...months.map(({ m, list }) => `<h2>Opening in ${esc(m)}</h2>${table(list, "First performance", r => day(r.start))}`),
    undated.length ? `<h2 id="date-tba">Date not announced yet</h2>${table(undated, "When", r => r.g.dates || "To be announced")}` : ""
  ].filter(Boolean).join("\n");
  const years = [...new Set(ahead.map(r => r.start.slice(0, 4)))].sort();
  const yearText = years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : years[0] || today.slice(0, 4);
  const musicals = rows.filter(r => kindOf(r.g) === "musical");
  const faq = [];
  if (rows.length) faq.push([`What new shows are coming ${where}?`, `Our guide has ${rows.length} ${area} show${rows.length === 1 ? "" : "s"} that ${rows.length === 1 ? "has" : "have"} not opened yet${musicals.length ? `, ${musicals.length} of them musicals` : ""}.${ahead.length ? ` The next to start: ${andList(ahead.filter(r => r.start === ahead[0].start).map(r => r.g.title))} (${day(ahead[0].start)}).` : ""}`]);
  if (musicals.length) faq.push([`Which new musicals are coming ${where}?`, `${andList(musicals.slice(0, 12).map(r => r.g.title))}${musicals.length > 12 ? ` and ${musicals.length - 12} more` : ""}.`]);
  for (const r of ahead.slice(0, 6)) faq.push([`When does ${r.g.title} start ${where}?`, `${r.g.title} is due to play its first ${r.g.offBroadway ? "Off-Broadway" : r.g.offWestEnd ? "Off-West End" : area} performance on ${day(r.start)}${venueOf(r.g) ? ` at the ${venueOf(r.g).replace(/^the\s+/i, "")}` : ""}${r.g.limitedRun && r.g.bookingUntil ? `, for a limited run until ${day(r.g.bookingUntil)}` : ""}.`]);
  faq.push([`Can I book a show before it opens?`, `Usually, yes: most productions sell tickets months ahead, and the first weeks are often previews. Each show page has the ticket links once performances are on sale, and the planner shows what plays on each day of your trip.`]);
  const faqHtml = `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>`;
  const body = `
<p>Every new ${esc(area)} show in our guide that has not opened yet, by the month it starts. Tap a show for its dates, theatre and ticket links, or let the planner show what plays on each day of your trip.</p>
${rows.length ? `<div class="card"><ul style="margin:0;padding-left:20px"><li><b>${rows.length}</b> show${rows.length === 1 ? "" : "s"} coming soon${musicals.length ? `, <b>${musicals.length}</b> of them musicals` : ""}.</li>${ahead.length ? `<li>Next to start: ${andList(ahead.filter(r => r.start === ahead[0].start).map(r => link(r.g)))} on ${esc(day(ahead[0].start))}.</li>` : ""}<li>Dates are the ones announced so far; first dates often include previews.</li></ul></div>` : `<div class="card"><p>No new show in our ${esc(c.short)} guide is waiting to open right now.</p></div>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} theatre trip</a><a class="btn" href="/${citySlug}/${CLOSING_SOON_SLUG}/">Closing soon</a><a class="btn" href="/${citySlug}/">All ${esc(c.hub)}</a></div>
${tables}
${faqHtml}
<p class="note">Dates are the ones announced when we last checked; openings move and runs extend. Check your date with the ticket seller before you pay. ${esc(DISCLAIMER)}</p>`;
  const canonical = `/${citySlug}/${COMING_SOON_SLUG}/`;
  const description = rows.length
    ? `${rows.length} new ${area} shows coming soon, by opening date: ${[...ahead, ...undated, ...started].slice(0, 4).map(r => `${r.g.title}${r.start ? ` (${fmtDate(r.start).replace(/^\w+ /, "")})` : ""}`).join(", ")}${rows.length > 4 ? "…" : "."} First performances, theatres and tickets.`
    : `New ${area} shows coming soon: none waiting to open in our guide right now. Plan your trip with every show's times.`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: "Coming soon", href: canonical }]),
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }];
  if (rows.length) jsonld.push({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/${citySlug}/${r.g.id}/`, name: r.g.title })) });
  return layout({
    title: `New ${area} Shows Coming Soon: Opening Dates ${yearText}`,
    description: description.length > 300 ? description.slice(0, 297) + "…" : description, canonical,
    h1: `New ${area} shows coming soon`, lead: `Shows opening ${where} · ${rows.length} show${rows.length === 1 ? "" : "s"}`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: "Coming soon" }], body, jsonld
  });
}

// ---------- Christmas & New Year day pages ----------
// "Which West End shows are on Boxing Day?", "Broadway on Christmas Day": the biggest Christmas
// question in the 27 Nov 2026 research. One page per holiday and city, every show playing that day
// (matinee and evening) from the planner's live schedule, with finish times and both ticket sellers.
export const HOLIDAY_DAYS = {
  "christmas-eve": { md: "12-24", name: "Christmas Eve", cities: ["london", "new-york"] },
  "christmas-day": { md: "12-25", name: "Christmas Day", cities: ["london", "new-york"] },
  "boxing-day": { md: "12-26", name: "Boxing Day", cities: ["london"] },
  "new-years-eve": { md: "12-31", name: "New Year's Eve", cities: ["london", "new-york"] },
  "new-years-day": { md: "01-01", name: "New Year's Day", cities: ["london", "new-york"] }
};
// The next date of that holiday, today included.
export function holidayDate(daySlug, now = new Date()) {
  const h = HOLIDAY_DAYS[daySlug];
  if (!h) return "";
  const today = now.toISOString().slice(0, 10);
  for (let y = now.getUTCFullYear(); ; y++) if (`${y}-${h.md}` >= today) return `${y}-${h.md}`;
}
// Monday of the week a date falls in: the same schedule (and cache entry) as the holiday-week matinee page.
export const mondayOf = iso => addIso(iso, -((new Date(iso + "T12:00:00Z").getUTCDay() + 6) % 7));
// Day pages whose date is close enough for the live schedule to list it (the week picker's 8 weeks).
export function holidayDayUrls(now = new Date(), withinDays = 56) {
  const out = [];
  for (const [slug, h] of Object.entries(HOLIDAY_DAYS)) for (const citySlug of h.cities) {
    const iso = holidayDate(slug, now);
    if ((Date.parse(iso + "T12:00:00Z") - now.getTime()) / 86400000 <= withinDays) out.push({ citySlug, slug, date: iso, url: `/${citySlug}/${slug}/` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
const HOLIDAY_SLUG_BY_NAME = Object.fromEntries(Object.entries(HOLIDAY_DAYS).map(([slug, h]) => [h.name, slug]));

// data: loadSchedule() for the week that contains the day (or null when it isn't listed yet).
// opts.spShows: SeatPlan's show list (loadSeatPlanShows) for SeatPlan buttons; [] for none.
// opts.now / opts.date: for tests.
export function renderHolidayDay(citySlug, daySlug, data, opts = {}) {
  const c = CITIES[citySlug], h = HOLIDAY_DAYS[daySlug];
  if (!c || !h || !h.cities.includes(citySlug)) return null;
  const now = opts.now || new Date();
  const date = opts.date || holidayDate(daySlug, now);
  const year = date.slice(0, 4), area = AREA[citySlug], dayName = weekday(date);
  const dateText = `${dayName} ${longDate(date)} ${year}`;
  const ignored = ignoredListingKeys(citySlug);
  const showInfo = new Map((data?.shows || []).map(s => [s.name, s]));
  const listed = !!(data && data.schedule && date >= data.start && date <= data.end);
  const rowsOn = d => {
    const rows = new Map();
    for (const [name, time] of (data?.schedule?.[d]) || []) {
      if (!/^\d{2}:\d{2}$/.test(time)) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      const k = `${g ? g.id : key(name)}|${time}`;
      if (rows.has(k)) continue;
      const v = showInfo.get(name)?.venue || "";
      rows.set(k, { g, name, title: g?.title || cleanListingName(name) || name, date: d, time,
        venue: g?.venue || (GENERIC_VENUE.test(v) ? "" : v), mins: g && g.parts !== 2 ? runtimeMinutes(g.runtime) : 0 });
    }
    return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  };
  const all = listed ? rowsOn(date) : [];
  const mat = all.filter(r => isMatinee(r.time)), eve = all.filter(r => !isMatinee(r.time));
  const shows = new Set(all.map(r => r.g ? r.g.id : key(r.name)));

  // Ticket buttons: SeatPlan's page for that performance (server side), and Ticketmaster's, which
  // the page asks /api/tm-link for (as the planner does); it stays hidden when Ticketmaster has none.
  const spShows = opts.spShows || [];
  const spFor = r => {
    if (!spShows.length) return "";
    for (const n of [r.g?.title, ...(r.g ? (entryForName(citySlug, r.g.title)?.match || []) : []), r.name].filter(Boolean)) {
      const m = matchSeatPlanShow(c.data, n, spShows);
      if (m) return seatPlanPerformanceUrl(m.href, r.date, r.time);
    }
    return "";
  };
  const sub = r => `holiday-${r.g ? r.g.id : "show"}`;
  const chips = r => {
    const sp = spFor(r);
    const tm = r.g ? `<a class="chip tm" hidden data-tm="${esc(r.g.title)}" data-date="${esc(r.date)}" data-time="${esc(r.time)}" target="_blank" rel="noopener nofollow sponsored" translate="no">Ticketmaster</a>` : "";
    const spA = sp ? `<a class="chip sp" href="${esc(goPath(sp, sub(r)))}" target="_blank" rel="noopener nofollow sponsored" translate="no">SeatPlan</a>` : "";
    const lt = r.g ? ltdPage(citySlug, r.g) : "";
    const ltA = lt ? `<a class="chip ltd" href="${esc(goPath(lt, sub(r)))}" target="_blank" rel="noopener nofollow sponsored" translate="no">${LTD_NAME}</a>` : "";
    return tm || spA || ltA ? `<span class="sellers">${ltA}${spA}${tm}</span>` : "";
  };
  const tag = r => {
    const k = r.g ? kindOf(r.g) : "musical";
    const t = [k !== "musical" ? KINDS[k].label : "", r.g?.offBroadway ? "Off-Broadway" : "", r.g?.offWestEnd ? "Off-West End" : ""].filter(Boolean);
    // A space before each label (6 Dec 2026): with none, Safari can't wrap between the show name and
    // its labels, and a show with two (Masquerade: Spectacular, Off-Broadway) made the page wider
    // than an iPhone screen.
    return t.map(x => ` <span class="tag">${esc(x)}</span>`).join("");
  };
  const table = (list, label) => `<div class="card"><table class="hd"><thead><tr><th>Show</th><th>Starts</th><th>Ends about</th><th class="venue">Theatre</th></tr></thead><tbody>${list.map(r =>
    `<tr><td>${r.g ? `<a href="/${citySlug}/${esc(r.g.id)}/" translate="no">${esc(r.title)}</a>` : `<span translate="no">${esc(r.title)}</span>`}${tag(r)}${chips(r)}</td><td class="nw">${esc(clock(r.time))}</td><td class="nw">${r.mins ? esc(clock(addMin(r.time, r.mins))) : '<span class="muted">not published</span>'}</td><td class="venue">${esc(r.venue)}</td></tr>`).join("")}</tbody></table></div>`;

  // A day with nothing on (the West End on Christmas Day, 27 Nov 2026: "isn't that obvious?"): the
  // answer is one line; the page then shows what is on the nearest days either side, with ticket
  // buttons, so a visitor who arrives disappointed leaves with a plan.
  const instead = [];
  if (listed && !all.length) {
    const dates = Object.keys(data.schedule).filter(d => d >= data.start && d <= data.end).sort();
    const before = dates.filter(d => d < date && rowsOn(d).length).pop();
    const after = dates.find(d => d > date && rowsOn(d).length);
    for (const d of [before, after].filter(Boolean)) {
      const slug = Object.keys(HOLIDAY_DAYS).find(k => HOLIDAY_DAYS[k].cities.includes(citySlug) && `${d.slice(0, 4)}-${HOLIDAY_DAYS[k].md}` === d);
      instead.push({ date: d, name: slug ? HOLIDAY_DAYS[slug].name : `${weekday(d)} ${longDate(d)}`, slug, rows: rowsOn(d) });
    }
  }
  const sessions = l => { const m = l.filter(r => isMatinee(r.time)).length, e = l.length - m; return [m ? `${m} matinee${m === 1 ? "" : "s"}` : "", e ? `${e} evening performance${e === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ") || "no performances"; };
  const showCount = l => new Set(l.map(r => r.g ? r.g.id : key(r.name))).size;
  // A day when most shows are dark (8 Dec 2026: Broadway on New Year's Eve 2026 had 4 shows where
  // the day before had 41, and the page looked broken). When the day has shows but at most a third
  // of its week's busiest day (of 10 shows or more), say so and name the busiest day before and
  // after it in that week. Counted from the same listings as the rest of the page.
  let quiet = [];
  if (listed && all.length) {
    const inWeek = Object.keys(data.schedule).filter(d => d >= data.start && d <= data.end).sort();
    const days = inWeek.filter(d => d !== date).map(d => ({ d, n: showCount(rowsOn(d)) }));
    const top = Math.max(0, ...days.map(x => x.n));
    if (top >= 10 && shows.size * 3 <= top) {
      const weekShows = new Set(inWeek.flatMap(d => rowsOn(d).map(r => r.g ? r.g.id : key(r.name)))).size;
      const best = l => l.reduce((m, x) => (!m || x.n > m.n ? x : m), null);
      // Of equally busy days the nearest wins: look backwards before the day, forwards after it.
      const busy = [best(days.filter(x => x.d < date).reverse()), best(days.filter(x => x.d > date))].filter(x => x && x.n >= shows.size * 2);
      quiet = [`Most ${area} shows do not play on ${h.name} ${year}: ${shows.size} of the ${weekShows} shows playing that week ${shows.size === 1 ? "has" : "have"} a performance that day.`,
        busy.length ? `Nearly all of them play on ${andList(busy.map(x => `${weekday(x.d)} ${longDate(x.d)} (${x.n} shows)`))}.` : ""].filter(Boolean);
    }
  }
  const insteadText = instead.map(x => `${x.name} (${weekday(x.date)} ${longDate(x.date)}): ${showCount(x.rows)} show${showCount(x.rows) === 1 ? "" : "s"}, ${sessions(x.rows)}`);
  const insteadHtml = instead.map(x => `<h2 id="${x.slug || x.date}">${esc(x.name)} instead: ${showCount(x.rows)} show${showCount(x.rows) === 1 ? "" : "s"}</h2><p>${esc(weekday(x.date))} ${esc(longDate(x.date))}: ${esc(sessions(x.rows))}${x.rows.some(r => isMatinee(r.time)) && !x.rows.some(r => !isMatinee(r.time)) ? ", the last starting at " + esc(clock(x.rows[x.rows.length - 1].time)) : ""}.${x.slug ? ` <a href="/${citySlug}/${x.slug}/">More about ${esc(x.name)} →</a>` : ""}</p>${table(x.rows)}`).join("");
  const others = seasonHolidays(citySlug, now, daySlug);
  const nav = `<nav class="hdnav" aria-label="Christmas and New Year days"><a href="/${citySlug}/${CHRISTMAS_WEEK_SLUG}/">${christmasOver(citySlug, now) ? "Day by day" : "Whole fortnight"}</a>${others.map(([slug, x]) => `<a href="/${citySlug}/${slug}/"${slug === daySlug ? ' aria-current="page"' : ""}>${esc(x.name)}</a>`).join("")}<a href="/${citySlug}/matinees/?week=${mondayOf(date)}">That week's matinees</a></nav>`;
  const ends = all.filter(r => r.mins).map(r => addMin(r.time, r.mins)).sort();
  const summary = !listed ? ""
    // 13 Dec 2026 (UX review, batch A): "35 shows: 35 matinees and 6 evening performances" read as if
    // the numbers did not add up. They count performances, and some shows play twice: say so.
    : all.length ? `${shows.size} ${area} show${shows.size === 1 ? " plays" : "s play"} on ${h.name} ${year} (${dateText}), with ${mat.length} matinee performance${mat.length === 1 ? "" : "s"} and ${eve.length} evening performance${eve.length === 1 ? "" : "s"}${mat.length + eve.length > shows.size ? ` (${mat.length + eve.length - shows.size === 1 ? "one show plays" : "some shows play"} twice that day)` : ""}.`
    : `No ${area} shows are listed on ${h.name} ${year} (${dateText}).`;
  const facts = [
    summary,
    ...quiet,
    listed && all.length && mat.length ? `The first show starts at ${clock(all[0].time)}${ends.length ? `; the last ${ends.length > 1 ? "finishes" : "finish"} at about ${clock(ends[ends.length - 1])}` : ""}.` : "",
    listed && !all.length ? (instead.length ? `There is theatre either side: ${insteadText.join("; ")}. ${instead.length === 1 ? "It is" : "Both are"} listed below with ticket links.` : `Theatres are usually closed on ${h.name}. See the other days above for what's on around it.`) : "",
    "Holiday schedules differ from a normal week, so always check your date and time with the ticket seller before you pay."
  ].filter(Boolean);
  // Getting home on New Year's Eve in London (10 Dec 2026, Yuval): his r/TheWestEnd thread asked
  // how bad the trip home is after a show that night, and Londoners answered. Their tips, checked
  // against the Mayor of London's 2026 closures page and TfL's New Year's Eve page (linked, so a
  // reader can check on the day); what only regulars report is worded as such. Tied to the day's
  // own finish times.
  const getHome = citySlug === "london" && daySlug === "new-years-eve" ? (() => {
    const eveEnds = eve.filter(r => r.mins).map(r => addMin(r.time, r.mins)).sort();
    const matEnds = mat.filter(r => r.mins).map(r => addMin(r.time, r.mins)).sort();
    const last = eveEnds[eveEnds.length - 1];
    const timing = listed && eveEnds.length
      ? `Evening shows on ${h.name} ${year} finish ${eveEnds[0] === last ? `at about ${clock(last)}` : `between about ${clock(eveEnds[0])} and ${clock(last)}`}${last < "23:00" ? ", so if you head home straight after the show you are ahead of the midnight crowds" : ""}.${matEnds.length ? ` A matinee is the easy choice: the last one finishes at about ${clock(matEnds[matEnds.length - 1])}.` : ""}`
      : "";
    const tips = [
      ["Take the Tube.", "On recent New Year's Eves TfL has run the Tube all night on most lines, and Londoners who go every year say it is the easiest way to travel that night. Stations near the river can be exit-only or have queues."],
      ["Avoid about 11 pm to 1 am.", "That is when the fireworks crowds fill the streets and the trains. Leaving straight after an evening show, or going to a matinee, keeps you clear of it."],
      ["Cross the river by Tube, not on foot or by bus.", "From 2 pm on 31 December roads around the fireworks area close to traffic and people on foot go through checkpoints. Regulars report that by early evening the central bridges are closed to anyone without a fireworks ticket, and that some South Bank walking routes to Waterloo shut from mid-afternoon, with strict stewards."],
      ["Skip buses and taxis near the river.", "Central London buses are diverted from early afternoon, and getting anywhere near the fireworks zones by road or on foot is slow or impossible."]
    ];
    const answer = `Take the Tube, and avoid travelling between about 11 pm and 1 am. If you need to cross the river, go by Tube: roads around the fireworks area close from 2 pm, and Londoners report the central bridges are closed to people without fireworks tickets by early evening. Buses are diverted and taxis can't get near the river.${timing ? ` ${timing}` : ""}`;
    const html = `<h2 id="getting-home">Getting home after a show on ${esc(h.name)}</h2>
<div class="card">${timing ? `<p style="margin-top:0">${esc(timing)}</p>` : ""}<ul style="margin:0;padding-left:20px">${tips.map(([t, d]) => `<li><strong>${esc(t)}</strong> ${esc(d)}</li>`).join("")}</ul>
<p class="muted" style="margin-bottom:0">Closure and service details are from the Mayor of London's ${esc(year)} page and TfL; the rest is what Londoners who go every year report. Arrangements change each year, so check on the day: <a href="https://www.london.gov.uk/events/london-new-years-eve-${esc(year)}/london-new-years-eve-${esc(year)}-information-businesses-and-residents" target="_blank" rel="noopener">Mayor of London: road closures</a> · <a href="https://tfl.gov.uk/status-updates/major-works-and-events/31-december" target="_blank" rel="noopener">TfL: New Year's Eve travel</a>.</p></div>`;
    return { html, answer };
  })() : null;
  const listNames = l => { const n = l.map(r => `${r.title} (${clock(r.time)})`); return n.length > 20 ? `${n.slice(0, 20).join(", ")} and ${n.length - 20} more` : andList(n); };
  const faq = !listed ? [] : [
    ...(quiet.length ? [[`Do ${area} shows play on ${h.name} ${year}?`, `Only a few. ${quiet.join(" ")}`]] : []),
    [`Which ${area} shows are on ${h.name} ${year}?`, all.length ? `On ${dateText}: ${listNames(all)}.` : `No ${area} shows are listed on ${h.name}, ${dateText}.${instead.length ? ` The nearest days with shows: ${insteadText.join("; ")}.` : ""}`],
    ...(!all.length && instead.length ? instead.map(x => [`Which ${area} shows are on ${x.name} ${x.date.slice(0, 4)}?`, `On ${weekday(x.date)} ${longDate(x.date)} ${x.date.slice(0, 4)}: ${listNames(x.rows)}.`]) : []),
    ...(all.length ? [[`Are there ${area} matinees on ${h.name} ${year}?`, mat.length ? `Yes, ${mat.length}: ${listNames(mat)}.` : `No matinees are listed on ${h.name} ${year}; ${eve.length} evening performance${eve.length === 1 ? " is" : "s are"}.`],
      [`Are there evening shows on ${h.name} ${year}?`, eve.length ? `Yes, ${eve.length}: ${listNames(eve)}.` : `No evening performances are listed on ${h.name} ${year}; the shows that play that day are matinees.`]] : [])
,
    ...(getHome ? [[`How do I get home after a ${area} show on ${h.name}?`, getHome.answer]] : [])
  ];
  const updated = data?.refreshedAt ? new Date(data.refreshedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  const script = `<script>(function(){${tmFillJs(c.data)}tmFill(document.querySelectorAll('a.chip.tm[data-tm]'))})();</script>`;
  const body = `
${nav}
${listed ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<p class="note">Performances on ${esc(dateText)} aren't listed yet. Listings usually appear about eight weeks ahead; check back closer to the date, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} trip around the holidays</a><a class="btn" href="/guides/two-shows-one-day/">How to see two shows in one day</a>${getHome ? '<a class="btn" href="#getting-home">Getting home that night</a>' : ""}</div>
${giftSeason(opts.now || new Date()) ? giftLine() : ""}
${insteadHtml}
${listed && all.length ? `${mat.length ? `<h2 id="matinees">Matinees on ${esc(h.name)}</h2>${table(mat)}` : ""}${eve.length ? `<h2 id="evening">Evening shows on ${esc(h.name)}</h2>${table(eve)}` : ""}` : ""}
${getHome ? getHome.html : ""}
${faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : ""}
<p class="note">${updated ? `Times last checked ${esc(updated)}. ` : ""}They come from the same live listings the planner uses and can change, especially over the holidays. Finish times add each show's published running time to the start time. Ticket links go to third-party sellers, and some may be affiliate links that earn us a small commission at no extra cost to you. Musical Trip Planner is a free planning tool, not a ticket seller.</p>
${script}`;
  const canonical = `/${citySlug}/${daySlug}/`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: `${h.name} ${year}`, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return layout({
    title: `${area} Shows on ${h.name} ${year}: Matinees, Evening Shows & Finish Times`,
    description: (listed ? `${summary}${quiet.length ? ` ${quiet[0]}` : ""}${instead.length ? ` What's on instead: ${insteadText.join("; ")}.` : ""} Start and finish times, updated from live listings, with ticket links.` : `${area} shows on ${h.name} ${year}: times are listed about eight weeks ahead.`).slice(0, 300),
    canonical, noindex: !listed,
    h1: `${area} shows on ${h.name} ${year}`, lead: instead.length ? `${dateText} · nothing on that day, so here's what's on ${andList(instead.map(x => x.name))} instead` : `${dateText} · every show listed, with start and finish times`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: `${h.name} ${year}` }], body, jsonld
  });
}

// ---------- The whole Christmas-to-New-Year fortnight ----------
// "Broadway shows Christmas week", "broadway shows week after christmas", "west end shows this
// christmas": Phrase Scout's 5 Dec 2026 report found people search for the whole holiday stretch,
// while the site only had one page per day. /london/christmas-week/ and /new-york/christmas-week/
// show the two weeks from the Monday before Christmas to the Sunday after New Year's Day, day by
// day: how many shows play, which shows are off on which days, and every performance with ticket
// buttons, linking the single-day pages for the holidays themselves.
export const CHRISTMAS_WEEK_SLUG = "christmas-week";
// The fortnight to show: from the Monday of the week with Christmas Eve, 14 days. Until its last
// day has passed it is this year's; after that, next year's.
export function christmasWeekRange(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  for (let y = now.getUTCFullYear() - 1; ; y++) {
    const start = mondayOf(`${y}-12-24`), end = addIso(start, 13);
    if (end >= today) return { year: y, start, end, mondays: [start, addIso(start, 7)] };
  }
}
// The page's address while its first day is within the listings' reach (as the day pages: 8 weeks).
export function christmasWeekUrls(now = new Date(), withinDays = 56) {
  const r = christmasWeekRange(now);
  if ((Date.parse(r.start + "T12:00:00Z") - now.getTime()) / 86400000 > withinDays) return [];
  return Object.keys(CITIES).map(citySlug => ({ citySlug, start: r.start, end: r.end, url: `/${citySlug}/${CHRISTMAS_WEEK_SLUG}/` }));
}

// From the day after the city's last Christmas day page (26 Dec in New York, 27 Dec in London) until
// the fortnight ends, the pages say "New Year" where they said "Christmas & New Year" (26 Dec 2026,
// Yuval). It goes by the date, so it comes back by itself every year.
export function christmasOver(citySlug, now = new Date()) {
  const lastDay = HOLIDAY_DAYS["boxing-day"].cities.includes(citySlug) ? "boxing-day" : "christmas-day";
  return now.toISOString().slice(0, 10) > `${christmasWeekRange(now).year}-${HOLIDAY_DAYS[lastDay].md}`;
}
// The city's day pages to link while a season runs: a day that has passed is left out, because its
// page has already moved on to next year and has nothing listed.
const seasonHolidays = (citySlug, now, keep = "") => Object.entries(HOLIDAY_DAYS)
  .filter(([slug, h]) => h.cities.includes(citySlug) && (slug === keep || holidayDate(slug, now) <= christmasWeekRange(now).end));

// weeks: [loadSchedule() for the first Monday, for the second Monday] (either may be null when not
// listed yet). opts.spShows: SeatPlan's show list for SeatPlan buttons. opts.now: for tests.
export function renderChristmasWeek(citySlug, weeks, opts = {}) {
  const c = CITIES[citySlug];
  if (!c) return null;
  const now = opts.now || new Date();
  const range = christmasWeekRange(now);
  const area = AREA[citySlug];
  const yearText = `${range.year}–${String(range.year + 1).slice(2)}`;
  // Only the days still to come: the listings drop a day once it has passed, so on 26 Dec 2026 the
  // Broadway page said "No shows are listed" on 21 to 24 December, when there had been plenty.
  const today = now.toISOString().slice(0, 10);
  const dates = Array.from({ length: 14 }, (_, i) => addIso(range.start, i)).filter(d => d >= today);
  const from = dates[0];
  const season = christmasOver(citySlug, now) ? "New Year" : "Christmas & New Year";
  const sources = (weeks || []).filter(d => d && d.schedule);
  const dataFor = d => sources.find(x => d >= x.start && d <= x.end) || null;
  const ignored = ignoredListingKeys(citySlug);
  const venueOf = new Map(sources.flatMap(x => (x.shows || []).map(s => [s.name, s.venue || ""])));
  const rowsOn = d => {
    const data = dataFor(d);
    if (!data) return null; // not listed yet
    const rows = new Map();
    for (const [name, time] of data.schedule[d] || []) {
      if (!/^\d{2}:\d{2}$/.test(time)) continue;
      const g = matchListing(citySlug, name);
      if (!g && (ignored.has(key(name)) || ignored.has(key(cleanListingName(name))))) continue;
      const k = `${g ? g.id : key(name)}|${time}`;
      if (rows.has(k)) continue;
      const v = venueOf.get(name) || "";
      rows.set(k, { g, id: g ? g.id : key(name), name, title: g?.title || cleanListingName(name) || name, date: d, time,
        venue: g?.venue || (GENERIC_VENUE.test(v) ? "" : v), mins: g && g.parts !== 2 ? runtimeMinutes(g.runtime) : 0 });
    }
    return [...rows.values()].sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
  };
  const days = dates.map(d => {
    const rows = rowsOn(d);
    const holiday = Object.entries(HOLIDAY_DAYS).find(([, h]) => h.cities.includes(citySlug) && d.slice(5) === h.md);
    return { date: d, rows, listed: rows !== null, holiday: holiday ? { slug: holiday[0], name: holiday[1].name } : null };
  });
  const listedDays = days.filter(x => x.listed);
  const listed = listedDays.length > 0;
  const showsIn = rows => new Set(rows.map(r => r.id)).size;
  const shortDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  // Ticket buttons, as on the day pages: SeatPlan's page for that performance and Ticketmaster's
  // (filled in by /api/tm-link, hidden until then). Both go through /go, tagged holiday-<show>.
  const spShows = opts.spShows || [];
  const spFor = r => {
    if (!spShows.length) return "";
    for (const n of [r.g?.title, ...(r.g ? (entryForName(citySlug, r.g.title)?.match || []) : []), r.name].filter(Boolean)) {
      const m = matchSeatPlanShow(c.data, n, spShows);
      if (m) return seatPlanPerformanceUrl(m.href, r.date, r.time);
    }
    return "";
  };
  const chips = r => {
    const sp = spFor(r);
    const tm = r.g ? `<a class="chip tm" hidden data-tm="${esc(r.g.title)}" data-date="${esc(r.date)}" data-time="${esc(r.time)}" target="_blank" rel="noopener nofollow sponsored" translate="no">Ticketmaster</a>` : "";
    const spA = sp ? `<a class="chip sp" href="${esc(goPath(sp, `holiday-${r.g ? r.g.id : "show"}`))}" target="_blank" rel="noopener nofollow sponsored" translate="no">SeatPlan</a>` : "";
    const lt = r.g ? ltdPage(citySlug, r.g) : "";
    const ltA = lt ? `<a class="chip ltd" href="${esc(goPath(lt, `holiday-${r.g.id}`))}" target="_blank" rel="noopener nofollow sponsored" translate="no">${LTD_NAME}</a>` : "";
    return tm || spA || ltA ? `<span class="sellers">${ltA}${spA}${tm}</span>` : "";
  };
  const showLink = r => r.g ? `<a href="/${citySlug}/${esc(r.g.id)}/" translate="no">${esc(r.title)}</a>` : `<span translate="no">${esc(r.title)}</span>`;

  // 1. The fortnight at a glance: one row per day.
  const glance = `<div class="card"><table class="hd"><thead><tr><th>Day</th><th>Shows</th><th>Matinees</th><th>Evening</th></tr></thead><tbody>${days.map(x => {
    const label = `${esc(shortDay(x.date))}${x.holiday ? `<br><a href="/${citySlug}/${x.holiday.slug}/">${esc(x.holiday.name)}</a>` : ""}`;
    if (!x.listed) return `<tr><td class="nw">${label}</td><td colspan="3" class="muted">not listed yet</td></tr>`;
    if (!x.rows.length) return `<tr><td class="nw">${label}</td><td colspan="3"><b>No shows</b></td></tr>`;
    const m = x.rows.filter(r => isMatinee(r.time)).length;
    return `<tr><td class="nw">${label}</td><td><a href="#d-${x.date}">${showsIn(x.rows)}</a></td><td>${m}</td><td>${x.rows.length - m}</td></tr>`;
  }).join("")}</tbody></table></div>`;

  // 2. Days off: for each show, the listed days it has no performance (the question behind "is X on
  // over Christmas?"). Only shows with at least one performance in the fortnight are known here.
  const byShow = new Map();
  for (const x of listedDays) for (const r of x.rows) {
    const s = byShow.get(r.id) || { r, n: 0, on: new Set() };
    s.n++; s.on.add(x.date); byShow.set(r.id, s);
  }
  const darkDays = listedDays.filter(x => !x.rows.length).map(x => x.date);
  const showRows = [...byShow.values()].sort((a, b) => a.r.title.localeCompare(b.r.title)).map(s => {
    const off = listedDays.filter(x => !s.on.has(x.date) && !darkDays.includes(x.date)).map(x => x.date);
    const offText = !off.length ? "plays every day that has shows" : off.length > 6 ? `plays only on ${s.on.size} days: ${[...s.on].sort().map(shortDay).join(", ")}` : `off ${off.map(shortDay).join(", ")}`;
    return `<tr><td>${showLink(s.r)}</td><td>${s.n}</td><td>${esc(offText)}</td></tr>`;
  });
  const offTable = showRows.length ? `<h2 id="shows">Which days each show is off</h2><p>Every ${esc(area)} show with at least one performance ${dates.length === 14 ? "in these two weeks" : `from ${longDate(from)} to ${longDate(range.end)}`}${darkDays.length ? `. ${andList(darkDays.map(d => `${weekday(d)} ${longDate(d)}`))} ${darkDays.length === 1 ? "has" : "have"} no shows at all, so ${darkDays.length === 1 ? "it is" : "they are"} left out of the list below` : ""}.</p><div class="card"><table class="hd"><thead><tr><th>Show</th><th>Shows</th><th>Days off</th></tr></thead><tbody>${showRows.join("")}</tbody></table></div>` : "";

  // 3. Every performance, one folded section per day.
  const dayBlocks = listedDays.filter(x => x.rows.length).map(x => `<details id="d-${x.date}"><summary><b>${esc(weekday(x.date))} ${esc(longDate(x.date))}</b>${x.holiday ? ` · ${esc(x.holiday.name)}` : ""}: ${showsIn(x.rows)} show${showsIn(x.rows) === 1 ? "" : "s"}</summary>${x.holiday ? `<p><a href="/${citySlug}/${x.holiday.slug}/">More about ${esc(x.holiday.name)} →</a></p>` : ""}<div class="card"><table class="hd"><thead><tr><th>Show</th><th>Starts</th><th>Ends about</th><th class="venue">Theatre</th></tr></thead><tbody>${x.rows.map(r =>
    `<tr><td>${showLink(r)}${chips(r)}</td><td class="nw">${esc(clock(r.time))}</td><td class="nw">${r.mins ? esc(clock(addMin(r.time, r.mins))) : '<span class="muted">not published</span>'}</td><td class="venue">${esc(r.venue)}</td></tr>`).join("")}</tbody></table></div></details>`).join("");

  const allShows = byShow.size;
  const busiest = listedDays.filter(x => x.rows.length).sort((a, b) => showsIn(b.rows) - showsIn(a.rows) || a.date.localeCompare(b.date))[0];
  const rangeText = `${weekday(from)} ${longDate(from)} ${from.slice(0, 4)} to ${weekday(range.end)} ${longDate(range.end)} ${range.end.slice(0, 4)}`;
  const facts = [
    listed ? `${allShows} ${area} show${allShows === 1 ? " plays" : "s play"} ${listedDays.length === 1 ? `on ${longDate(listedDays[0].date)}` : `at least once between ${longDate(listedDays[0].date)} and ${longDate(listedDays[listedDays.length - 1].date)}`}.` : "",
    darkDays.length ? `No shows are listed on ${andList(darkDays.map(d => `${weekday(d)} ${longDate(d)}`))}.` : "",
    busiest ? `The busiest day is ${weekday(busiest.date)} ${longDate(busiest.date)}, with ${showsIn(busiest.rows)} shows.` : "",
    listed && listedDays.length < dates.length ? `Days after ${longDate(listedDays[listedDays.length - 1].date)} aren't listed yet; listings usually appear about eight weeks ahead.` : "",
    "Holiday schedules differ from a normal week, so always check your date and time with the ticket seller before you pay."
  ].filter(Boolean);
  const faq = !listed ? [] : [
    [`Which ${area} shows are on between Christmas and New Year ${yearText}?`, `${allShows} shows have at least one performance from ${longDate(listedDays[0].date)} to ${longDate(listedDays[listedDays.length - 1].date)}: ${andList([...byShow.values()].map(s => s.r.title).sort().slice(0, 25))}${allShows > 25 ? ` and ${allShows - 25} more` : ""}.`],
    ...(darkDays.length ? [[`Which days have no ${area} shows over ${season === "New Year" ? `New Year ${yearText}` : `Christmas ${range.year}`}?`, `${andList(darkDays.map(d => `${weekday(d)} ${longDate(d)}`))}.`]] : []),
    ...(busiest ? [[`What is the best day for ${area} shows over ${season === "New Year" ? `New Year ${yearText}` : `Christmas ${range.year}`}?`, `${weekday(busiest.date)} ${longDate(busiest.date)} has the most: ${showsIn(busiest.rows)} shows.`]] : [])
  ];
  const updated = sources.map(x => x.refreshedAt).filter(Boolean).sort()[0];
  const updatedText = updated ? new Date(updated).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "";
  // Ticketmaster links are looked up only for a day the visitor opens, once (5 Dec 2026: asking for
  // all ~540 performances on page load was slow and cost a server call each).
  const script = `<script>(function(){${tmFillJs(c.data)}function load(d){if(d.dataset.tm)return;d.dataset.tm="1";tmFill(d.querySelectorAll('a.chip.tm[data-tm]'))}document.querySelectorAll('details[id^="d-"]').forEach(function(d){d.addEventListener('toggle',function(){if(d.open)load(d)});if(d.open)load(d)});function hash(){var d=location.hash&&document.getElementById(location.hash.slice(1));if(d&&d.tagName==="DETAILS")d.open=true}window.addEventListener('hashchange',hash);hash()})();</script>`;
  const holidays = seasonHolidays(citySlug, now);
  const nav = `<nav class="hdnav" aria-label="Christmas and New Year days"><a href="/${citySlug}/${CHRISTMAS_WEEK_SLUG}/" aria-current="page">${season === "New Year" ? "Day by day" : "Whole fortnight"}</a>${holidays.map(([slug, h]) => `<a href="/${citySlug}/${slug}/">${esc(h.name)}</a>`).join("")}</nav>`;
  const body = `
${nav}
${listed ? `<div class="card"><ul style="margin:0;padding-left:20px">${facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<p class="note">Performances for ${esc(rangeText)} aren't listed yet. Listings usually appear about eight weeks ahead; check back closer to the date, or <a href="${esc(plannerLink(citySlug))}">open the planner</a>.</p>`}
<div class="cta"><a class="btn primary" href="${esc(plannerLink(citySlug))}">Plan your ${esc(c.short)} trip around the holidays</a><a class="btn" href="/guides/two-shows-one-day/">How to see two shows in one day</a></div>
${giftSeason(now) ? giftLine() : ""}
${listed ? `<h2 id="glance">Day by day</h2>${glance}${offTable}${dayBlocks ? `<h2 id="every">Every performance, day by day</h2><p class="muted">Tap a day to see its shows, times and ticket buttons.</p>${dayBlocks}` : ""}` : ""}
${faq.length ? `<h2>Quick answers</h2><div class="card faq">${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}</div>` : ""}
<p class="note">${updatedText ? `Times last checked ${esc(updatedText)}. ` : ""}They come from the same live listings the planner uses and can change, especially over the holidays. Finish times add each show's published running time to the start time. Ticket links go to third-party sellers, and some may be affiliate links that earn us a small commission at no extra cost to you. Musical Trip Planner is a free planning tool, not a ticket seller.</p>
${script}`;
  const canonical = `/${citySlug}/${CHRISTMAS_WEEK_SLUG}/`;
  const jsonld = [breadcrumbLd([{ name: "Planner", href: "/" }, { name: c.hub, href: `/${citySlug}/` }, { name: `${season} ${yearText}`, href: canonical }])];
  if (faq.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
  return layout({
    // The title stays the same after Christmas: Google knows the page by it, and it names New Year too.
    title: `${area} Shows Christmas Week ${yearText}: Day-by-Day Schedule to New Year`,
    description: (listed ? `${area} shows from ${longDate(from)} to ${longDate(range.end)}, day by day: ${facts.slice(0, 3).join(" ")} Start and finish times with ticket links.` : `${area} shows over Christmas and New Year ${yearText}: times are listed about eight weeks ahead.`).slice(0, 300),
    canonical, noindex: !listed,
    h1: `${area} shows over ${season} ${yearText}`, lead: `${rangeText} · which shows play each day, and which days are off`,
    crumbs: [{ name: c.hub, href: `/${citySlug}/` }, { name: `${season} ${yearText}` }], body, jsonld
  });
}

// ---------- guides ----------
export function renderGuide(slug) {
  const g = GUIDES.find(x => x.slug === slug);
  if (!g) return null;
  const canonical = `/guides/${g.slug}/`;
  const body = `${g.intro ? `<p style="font-size:17px">${g.intro}</p>` : ""}
${g.sections.map(s => `<h2>${esc(s.h)}</h2>${s.html}`).join("\n")}
${g.faq?.length ? `<h2>Frequently asked questions</h2><div class="faq">${g.faq.map(f => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("")}</div>` : ""}
<div class="cta">${g.cta ? `<a class="btn primary" href="${esc(g.cta.href)}">${esc(g.cta.label)}</a>` : `<a class="btn primary" href="/#/plan">Open the free trip planner</a>`}<a class="btn" href="/guides/">More guides</a></div>
<p class="note">Last reviewed ${esc(g.updated)}. Schedules vary by show and season; always check the ticket seller before booking.</p>`;
  const jsonld = [
    breadcrumbLd([{ name: "Planner", href: "/" }, { name: "Guides", href: "/guides/" }, { name: g.title, href: canonical }]),
    { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.description, dateModified: g.updated, author: { "@type": "Person", name: "Yuval Beck" }, publisher: { "@type": "Organization", name: "Musical Trip Planner", url: SITE } }
  ];
  if (g.dataset) jsonld.push({ "@context": "https://schema.org", "@type": "Dataset", name: g.dataset.name, description: g.dataset.description, url: SITE + canonical, temporalCoverage: g.dataset.temporal, dateModified: g.updated, isAccessibleForFree: true, creator: { "@type": "Organization", name: "Musical Trip Planner", url: SITE }, distribution: { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: SITE + g.dataset.csv } });
  if (g.faq?.length) jsonld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: g.faq.map(f => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
  return layout({ title: `${g.title} | Musical Trip Planner`, description: g.description, canonical, h1: g.title, lead: g.lead, crumbs: [{ name: "Guides", href: "/guides/" }, { name: g.title }], body, jsonld, pin: pinButton("guides", g.slug) });
}

export function renderGuidesIndex() {
  const body = `<div class="grid">${GUIDES.map(g => `<div class="card"><h3><a href="/guides/${esc(g.slug)}/">${esc(g.title)}</a></h3><p>${esc(g.description)}</p></div>`).join("")}</div>
<h2>Browse the shows</h2><div class="cta"><a class="btn" href="/london/">West End musicals</a><a class="btn" href="/new-york/">Broadway musicals</a><a class="btn primary" href="/#/plan">Open the planner</a></div>`;
  return layout({ title: "Theatre trip guides: West End & Broadway | Musical Trip Planner", description: "Practical guides for planning a musical-theatre trip to London's West End or New York's Broadway: show times, matinees, seeing two shows in a day and more.", canonical: "/guides/", h1: "Theatre trip guides", lead: "Practical tips for West End and Broadway trips", crumbs: [{ name: "Guides" }], body, jsonld: [breadcrumbLd([{ name: "Planner", href: "/" }, { name: "Guides", href: "/guides/" }])] });
}

// ---------- about & contact ----------
const ABOUT_CSS = `
.about p{font-size:16.5px}
form.fb{display:grid;gap:12px;margin-top:6px}
form.fb label{font-weight:600;font-size:14px;display:grid;gap:6px}
form.fb .opt{font-weight:400;color:var(--muted)}
form.fb select,form.fb input,form.fb textarea{font:inherit;font-size:16px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);width:100%}
form.fb textarea{min-height:140px;resize:vertical}
form.fb .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
form.fb button{justify-self:start;cursor:pointer}
form.fb button[disabled]{opacity:.6;cursor:wait}
.fb-status{margin:4px 0 0;font-weight:600}
.fb-status.ok{color:var(--green)}.fb-status.err{color:var(--accent)}
`;

export function renderAbout() {
  const topics = [["wrong", "Wrong or missing show / time"], ["idea", "Idea or feature request"], ["bug", "Something doesn't work"], ["other", "Other"]];
  const body = `<style>${ABOUT_CSS}</style>
<div class="about">
<h2>Who we are</h2>
<p>We're Yuval and Liesl, two musical enthusiasts who plan our trips around shows. Whenever we visited London or New York, we wanted to see as many musicals as we could, ideally a matinee and an evening show on the same day.</p>
<h2>Why we built it</h2>
<p>Planning that turned out to be surprisingly hard. Each website showed one piece of the puzzle: one listed what's on, another had performance times, a third sold tickets. None of them answered the simple question: <i>"We're here from the 9th to the 15th. What can we actually see, and which shows fit together on the same day?"</i></p>
<p>So we built the tool we wanted. You pick your dates, see only the shows playing then, pair matinees with evening performances, and export or share the finished plan. It's free, and there's nothing to sign up for.</p>
<h2>How the schedules work</h2>
<p>When you choose your dates, the planner looks up current performance listings for those exact days, so you see what is actually playing rather than a generic weekly pattern. The <a href="/london/">West End</a> and <a href="/new-york/">Broadway</a> show pages use performance data from Ticketmaster where it's available. We write the show descriptions ourselves.</p>
<p>Schedules can change at short notice, so always confirm times with the ticket seller or the theatre before you book. We don't sell tickets: ticket links take you to independent sellers, and some are affiliate links that may earn us a small commission at no extra cost to you. Commissions never affect which shows the planner suggests.</p>
<h2>Your privacy</h2>
<p>There are no accounts and no sign-up. Your chosen shows, dates and any ticket confirmations you add stay in your own browser, on your device. When you press <i>Share plan</i>, we store a copy of the itinerary so the link works, but never your ticket confirmations. If you press <i>Email me my plan</i>, we send it, and we keep your address only if you also ask for a reminder or for member updates. We use privacy-friendly analytics that count visits without cookies. If you send us feedback, we keep your message and, if you choose to give it, your email address so we can reply. The full details are in our <a href="/privacy/">privacy policy</a>.</p>
<h2 id="contact">Get in touch</h2>
<p>Found a wrong time, a missing show, or have an idea? Use the form below, or email <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a>.</p>
</div>
<div class="card">
<form class="fb" id="fb" novalidate>
<label>What's it about?<select name="topic">${topics.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select></label>
<label>Your message<textarea name="message" required maxlength="4000" placeholder="e.g. Hadestown's Sunday matinee time looks wrong for 12 October"></textarea></label>
<label>Your email <span class="opt">(optional, only if you'd like a reply)</span><input type="email" name="email" autocomplete="email" maxlength="254"></label>
<div class="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
<button type="submit" class="btn primary">Send message</button>
<p class="fb-status" id="fb-status" role="status" aria-live="polite"></p>
</form>
</div>
<div class="cta"><a class="btn primary" href="/#/plan">Open the planner</a><a class="btn" href="/guides/">Read our guides</a></div>
<script>
(function(){
  var f=document.getElementById('fb'),st=document.getElementById('fb-status');
  f.addEventListener('submit',function(e){
    e.preventDefault();
    var msg=f.message.value.trim();
    if(msg.length<5){st.className='fb-status err';st.textContent='Please write a few words.';f.message.focus();return;}
    var b=f.querySelector('button');b.disabled=true;st.className='fb-status';st.textContent='Sending…';
    fetch('/api/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic:f.topic.value,message:msg,email:f.email.value.trim(),website:f.website.value,page:document.referrer||location.pathname})})
      .then(function(r){return r.json().catch(function(){return{};}).then(function(j){return{ok:r.ok,j:j};});})
      .then(function(x){
        if(x.ok){f.reset();st.className='fb-status ok';st.textContent='Thank you! Your message has been sent.';try{window.va&&window.va('event',{name:'feedback_sent'});}catch(_){}}
        else{st.className='fb-status err';st.textContent=(x.j&&x.j.error)||'Sorry, something went wrong. Please email info@musicaltripplanner.com.';}
      })
      .catch(function(){st.className='fb-status err';st.textContent='Sorry, the message could not be sent. Please email info@musicaltripplanner.com.';})
      .then(function(){b.disabled=false;});
  });
})();
</script>`;
  const canonical = "/about/";
  const jsonld = [
    breadcrumbLd([{ name: "Planner", href: "/" }, { name: "About", href: canonical }]),
    { "@context": "https://schema.org", "@type": "AboutPage", name: "About Musical Trip Planner", url: SITE + canonical,
      about: { "@type": "Organization", name: "Musical Trip Planner", url: SITE, email: "info@musicaltripplanner.com",
        founder: [{ "@type": "Person", name: "Yuval" }, { "@type": "Person", name: "Liesl" }] } }
  ];
  return layout({
    title: "About & contact | Musical Trip Planner",
    description: "Musical Trip Planner is a free tool by two musical enthusiasts, Yuval and Liesl, for planning West End and Broadway trips: see what plays on your dates and pair matinee and evening shows.",
    canonical, h1: "About Musical Trip Planner", lead: "Made by two musical fans who wanted an easier way to plan theatre trips",
    crumbs: [{ name: "About" }], body, jsonld
  });
}

// ---------- privacy policy (/privacy/, required for the Google Play listing) ----------
export const PRIVACY_UPDATED = "2 January 2027";
export function renderPrivacy() {
  const body = `<div class="about">
<p><b>Last updated:</b> ${PRIVACY_UPDATED}</p>
<p>This policy covers the Musical Trip Planner website (musicaltripplanner.com) and the Musical Trip Planner app for Android, which shows the same website. It is run by Yuval Beck and Liesl, two private individuals. Questions or requests: <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a>.</p>

<h2>The short version</h2>
<ul>
<li>There are no accounts, no sign-up and no advertising.</li>
<li>Your trip plan stays on your own device unless you choose to share or email it.</li>
<li>We never see, store or sell your name, email address (unless you write to us or ask us to email you), location, contacts or payment details.</li>
<li>Ticket purchases happen on the ticket seller's own website, under their privacy policy.</li>
</ul>

<h2>What stays on your device</h2>
<p>The planner saves your city, trip dates, chosen shows, excluded shows and "booked" marks in your browser's local storage (inside the app, in the app's own storage). If you add a ticket confirmation, the PDF is read on your device only: it is never uploaded. Only the booking reference, the seat you approve and the file name are saved, again on your device. You can remove your selections at any time with <i>Clear all selections</i> in the planner, and everything by clearing this site's data in your browser or by uninstalling the app.</p>
<p>So that the planner keeps working on a poor connection, the app also keeps a copy of a few site files (the offline page, icons and the export libraries) on your device. These contain no personal data.</p>

<p>The browser also keeps the date of your last visit, so that we can count how many people come back. It holds no name or number. All we receive is "was here 1 to 7 days ago", "8 to 30 days ago" or "over 30 days ago", at most once a day, as part of the anonymous usage counter below. To switch the counter off in this browser, including this date, open <a href="/?notrack=1">this link</a> once.</p>

<h2>What we store on our server</h2>
<p><b>Shared plans.</b> When you press <i>Share plan</i>, a copy of the itinerary (city, dates, chosen shows, times and theatres) is stored so that the link works. Booking references, seats and ticket PDFs are never included. Next to it we store a salted, one-way hash of your IP address, used only to limit how many plans can be created per hour; the IP address itself is not stored. Anyone with the link can open the plan. Shared-plan pages are hidden from search engines. Email us with the link if you want a plan deleted.</p>
<p id="email"><b>Email me my plan.</b> When you press this button, we store the itinerary as for a shared plan and send it to the address you type, through our email provider (Resend). If you tick nothing else, that is the only email and we do not store your address. If you tick <i>remind me once before my trip</i>, we keep your address until that reminder has been sent, or until the trip starts, and then delete it. If you tick <i>be a member</i>, we keep it, with the city you chose, until you tell us to stop, and use it to send you updates about closing shows and new releases, once a week at most. There is no account and no password. We do this only because you asked (your consent), and we never use the address for anything else or give it to anyone else. When you ticked a box, the plan email has a link that deletes your address at once, and so does every member update. Resend keeps its own record of the emails it delivered for a while. To stop misuse we also keep a salted, one-way hash of the address and of your IP address for up to three days.</p>
<p><b>Anonymous usage counter.</b> To learn which pages and features are used, the site sends a short note when you open a page and when you take certain actions: dates chosen, plan finished, export, share, ticket button clicked, hotel link clicked, booking marked, shared plan opened, plan emailed (never the address), coming back on another day. Each note holds the action, the page path, the city, your country (a two-letter code worked out from your IP address by our host, Vercel), for a page view the name of the website that linked to it (for example google.com, never the full address), and for some actions the show or ticket seller. It also holds a salted hash of your IP address and the day, which changes every day and cannot be turned back into your IP address. It is used only to count distinct visitors per day and to stop abuse. No cookies, no device identifiers, no IP addresses.</p>
<p><b>Feedback.</b> If you use the contact form, we store your message, the topic, the page you came from and, only if you give it, your email address, so we can reply. Messages are forwarded to our mailbox by our email provider (Resend). Ask us and we will delete them.</p>
<p>Our database is hosted by Neon (Neon Postgres) and the website by Vercel, both in the United States.</p>

<h2>Analytics</h2>
<p>We use Vercel Web Analytics to count page views. It does not use cookies and does not track you across websites; it records the page, the referring website, and your country, device type, operating system and browser, and identifies visits only through a short-lived anonymous hash. See <a href="https://vercel.com/docs/analytics/privacy-policy" rel="noopener">Vercel's analytics privacy policy</a>.</p>

<h2>Ticket links and affiliate programmes</h2>
<p>We don't sell tickets. The ticket buttons open the websites of independent sellers, such as London Theatre Direct, SeatPlan and Ticketmaster. Some of these links are affiliate links run through Impact (impact.com): if you buy tickets after clicking, the seller may pay us a small commission at no extra cost to you. To make that work, the link passes through Impact's tracking domain, and Impact and the seller may set cookies and record the click and any purchase under their own privacy policies. The link tells them which of our pages the click came from (for example "show page" or "planner"), the show, and the name of the website or post that brought you to us that day (for example google.com), never who you are. Commissions never change which shows the planner suggests.</p>
<p><b>Hotel links.</b> "Hotels near this theatre" and "See hotels on Booking.com" are affiliate links too, run through Stay22 (stay22.com): they open Booking.com, and if you book a stay we may earn a small commission at no extra cost to you. The link holds the theatre, which of our pages it was on and, in your plan, your trip dates, so that Booking.com can show hotels for those nights. It never says who you are. Stay22 and Booking.com may set cookies and record the click and any booking under their own privacy policies. Nothing is sent to them unless you press the link.</p>

<h2>Other services your browser contacts</h2>
<ul>
<li>When you export a PDF or Excel file, or read a ticket PDF, your browser downloads the open-source libraries for that (jsPDF, PDF.js and similar) from cdnjs.cloudflare.com and cdn.jsdelivr.net. These services see your IP address as part of the download.</li>
<li>Show times are fetched by our server from public listings and from the Ticketmaster Discovery API. Your device does not contact those services for this, and nothing about you is sent to them.</li>
<li>"Map" links open Google Maps, and "Add to calendar" gives you a file for your own calendar app.</li>
</ul>

<h2>What we don't do</h2>
<p>We don't sell or rent personal data, don't use advertising networks or ad identifiers, don't build profiles, and don't use your location, contacts, camera, microphone or files (apart from a ticket PDF you choose to open, which never leaves your device).</p>

<h2>Children</h2>
<p>The planner is a general-audience travel tool and is not directed at children. We don't knowingly collect personal data from children.</p>

<h2>Your rights</h2>
<p>Depending on where you live (for example under the UK or EU GDPR, Israeli privacy law or US state laws), you may have the right to ask what we hold about you, to have it corrected or deleted, or to object to its use. Because we hold almost nothing that identifies you, the simplest way is to email <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a> with the shared-plan link or the date and wording of your message, and we will act on it within 30 days. You can also complain to your local data protection authority.</p>

<h2>How long we keep data</h2>
<p>Shared plans and feedback are kept until you ask us to delete them, or until we remove old entries. Email addresses are kept only as described under <a href="#email">Email me my plan</a>. Usage-counter entries hold no personal data and are kept as statistics.</p>

<h2>Changes</h2>
<p>If this policy changes, we will update the date at the top of this page. Significant changes will also be mentioned on the <a href="/about/">About page</a>.</p>
</div>
<div class="cta"><a class="btn primary" href="/#/plan">Open the planner</a><a class="btn" href="/about/#contact">Contact us</a></div>`;
  return layout({
    title: "Privacy policy | Musical Trip Planner",
    description: "How Musical Trip Planner (website and Android app) handles data: no accounts, plans saved on your device, anonymous counting, affiliate ticket and hotel links.",
    canonical: "/privacy/", h1: "Privacy policy", lead: "No accounts, no advertising, and your plan stays on your device",
    crumbs: [{ name: "Privacy" }], body,
    jsonld: [breadcrumbLd([{ name: "Planner", href: "/" }, { name: "Privacy", href: "/privacy/" }])]
  });
}

// ---------- terms of use (/terms/, linked from the Google Play listing) ----------
export const TERMS_UPDATED = "1 January 2027";
export function renderTerms() {
  const body = `<div class="about">
<p><b>Last updated:</b> ${TERMS_UPDATED}</p>
<p>These terms cover the Musical Trip Planner website (musicaltripplanner.com) and the Musical Trip Planner app for Android, which shows the same website. The service is run by Yuval Beck and Liesl. By using it you agree to these terms. Questions: <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a>.</p>

<h2>What the planner is</h2>
<p>Musical Trip Planner is a free tool that shows which musicals and other shows are playing in London's West End and on Broadway in New York on your travel dates, and helps you fit a matinee and an evening show into each day. There is no account, no sign-up and no charge for using it.</p>

<h2>We don't sell tickets</h2>
<p>We are not a ticket seller, box office or agent, and we are not affiliated with any production, theatre or producer. The ticket buttons open independent sellers such as London Theatre Direct, SeatPlan and Ticketmaster. Any purchase is made on the seller's website, is a contract between you and that seller, and is governed by the seller's own terms, prices, fees and refund rules. Questions about a booking, payment, refund or seat go to the seller.</p>
<p>Hotel links open Booking.com. We don't sell or recommend hotels: any booking is made on Booking.com, under its terms.</p>
<p>Some ticket links and the hotel links are affiliate links: if you buy or book after clicking, we may be paid a small commission at no extra cost to you. Commissions never change which shows the planner suggests.</p>

<h2>Schedules and prices can change</h2>
<p>Show times, prices, cast, closing dates and availability come from public listings and sellers' data and can change at any time. We try to keep them accurate but cannot guarantee it. Always check the time and details with the seller or the theatre before you book or travel. "Lowest price found" and similar figures are a guide only; the price you pay is the one shown by the seller.</p>

<h2>Your plan and shared links</h2>
<p>Your plan is saved on your own device. If you press <i>Share plan</i>, anyone with the link can open that plan; only share it with people you choose. You can ask us to delete a shared plan at any time. How we handle data is described in our <a href="/privacy/">privacy policy</a>.</p>

<h2>Fair use</h2>
<p>Please use the planner for personal trip planning. Don't try to disrupt the service, get around its limits, scrape it in bulk or use it for anything unlawful. Show names and theatre names belong to their owners and are used only to describe what is playing.</p>

<h2>No warranty</h2>
<p>The planner is provided free and "as is", without any guarantee that it will always be available, complete or error-free. To the extent the law allows, we are not responsible for losses that come from relying on its information, such as a changed show time, a missed performance or a purchase made with a third-party seller. Nothing in these terms limits rights you have under the consumer law of your country that cannot be excluded.</p>

<h2>Changes</h2>
<p>We may update the planner and these terms from time to time. When the terms change, we will update the date at the top of this page.</p>

<h2>Contact</h2>
<p>Musical Trip Planner, run by Yuval Beck and Liesl. Email: <a href="mailto:info@musicaltripplanner.com">info@musicaltripplanner.com</a>.</p>
</div>
<div class="cta"><a class="btn primary" href="/#/plan">Open the planner</a><a class="btn" href="/about/#contact">Contact us</a></div>`;
  return layout({
    title: "Terms of use | Musical Trip Planner",
    description: "Terms of use for Musical Trip Planner (website and Android app): a free planning tool; tickets are bought from independent sellers; schedules can change.",
    canonical: "/terms/", h1: "Terms of use", lead: "A free planning tool: tickets are bought from independent sellers",
    crumbs: [{ name: "Terms" }], body,
    jsonld: [breadcrumbLd([{ name: "Planner", href: "/" }, { name: "Terms", href: "/terms/" }])]
  });
}

// ---------- sitemap (used at build time) ----------
// <lastmod> is each page's own date, so Google can tell a new or changed page from the rest
// (8 Dec 2026; before, every page carried the build day). Pages that change every day (cf "daily")
// carry the build day; a show page carries the later of its "changed" date (the day its data last
// changed) and the date in its "review" field (the day it was added or checked); a guide carries
// its "updated" date; a page with no real date carries none.
// No date is ever later than the build day.
const isoDay = s => (String(s || "").match(/\d{4}-\d{2}-\d{2}/) || [""])[0];
// Every page in the sitemap as { loc, pr, cf, lastmod } (loc is a path). Also read by the nightly
// Google index check and the IndexNow pings (lib/index-check.js, 10 Dec 2026).
export function sitemapEntries(today = new Date().toISOString().slice(0, 10)) {
  const urls = [{ loc: "/", pr: "1.0", cf: "weekly" }, { loc: "/london/", pr: "0.8", cf: "daily" }, { loc: "/new-york/", pr: "0.8", cf: "daily" }, { loc: "/london/matinees/", pr: "0.7", cf: "daily" }, { loc: "/new-york/matinees/", pr: "0.7", cf: "daily" }, { loc: "/london/running-times/", pr: "0.6", cf: "weekly" }, { loc: "/new-york/running-times/", pr: "0.6", cf: "weekly" }, { loc: "/london/closing-soon/", pr: "0.7", cf: "daily" }, { loc: "/new-york/closing-soon/", pr: "0.7", cf: "daily" }, { loc: "/london/coming-soon/", pr: "0.7", cf: "daily" }, { loc: "/new-york/coming-soon/", pr: "0.7", cf: "daily" }, { loc: "/new-york/monday/", pr: "0.7", cf: "daily" }, { loc: "/new-york/sunday-evening/", pr: "0.7", cf: "daily" }, { loc: "/london/monday/", pr: "0.7", cf: "daily" }, { loc: "/london/sunday/", pr: "0.7", cf: "daily" }, { loc: "/london/this-week/", pr: "0.7", cf: "daily" }, { loc: "/new-york/this-week/", pr: "0.7", cf: "daily" }, { loc: "/london/this-weekend/", pr: "0.7", cf: "daily" }, { loc: "/new-york/this-weekend/", pr: "0.7", cf: "daily" }, { loc: "/london/two-shows-one-day/", pr: "0.7", cf: "daily" }, { loc: "/new-york/two-shows-one-day/", pr: "0.7", cf: "daily" }, { loc: "/london/no-interval/", pr: "0.6", cf: "weekly" }, { loc: "/london/shows-for-kids/", pr: "0.6", cf: "weekly", mod: "2026-12-18" }, ...Object.keys(CITIES).map(c => ({ loc: `/${c}/${STEP_FREE_SLUG}/`, pr: "0.6", cf: "monthly", mod: THEATRES_BY_CITY[c].map(t => t.checked).sort().pop() })), { loc: "/new-york/shows-for-kids/", pr: "0.6", cf: "weekly", mod: "2026-12-18" }, { loc: "/new-york/no-intermission/", pr: "0.6", cf: "weekly" }, { loc: "/guides/", pr: "0.6", cf: "monthly" }, { loc: "/about/", pr: "0.4", cf: "monthly" }, { loc: "/privacy/", pr: "0.2", cf: "yearly" }, { loc: "/terms/", pr: "0.2", cf: "yearly" }];
  for (const citySlug of Object.keys(CITIES)) for (const g of guide(citySlug)) urls.push({ loc: `/${citySlug}/${g.id}/`, pr: "0.7", cf: "weekly", mod: [isoDay(g.review), isoDay(g.changed)].sort().pop() });
  for (const g of GUIDES) urls.push({ loc: `/guides/${g.slug}/`, pr: "0.6", cf: "monthly", mod: isoDay(g.updated) });
  // Holiday weeks of the matinee pages (Thanksgiving, Christmas, New Year) while the week picker offers them.
  for (const loc of holidayWeekUrls(new Date(today + "T12:00:00Z"))) urls.push({ loc, pr: "0.6", cf: "daily" });
  // Christmas & New Year day pages while their date is within the listings' reach.
  for (const d of holidayDayUrls(new Date(today + "T12:00:00Z"))) urls.push({ loc: d.url, pr: "0.7", cf: "daily" });
  // The whole Christmas-to-New-Year fortnight (Phrase Scout, 5 Dec 2026), on the same terms.
  for (const w of christmasWeekUrls(new Date(today + "T12:00:00Z"))) urls.push({ loc: w.url, pr: "0.7", cf: "daily" });
  // Martin Luther King weekend on Broadway (23 Dec 2026), on the same terms.
  for (const which of Object.keys(HOLIDAY_WEEKENDS)) for (const w of holidayWeekendUrls(which, new Date(today + "T12:00:00Z"))) urls.push({ loc: w.url, pr: "0.7", cf: "daily" });
  // Month pages (18 Dec 2026): this month and the next two.
  for (const m of monthPageUrls(new Date(today + "T12:00:00Z"))) urls.push({ loc: m.url, pr: "0.7", cf: "weekly", mod: today });
  return urls.map(u => {
    const d = u.cf === "daily" ? today : (u.mod || "");
    return { loc: u.loc, pr: u.pr, cf: u.cf, lastmod: d ? (d > today ? today : d) : "" };
  });
}
export function sitemapXml(today = new Date().toISOString().slice(0, 10)) {
  const urls = sitemapEntries(today);
  const lastmod = u => u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u.loc}</loc>${lastmod(u)}<changefreq>${u.cf}</changefreq><priority>${u.pr}</priority></url>`).join("\n")}
</urlset>
`;
}

export function notFound() {
  return layout({ title: "Page not found | Musical Trip Planner", description: "This page does not exist.", canonical: "/", h1: "Page not found", lead: "", body: `<p>We couldn't find that page.</p><div class="cta"><a class="btn primary" href="/#/plan">Open the planner</a><a class="btn" href="/london/">West End musicals</a><a class="btn" href="/new-york/">Broadway musicals</a></div>` });
}
