// Ticketmaster "too many requests" (8 Dec 2026). Live site, 7 Dec: Ticketmaster refused link lookups
// with HTTP 429 in bursts (209 errors in 12 hours in the Vercel log), so visitors got no Ticketmaster
// button, and /api/tm-link kept the empty answer for five minutes for everyone after them. Three causes:
// a refused lookup was never tried again; the empty answer was cached; and the Christmas day pages
// asked for every performance's link in the same instant.
//
// The first three tests check the site's code with a made-up Ticketmaster (local copy only). The
// fourth renders a Christmas day page from the code and counts how many lookups are open at once.
// The last opens the planner (local copy or the deployed site) and checks its own second try.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

// A made-up Ticketmaster: `answers` is the list of HTTP statuses it gives, in order (the last repeats).
const SETUP = `
  import { showPerformances, entryForName, tmWaitMs } from "./lib/site-pages.js";
  import handler from "./api/tm-link.js";
  process.env.TICKETMASTER_API_KEY = "test";
  const ev = (date, time) => ({ name: "Wicked", url: "https://www.ticketmaster.co.uk/wicked/event/" + date + time.replace(":", ""),
    dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: "onsale" } },
    _embedded: { venues: [{ name: "Apollo Victoria Theatre", city: { name: "London" } }] } });
  const tm = answers => { const f = async () => { const s = answers[Math.min(f.calls++, answers.length - 1)];
    return s === 200 ? { ok: true, status: 200, json: async () => ({ _embedded: { events: [ev("2026-12-12", "19:30")] } }) } : { ok: false, status: s, json: async () => ({}) }; };
    f.calls = 0; return f; };
  const waits = []; const sleep = async ms => { waits.push(ms); };
  const wicked = entryForName("london", "Wicked");
  const ask = async (query, fetchImpl) => { const out = { headers: {} };
    const res = { status(s) { out.status = s; return res; }, setHeader(k, v) { out.headers[k] = v; }, end(b) { out.body = JSON.parse(b); } };
    await handler({ method: "GET", query, tmOptions: { fetchImpl, sleep } }, res); return out; };
`;

test.describe("Ticketmaster's request limit", () => {
  test("a refused lookup is tried again after a short wait, and then answers", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${SETUP}
      const f = tm([429, 429, 200]);
      const got = await showPerformances("london", wicked, { start: "2026-12-11", days: 3, fetchImpl: f, sleep });
      const g = tm([429]);
      const gaveUp = await showPerformances("london", wicked, { start: "2026-12-14", days: 3, fetchImpl: g, sleep });
      const h = tm([500]);
      const broken = await showPerformances("london", wicked, { start: "2026-12-17", days: 3, fetchImpl: h, sleep });
      console.log(JSON.stringify({ ok: got.ok, n: got.performances.length, calls: f.calls, waits: waits.slice(0, 2),
        gaveUp: { ok: gaveUp.ok, reason: gaveUp.reason, calls: g.calls }, broken: { ok: broken.ok, reason: broken.reason, calls: h.calls } }));`);
    expect(r.ok).toBe(true);
    expect(r.n).toBe(1);
    expect(r.calls).toBe(3);
    // Two waits, the second longer than the first, both short enough for a visitor who is waiting.
    expect(r.waits.length).toBe(2);
    expect(r.waits[0]).toBeGreaterThanOrEqual(300);
    expect(r.waits[1]).toBeGreaterThan(r.waits[0]);
    expect(r.waits[1]).toBeLessThanOrEqual(2500);
    // Still refused after three tries: give up, and say why. Another kind of error is not retried.
    expect(r.gaveUp).toEqual({ ok: false, reason: "rate-limited", calls: 3 });
    expect(r.broken).toEqual({ ok: false, reason: "error", calls: 1 });
  });

  test("an answer from the last day is used when Ticketmaster refuses, and one lookup serves callers that ask together", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${SETUP}
      const f = tm([200, 429]);
      const o = { start: "2026-12-11", days: 3, fetchImpl: f, sleep };
      const first = await showPerformances("london", wicked, o);
      const again = await showPerformances("london", wicked, { ...o, maxAge: 0 });      // too old to reuse: asks again, is refused
      const g = tm([200]);
      const p = { start: "2026-12-20", days: 3, fetchImpl: g, sleep };
      const both = await Promise.all([showPerformances("london", wicked, p), showPerformances("london", wicked, p), showPerformances("london", wicked, p)]);
      console.log(JSON.stringify({ first: first.ok, again: { ok: again.ok, n: again.performances.length, stale: !!again.stale }, calls: f.calls,
        together: { ok: both.every(x => x.ok), calls: g.calls } }));`);
    expect(r.first).toBe(true);
    expect(r.again).toEqual({ ok: true, n: 1, stale: true });
    expect(r.calls).toBe(4); // the first answer, then three refused tries
    expect(r.together).toEqual({ ok: true, calls: 1 });
  });

  test("lookups to Ticketmaster are spaced out, and a refusal is not kept for the next visitor", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${SETUP}
      // Ten lookups asked in the same instant get turns a little apart; a queue that is too long says so.
      const turns = []; for (let i = 0; i < 10; i++) turns.push(tmWaitMs(1000));
      let busy = 0; for (let i = 0; i < 40; i++) if (tmWaitMs(1000) < 0) busy++;
      const q = { city: "london", name: "Wicked", date: "2026-12-12", time: "19:30" };
      const refused = await ask({ ...q, date: "2026-12-26" }, tm([429]));
      const found = await ask(q, tm([200]));
      const none = await ask({ ...q, time: "14:30" }, tm([200]));
      console.log(JSON.stringify({ turns, busy, refused, found: { url: found.body.url, retry: found.body.retry, cache: found.headers["Cache-Control"] },
        none: { body: none.body, cache: none.headers["Cache-Control"] } }));`);
    expect(r.turns[0]).toBe(0);
    for (let i = 1; i < r.turns.length; i++) expect(r.turns[i] - r.turns[i - 1], "at most five lookups a second").toBeGreaterThanOrEqual(200);
    expect(r.busy).toBeGreaterThan(0);
    // Refused: no button for now, the page is told to ask once more, and nothing is cached.
    expect(r.refused.status).toBe(200);
    expect(r.refused.body).toEqual({ url: "", retry: true });
    expect(r.refused.headers["Cache-Control"]).toBe("no-store");
    // A real answer (a link, or "Ticketmaster does not sell this performance") is cached as before.
    expect(r.found.url).toContain("/go?u=");
    expect(r.found.retry).toBeUndefined();
    expect(r.found.cache).toContain("s-maxage=3600");
    expect(r.none.body).toEqual({ url: "" });
    expect(r.none.cache).toContain("s-maxage=3600");
  });

  test("a Christmas day page asks for a few links at a time, and asks again once when told to", async ({ page }) => {
    test.skip(!LOCAL, CODE_ONLY);
    const html = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const names = ["Wicked", "Hamilton", "The Lion King", "Les Misérables", "The Phantom of the Opera", "Mamma Mia!", "The Book of Mormon", "Matilda The Musical"];
      const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-12-05T03:00:00Z", shows: [],
        schedule: { "2026-12-26": names.flatMap(n => [[n, "14:30"], [n, "19:30"]]) } };
      console.log(JSON.stringify(renderHolidayDay("london", "boxing-day", data, { now, spShows: [] })));`);
    let open = 0, most = 0;
    const asked = new Map();
    await page.route("**/api/tm-link**", async r => {
      const u = new URL(r.request().url());
      const k = u.searchParams.get("name") + " " + u.searchParams.get("time");
      const n = (asked.get(k) || 0) + 1;
      asked.set(k, n);
      open++; most = Math.max(most, open);
      await new Promise(done => setTimeout(done, 150));
      open--;
      // Wicked's evening is refused the first time; everything else answers with a link.
      const body = k === "Wicked 19:30" && n === 1 ? { url: "", retry: true } : { url: "/go?u=https%3A%2F%2Fwww.ticketmaster.co.uk%2Fx&subId1=holiday-x" };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.route("https://musicaltripplanner.test/**", r => {
      const u = new URL(r.request().url());
      if (u.pathname.startsWith("/api/tm-link")) return r.fallback();
      if (u.pathname === "/london/boxing-day/") return r.fulfill({ status: 200, contentType: "text/html", body: html });
      return r.fulfill({ status: 204, body: "" });
    });
    await page.goto("https://musicaltripplanner.test/london/boxing-day/");
    const chips = page.locator("a.chip.tm");
    const total = await chips.count();
    expect(total).toBeGreaterThanOrEqual(8);
    // Every button appears in the end, the refused one too (asked a second time, and only it).
    // (A long wait: the second try comes 2.5 seconds later, and a busy test machine is slow.)
    await expect(page.locator("a.chip.tm:not([hidden])")).toHaveCount(total, { timeout: 30_000 });
    expect(most, "lookups open at the same moment").toBeLessThanOrEqual(3);
    expect(asked.get("Wicked 19:30")).toBe(2);
    expect([...asked.values()].filter(n => n > 1).length).toBe(1);
  });

  test("leaving a Christmas day page stops its lookups", async ({ page }) => {
    // Live site, 8 Dec 2026 (right after PR #151), Safari: the tests opened a Christmas page and moved
    // on while its lookups were still queued. Each lookup the browser cancelled started the next one
    // at once, so the whole queue was fired at a page that was already closing, and Safari reported
    // each as a script error (18 on /london/christmas-week/). A page that is being left must not
    // start new lookups.
    test.skip(!LOCAL, CODE_ONLY);
    const html = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const names = ["Wicked", "Hamilton", "The Lion King", "Les Misérables", "The Phantom of the Opera", "Mamma Mia!", "The Book of Mormon", "Matilda The Musical"];
      const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-12-05T03:00:00Z", shows: [],
        schedule: { "2026-12-26": names.flatMap(n => [[n, "14:30"], [n, "19:30"]]) } };
      console.log(JSON.stringify(renderHolidayDay("london", "boxing-day", data, { now, spShows: [] })));`);
    let asked = 0;
    // Slow answers, so the queue is still long when the visitor leaves.
    await page.route("**/api/tm-link**", async r => {
      asked++;
      await new Promise(done => setTimeout(done, 1500));
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "" }) }).catch(() => {});
    });
    await page.route("https://musicaltripplanner.test/**", r => {
      const u = new URL(r.request().url());
      if (u.pathname.startsWith("/api/tm-link")) return r.fallback();
      if (u.pathname === "/london/boxing-day/") return r.fulfill({ status: 200, contentType: "text/html", body: html });
      if (u.pathname === "/elsewhere/") return r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Elsewhere</title><h1>Elsewhere</h1>" });
      return r.fulfill({ status: 204, body: "" });
    });
    await page.goto("https://musicaltripplanner.test/london/boxing-day/");
    expect(await page.locator("a.chip.tm").count()).toBeGreaterThanOrEqual(8);
    await expect.poll(() => asked).toBe(3);
    await page.goto("https://musicaltripplanner.test/elsewhere/");
    await expect(page.locator("h1")).toHaveText("Elsewhere");
    await page.waitForTimeout(2500);
    // Only the three that were already out; the rest of the queue was dropped. (The check for script
    // errors that every test carries covers Safari's complaint.)
    expect(asked).toBe(3);
  });

  test("the planner asks once more for a refused link, and only once", async ({ page }) => {
    // The planner's own lookup (the chosen show's card, the booking checklist, the exports). The
    // answers are made up here, so nothing is asked of Ticketmaster.
    const asked = new Map();
    await page.route("**/api/tm-link**", r => {
      const name = new URL(r.request().url()).searchParams.get("name");
      const n = (asked.get(name) || 0) + 1;
      asked.set(name, n);
      // Wicked is refused the first time and found the second; Hamilton is refused every time.
      const body = name === "Wicked" && n > 1 ? { url: "/go?u=https%3A%2F%2Fwww.ticketmaster.co.uk%2Fx&subId1=planner-wicked" } : { url: "", retry: true };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.goto("/");
    await page.waitForFunction(() => typeof tmLinkHtml === "function" && typeof tmLinks !== "undefined");
    const first = await page.evaluate(() => [tmLinkHtml({ name: "Wicked", time: "19:30" }, "2026-12-12"), tmLinkHtml({ name: "Hamilton", time: "19:30" }, "2026-12-12")]);
    expect(first).toEqual(["", ""]); // no button until an answer is in
    const stored = name => page.evaluate(n => tmLinks.get(tmKey({ name: n, time: "19:30" }, "2026-12-12")), name);
    await expect.poll(() => stored("Wicked"), { timeout: 15_000 }).toContain("/go?u=");
    expect(await page.evaluate(() => tmLinkHtml({ name: "Wicked", time: "19:30" }, "2026-12-12"))).toMatch(/class="ticket-link tm-link"[^>]*href="\/go\?u=/);
    // Hamilton: asked twice, then no button (not asked for ever).
    await expect.poll(() => stored("Hamilton"), { timeout: 15_000 }).toBe("");
    await page.waitForTimeout(3000);
    expect(asked.get("Wicked")).toBe(2);
    expect(asked.get("Hamilton")).toBe(2);
  });
});
