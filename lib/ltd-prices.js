// London Theatre Direct's own lowest price for each performance (29 Dec 2026, Yuval: "can we … check
// what is the lowest price in each vendor?"), for its button in the finished plan, and its number for the
// performance (30 Dec 2026), so the button opens that date and time and not the show page, which starts on today.
//
// Its show page (…/musical/wicked-tickets) carries one record per performance, months ahead:
//   {"performanceId":789741,"performanceDate":"2027-01-12T19:30:00","priceFrom":25.0,…,
//    "ticketsAvailability":0,…,"ticketsCount":862,…}
// The page shows visitors the same number ("7:30 pm · From £49"), booking fee included by its terms.
// ticketsAvailability 2 is sold out (priceFrom 0.0): no price. When the page can't be read, is not in
// pounds or refuses us, there is no price and the button stays as it was. Only show pages are read,
// never /booking/ (its robots.txt asks robots to stay out of there).
const CACHE_MS = 60 * 60 * 1000, FAIL_CACHE_MS = 10 * 60 * 1000;
const cache = new Map(), pending = new Map();
const NONE = Object.freeze({ ok: false, prices: {}, ids: {} });

export const ltdShowPageOf = url => (/^https:\/\/www\.londontheatredirect\.com\/(musical|play|pantomime)\/[a-z0-9-]+$/.test(String(url || "")) ? String(url) : "");

// { prices: { "2027-01-12 19:30": 25, … }, ids: { "2027-01-12 19:30": 789741, … } } from a show page's text.
export function ltdPagePerformances(html) {
  const text = String(html || ""), prices = {}, ids = {};
  if (!/"(?:priceCurrency|currency)":\s*"GBP"/.test(text)) return { prices, ids };
  for (const m of text.matchAll(/\{"performanceId":(\d+),"performanceDate":"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})[^"]*","priceFrom":(\d+(?:\.\d+)?)[^{}]*?"ticketsAvailability":(-?\d+)/g)) {
    const at = `${m[2]} ${m[3]}`, price = Number(m[4]), left = Number(m[5]);
    if (!(price > 0) || (left !== 0 && left !== 1)) continue;
    if (!(prices[at] <= price)) { prices[at] = price; ids[at] = Number(m[1]); }
  }
  return { prices, ids };
}

// { ok, prices, ids } for a London Theatre Direct show page; ok:false when no price could be read. Never throws.
export async function ltdPrices(url, { fetchImpl = fetch, now = Date.now() } = {}) {
  const page = ltdShowPageOf(url);
  if (!page) return NONE;
  const hit = cache.get(page);
  if (hit && now - hit.at < (hit.value.ok ? CACHE_MS : FAIL_CACHE_MS)) return hit.value;
  if (pending.has(page)) return pending.get(page); // visitors asking together share one read
  const read = (async () => {
    let value = NONE;
    try {
      const r = await fetchImpl(page, {
        headers: { "User-Agent": "MusicalTripPlanner/1.0 (+https://musicaltripplanner.com)", "Accept": "text/html", "Accept-Language": "en-GB,en;q=0.9" },
        redirect: "follow", signal: AbortSignal.timeout(8000)
      });
      if (r.status === 200) {
        const found = ltdPagePerformances(await r.text());
        if (Object.keys(found.prices).length) value = { ok: true, ...found };
      }
    } catch (e) { /* no price */ }
    cache.set(page, { at: now, value });
    return value;
  })();
  pending.set(page, read);
  try { return await read; } finally { pending.delete(page); }
}
