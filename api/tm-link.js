// GET /api/tm-link?city=london|broadway&name=<show>&date=YYYY-MM-DD&time=HH:MM[&src=holiday|week|weekend|mlk|presidents]
// Returns { url } — the Ticketmaster page for that exact performance, wrapped in the Impact affiliate
// link — or { url: "" } when Ticketmaster doesn't sell it (the planner then shows no Ticketmaster button).
// Uses the licensed Discovery API through lib/site-pages.js (same lookup as the show pages).
//
// GET /api/tm-link?seatplan=<SeatPlan show or date link>  (20 Dec 2026)
// Returns { ok, listed: [YYYY-MM-DD…], last } — the dates SeatPlan's show page still lists tickets for
// (lib/seatplan-availability.js). The planner greys a SeatPlan button "Sold out on SeatPlan" only for a
// date before `last` that is not listed. It lives here because the site has no room for another function.
import { entryForName, showPerformances, goPath } from "../lib/site-pages.js";
import { seatPlanAvailability, seatPlanShowPageOf } from "../lib/seatplan-availability.js";

const CITY = { london: "london", broadway: "new-york" };
const mins = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

export function pickPerformance(performances, date, time) {
  const day = performances.filter(p => p.date === date && p.url && !/cancel/i.test(p.status));
  const want = mins(time);
  const exact = day.find(p => p.time === time) || day.find(p => want >= 0 && Math.abs(mins(p.time) - want) <= 15);
  if (exact) return exact;
  // Same session only (matinee before 17:00, evening after), and only when it is unambiguous.
  const evening = want >= 1020;
  const same = day.filter(p => mins(p.time) >= 0 && (mins(p.time) >= 1020) === evening);
  return same.length === 1 && want < 0 ? same[0] : null;
}

export default async function handler(req, res) {
  const send = (status, body, cache) => {
    res.status(status);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", cache || "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "GET") return send(405, { error: "GET only" });
  const q = req.query || {};
  if (q.seatplan !== undefined) {
    if (!seatPlanShowPageOf(String(q.seatplan))) return send(400, { error: "not a SeatPlan show link" });
    const a = await seatPlanAvailability(String(q.seatplan), req.spOptions || {}); // spOptions: tests only
    return send(200, a, a.ok ? "public, s-maxage=10800, stale-while-revalidate=3600" : "public, s-maxage=600");
  }
  const citySlug = CITY[String(q.city || "")];
  const name = String(q.name || "").slice(0, 120);
  const date = String(q.date || "");
  const time = String(q.time || "").slice(0, 5);
  if (!citySlug || !name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return send(400, { error: "city, name and date are required" });
  const show = entryForName(citySlug, name);
  if (!show) return send(200, { url: "" }, "public, s-maxage=86400, stale-while-revalidate=86400");
  // One lookup answers for the show's whole month (30 Dec 2026; it used to be one lookup per date, so a
  // "this weekend" page needed over a hundred). A day more on both sides: Ticketmaster's window is UTC
  // (a New York 8pm show starts after midnight UTC).
  // `req.tmOptions` exists only in the tests (a made-up Ticketmaster); a visitor's request can't set it.
  const r = await showPerformances(citySlug, show, { ...(req.tmOptions || {}), start: addDays(date.slice(0, 7) + "-01", -1), days: 33 });
  // Ticketmaster refused the lookup ("too many requests"): no button for now, but the answer is not
  // kept (it used to be cached for five minutes, so the next visitors got no button either) and the
  // page is told to ask once more. Other failures are kept for a minute, not five.
  if (!r.ok && r.reason === "rate-limited") return send(200, { url: "", retry: true }, "no-store");
  if (!r.ok) return send(200, { url: "" }, r.reason === "no-key" ? "public, s-maxage=300" : "public, s-maxage=60");
  const p = pickPerformance(r.performances, date, time);
  let url = "";
  if (p) {
    // subId names where the click came from: the planner (default), a Christmas & New Year day page
    // ("holiday"), a "this weekend" page ("weekend", 15 Dec 2026), the week's timetable ("week", 1 Jan 2027), the Martin Luther King weekend
    // page ("mlk", 23 Dec 2026) or the Presidents' Day weekend page ("presidents", 28 Dec 2026).
    const src = ["holiday", "week", "weekend", "mlk", "presidents"].includes(q.src) ? q.src : "planner";
    const tracked = goPath(p.url, `${src}-${show.id}`); // /go?u=…&subId1=<src>-<id> (lib/go.js adds Impact)
    if (tracked !== p.url) url = tracked; // only Ticketmaster pages get a button
  }
  return send(200, { url }, "public, s-maxage=3600, stale-while-revalidate=86400");
}
