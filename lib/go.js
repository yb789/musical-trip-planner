// GET /go?u=<seller page>&subId1=<where the click came from>
// vercel.json rewrites /go to /api/pages?type=go, which calls handleGo (the Hobby plan allows only
// 12 serverless functions, so this lives inside api/pages.js rather than its own api/ file).
// Redirects to the Impact affiliate link for that seller page. Only Ticketmaster UK/US, SeatPlan, London Theatre Direct and the
// official sites London Box Office / Broadway.com (no commission; sent on unchanged), plus hotels near a theatre
// (Booking.com through Stay22, lib/hotels.js), are accepted (sellerOf), so this can never send anyone to another site; the subId is
// limited to [a-z0-9-]. robots.txt disallows /go, so well-behaved crawlers stop here and no longer
// inflate Impact's click counts. Each hit is counted in our events table: go_click for browsers,
// go_bot when the user agent looks automated (those still get redirected). A browser that opted out of
// the counter (?notrack=1, static/events.js) adds nt=1 to the link: still redirected, not counted.
import { affiliateUrl, sellerOf, SUBID_RE } from "./site-pages.js";
import { readHotelPage } from "./hotels.js";
import { storeEvent, countryOf, dayHash } from "./events.js";
import { pageTag, pageOfTag, pageTagOfReferer, sourceTag, visitorSource } from "./sales.js";
import { failingSeatPlanShowPages, seatPlanShowPage } from "./link-check.js";

const BOT_RE = /bot|crawl|spider|slurp|preview|fetch|scan|check|monitor|headless|python|curl|wget|httpclient|java\/|go-http|axios|node-fetch|undici|facebookexternalhit|whatsapp|telegram|discord|slack|skype|embedly|bingpreview/i;
export const isBot = ua => !ua || BOT_RE.test(ua);

// 2026-11-13: crawlers with ordinary browser user agents were following the per-performance links on
// Broadway show pages (robots.txt says Disallow: /go): ~1,500 "clicks" in a month, each from a different
// IP, none of which had opened a page. Impact counted thousands of clicks for 1 sale. A person's click on
// a link makes the browser send Sec-Fetch-User: ?1 (Chrome, Edge, Firefox, Safari 16.4+, Android app);
// a crawler fetching the URL doesn't. Only those clicks were redirected straight away. Everything else gets
// a small "Continue to <seller>" page whose button POSTs back here, so a person can always go on, and a
// link-following crawler never reaches the seller or Impact.
// 2026-12-04: that header is no longer accepted by itself. In the 30 days to 4 Dec, 8,770 of the 9,939
// redirects counted as people were Ticketmaster links on Broadway show pages, from about 9,000 addresses
// that never opened a page (3,867 page views in all; the browser counted 221 real ticket clicks): a
// program that sends a browser's headers, this one included, with each request. Only the stamp below,
// which the site's own script adds at the moment of a real tap or click, sends a visitor straight on.
// A browser where that script did not run (blocked, or an old link in a PDF) gets the Continue page:
// one more tap, and the seller is still reached.
// 2026-11-14: Safari does not send Sec-Fetch-User, so every Safari and iPhone visitor got the Continue
// page. static/events.js now stamps a ticket link with the time (ck=<ms, base 36>) when a person really
// taps or clicks it; a fresh stamp counts as a person's click too. A crawler following the link as
// written has no stamp, and an old stamp (a copied link found later) is not accepted. A device whose
// clock is far off simply gets the Continue page.
const STAMP_MAX_AGE_MS = 30 * 60 * 1000, STAMP_MAX_AHEAD_MS = 5 * 60 * 1000;
export function isStampedClick(query, now = Date.now()) {
  const raw = typeof query?.ck === "string" ? query.ck : "";
  if (!/^[0-9a-z]{7,10}$/.test(raw)) return false;
  const age = now - parseInt(raw, 36);
  return age > -STAMP_MAX_AHEAD_MS && age < STAMP_MAX_AGE_MS;
}
const SELLER_NAME = { ticketmaster: "Ticketmaster", seatplan: "SeatPlan", ltd: "London Theatre Direct", londonboxoffice: "London Box Office", broadwaycom: "Broadway.com", stay22: "Booking.com" };
// Hotels (lib/hotels.js, 1 Jan 2027) are not tickets: other words, and their own count ("hotel_click"), so the ticket
// click numbers stay tickets only.
const isHotel = seller => seller === "stay22";
const escHtml = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export function continuePage(seller, action) {
  const name = SELLER_NAME[seller] || "the ticket seller";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Continue to ${escHtml(name)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f5f1e8;color:#181818;margin:0;padding:48px 16px;text-align:center}main{max-width:440px;margin:0 auto;background:#fffdf8;border:1px solid #ddd6ca;border-radius:16px;padding:24px}button{min-height:48px;padding:12px 22px;border-radius:12px;border:0;background:#1f4b3f;color:#fff;font-size:17px;font-weight:600;cursor:pointer}p{color:#6b665f}.check{color:#181818;background:#fff7e0;border:1px solid #ecd9a0;border-radius:10px;padding:10px 12px;margin:0 0 18px;font-size:15px}</style></head>
<body><main><h1 style="font:700 22px/1.3 Georgia,serif;margin:0 0 12px">Continue to ${escHtml(name)}</h1><p>You're leaving Musical Trip Planner. ${isHotel(seller) ? "Hotels are booked" : "Tickets are sold"} on ${escHtml(name)}'s own site.</p>
<p class="check"><b>Before you pay</b>, check that it shows the right ${isHotel(seller) ? "place and dates" : "show, date and time"}.</p>
<form method="post" action="${escHtml(action)}"><button type="submit">Continue to ${escHtml(name)} →</button></form>
<p style="font-size:14px;margin-top:18px"><a href="/">Back to Musical Trip Planner</a></p></main></body></html>`;
}

// Answer to the continue page's button: sends the browser to the seller with a meta refresh and a script,
// plus a plain link in case both are switched off.
export function onwardPage(seller, target) {
  const name = SELLER_NAME[seller] || "the ticket seller";
  const t = escHtml(target);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta http-equiv="refresh" content="0;url=${t}"><title>Opening ${escHtml(name)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#f5f1e8;color:#181818;margin:0;padding:48px 16px;text-align:center}a{color:#1f4b3f;font-weight:600}</style></head>
<body><p>Opening ${escHtml(name)}…</p><p><a id="on" rel="nofollow sponsored" href="${t}">Tap here if nothing happens</a></p>
<script>location.replace(document.getElementById("on").href)</script></body></html>`;
}

// 2026-11-10: a SeatPlan date link (…/x-tickets/tickets/14-nov-2026/7-30pm/) whose show failed the
// nightly link check (lib/link-check.js) goes to that show's SeatPlan page instead, so visitors never
// land on a wrong or general page. Waits at most 300 ms for the list; without it the link is kept.
export async function safeSeatPlanUrl(u, badPagesImpl = failingSeatPlanShowPages) {
  const showPage = seatPlanShowPage(u);
  if (!showPage) return u;
  const bad = await Promise.race([badPagesImpl().catch(() => null), new Promise(ok => setTimeout(() => ok(null), 300))]);
  return bad && bad.has(showPage) ? showPage : u;
}

export function resolve(query, tags = {}) {
  const u = typeof query?.u === "string" ? query.u.slice(0, 1000) : "";
  const seller = sellerOf(u);
  if (!seller) return null;
  const raw = typeof query?.subId1 === "string" ? query.subId1.toLowerCase() : "";
  const subId = SUBID_RE.test(raw) ? raw : "";
  return { seller, subId, target: affiliateUrl(u, subId, tags) };
}

const cityOf = u => readHotelPage(u) ? (/, London$/.test(readHotelPage(u).address) ? "london" : "broadway") : (/ticketmaster\.co\.uk|seatplan\.com\/london|londonboxoffice\.co\.uk|londontheatredirect\.com/i.test(u) ? "london" : /ticketmaster\.com|seatplan\.com\/new-york|broadway\.com/i.test(u) ? "broadway" : "");

// 21 Dec 2026, for the sales record (lib/sales.js): a person's click also tells Impact which page of ours
// it came from (subId3) and what brought the visitor to the site that day (subId2: the first source of
// their page views, as in the daily email). The page comes from the Referer header; the Continue page
// passes it on as pg=. Never holds the visitor up: a source not read in time is left out, and the sale
// is matched to our click counter later instead.
export async function handleGo(req, res, { store = storeEvent, sourceOf = visitorSource } = {}) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "POST") { res.setHeader("Allow", "GET, HEAD, POST"); return res.status(405).end(); }
  let r = resolve(req.query || {});
  let u = req.query?.u;
  if (r && r.seller === "seatplan") {
    const safe = await safeSeatPlanUrl(String(req.query.u).slice(0, 1000));
    if (safe !== String(req.query.u).slice(0, 1000)) r = resolve({ ...req.query, u: (u = safe) });
  }
  if (!r) {
    res.status(400);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end('<!doctype html><meta charset="utf-8"><title>Link not recognised</title><p>This ticket link is not recognised. <a href="/">Back to Musical Trip Planner</a></p>');
  }
  const ua = String(req.headers["user-agent"] || "");
  // POST = the button on the continue page; GET with a fresh ck stamp = a person's click on our link.
  const person = !isBot(ua) && (req.method === "POST" || isStampedClick(req.query));
  const page = pageTagOfReferer(req.headers) || (typeof req.query?.pg === "string" ? pageTag(pageOfTag(req.query.pg)) : "");
  let source = "";
  // A program that follows a hotel link is not counted at all: only people's hotel clicks are of use.
  if (req.method !== "HEAD" && String(req.query?.nt || "") !== "1" && (person || !isHotel(r.seller))) {
    const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "";
    const ev = { event: isHotel(r.seller) ? "hotel_click" : person ? "go_click" : "go_bot", page: "/go", city: cityOf(String(req.query.u)), seller: r.seller, show: r.subId };
    // Count the click, but never hold the visitor up for more than ~0.4 s or fail the redirect.
    const stored = store(ev, ip, countryOf(req.headers)).catch(err => console.error("go: event store failed", err));
    const found = person && !isHotel(r.seller) ? sourceOf(dayHash(ip)).then(ref => { source = sourceTag(ref); }).catch(err => console.error("go: source not read", err)) : null;
    await Promise.race([Promise.all([stored, found]), new Promise(ok => setTimeout(ok, 400))]);
  }
  if (!person) {
    // Same URL as this request, so the button's POST carries u / subId1 / nt unchanged, plus our page.
    const again = String(req.url || "/go");
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(req.method === "HEAD" ? "" : continuePage(r.seller, page && !/[?&]pg=/.test(again) ? `${again}${again.includes("?") ? "&" : "?"}pg=${encodeURIComponent(page)}` : again));
  }
  const target = resolve({ ...req.query, u }, { source, page }).target;
  if (req.method === "POST") {
    // 2026-11-14: the site's Content-Security-Policy says form-action 'self', and Safari and Chrome apply
    // that to redirects after a form is sent too. A 303 to the seller was therefore blocked and the button
    // did nothing. The button's POST now gets a page that moves the browser on by itself (not a redirect).
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.end(onwardPage(r.seller, target));
  }
  res.statusCode = 303;
  res.setHeader("Location", target);
  return res.end();
}
