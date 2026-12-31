// Which dates SeatPlan still has tickets for (20 Dec 2026, Yuval: a sold-out date shows a grey
// "Sold out on SeatPlan" button that still opens SeatPlan's show page, where the other dates are).
//
// SeatPlan's show page (…/paddington-musical-tickets/) lists its next performances that have tickets,
// each as a link …/tickets/22-dec-2026/2-00pm/. Paddington on 20 Dec: the list jumped from 22 Dec to
// 13 Jan, and SeatPlan's calendar showed nothing in between. A date that is before the last listed one
// and missing from the list has no tickets on SeatPlan. Nothing is said about a date after the last
// listed one, about a page SeatPlan refused to show us, or about a date the list has at another time.
// When unsure, the button stays a normal one: a wrong "sold out" would cost a sale.
import { tmStore } from "./tm-store.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const CACHE_MS = 3 * 60 * 60 * 1000, FAIL_CACHE_MS = 10 * 60 * 1000;
const cache = new Map();
// Since 30 Dec 2026 a page that was read is also kept in the database (lib/tm-store.js), so all servers
// share it and a new deployment doesn't read every page again. An answer older than CACHE_MS is never
// used, not even when SeatPlan refuses: an old "sold out" could be wrong.
const storeKey = page => `seatplan-dates|${page}`;

// Dates (YYYY-MM-DD) of the performances a SeatPlan show page links to.
export function seatPlanListedDates(html) {
  const listed = new Set();
  for (const m of String(html || "").matchAll(/\/tickets\/(\d{1,2})-([a-z]{3})-(\d{4})\/[0-9a-z-]+\//gi)) {
    const month = MONTHS.indexOf(m[2].toLowerCase());
    if (month >= 0) listed.add(`${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  }
  return listed;
}

// True only when the page proves SeatPlan has no tickets for that date (see the rule above).
export function seatPlanSoldOutOn(listed, date) {
  const dates = [...(listed || [])];
  if (!dates.length || !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || dates.includes(date)) return false;
  return dates.some(d => d > date);
}

// The show page a SeatPlan link belongs to, or "" (only seatplan.com/london|new-york/<x>-tickets/).
export function seatPlanShowPageOf(url) {
  const m = /^https:\/\/(?:www\.)?seatplan\.com\/(london|new-york)\/([a-z0-9-]+-tickets)\/(?:tickets\/[^?#]*)?(?:[?#].*)?$/i.exec(String(url || ""));
  return m ? `https://seatplan.com/${m[1].toLowerCase()}/${m[2].toLowerCase()}/` : "";
}

export function judgeSeatPlanShowPage({ status, html }) {
  if (status !== 200 || /just a moment|attention required|captcha|awswaf/i.test(String(html || "").slice(0, 3000))) return { ok: false, listed: [] };
  const listed = [...seatPlanListedDates(html)].sort();
  return { ok: listed.length > 0, listed };
}

// { ok, listed: [dates], last } for a SeatPlan show page; ok:false when it couldn't be read. Never throws.
export async function seatPlanAvailability(url, { fetchImpl = fetch, now = Date.now(), store = fetchImpl === fetch ? tmStore : null } = {}) {
  const page = seatPlanShowPageOf(url);
  if (!page) return { ok: false, listed: [], last: "" };
  const hit = cache.get(page);
  if (hit && now - hit.at < (hit.value.ok ? CACHE_MS : FAIL_CACHE_MS)) return hit.value;
  const kept = store && await store.get(storeKey(page));
  if (kept?.value?.ok && now - kept.at < CACHE_MS) { cache.set(page, kept); return kept.value; }
  let value;
  try {
    const r = await fetchImpl(page, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/150 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-GB,en;q=0.9"
      },
      redirect: "follow", signal: AbortSignal.timeout(8000)
    });
    const v = judgeSeatPlanShowPage({ status: r.status, html: await r.text() });
    value = { ...v, last: v.listed[v.listed.length - 1] || "" };
  } catch (e) {
    value = { ok: false, listed: [], last: "" };
  }
  cache.set(page, { at: now, value });
  if (value.ok && store) await store.put(storeKey(page), value);
  return value;
}
