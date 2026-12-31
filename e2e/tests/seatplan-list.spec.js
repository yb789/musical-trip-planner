// SeatPlan's list of shows, read from two of its pages (29 Dec 2026). When one page failed, the half
// list was kept for six hours, and so were the show pages made with it: Jumpers and Derren Brown lost
// their SeatPlan button although SeatPlan sells both. Checks the site's code with a made-up SeatPlan
// and Ticketmaster (local copy only).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

// `down` makes SeatPlan's second page fail; `clock` moves the time.
const SETUP = `
  let down = false, reads = 0, clock = Date.parse("2026-12-29T15:00:00Z");
  Date.now = () => clock;
  const link = n => '<a href="/london/' + n + '-tickets/">' + n + '</a>';
  globalThis.fetch = async u => {
    const url = String(u);
    if (url.includes("ticketmaster")) return { ok: true, status: 200, json: async () => ({}) };
    reads++;
    const second = !url.includes("whats-on");
    if (second && down) return { ok: false, status: 503, text: async () => "" };
    return { ok: true, status: 200, text: async () => link(second ? "second-show" : "first-show") };
  };
`;

test.describe("SeatPlan's show list", () => {
  test.beforeEach(() => { test.skip(!LOCAL, CODE_ONLY); });

  test("half a list is read again after two minutes, a whole one after six hours", () => {
    const r = inSite(`${SETUP}
      const { loadSeatPlanShows, seatPlanListReady } = await import("./lib/seatplan.js");
      const names = async () => ({ n: (await loadSeatPlanShows("london")).map(s => s.name), ready: seatPlanListReady("london"), reads });
      const out = [];
      down = true; out.push(await names());
      down = false; clock += 60e3; out.push(await names());        // too soon: the half list
      clock += 90e3; out.push(await names());                      // read again, now whole
      clock += 5 * 3600e3; out.push(await names());                // still kept
      down = true; clock += 2 * 3600e3; out.push(await names());   // old, and a page fails: nothing is lost
      console.log(JSON.stringify(out));`);
    expect(r).toEqual([
      { n: ["first-show"], ready: false, reads: 2 },
      { n: ["first-show"], ready: false, reads: 2 },
      { n: ["first-show", "second-show"], ready: true, reads: 4 },
      { n: ["first-show", "second-show"], ready: true, reads: 4 },
      { n: ["first-show", "second-show"], ready: false, reads: 6 },
    ]);
  });

  test("a show page made without SeatPlan's whole list is kept half an hour, not six", () => {
    const r = inSite(`${SETUP}
      process.env.TICKETMASTER_API_KEY = "test";
      const { guide, key } = await import("./lib/site-pages.js");
      const real = globalThis.fetch;
      const ev = { name: "Second Show", url: "https://www.ticketmaster.co.uk/x/event/1", dates: { start: { localDate: "2027-01-02", localTime: "19:00:00", dateTime: "2027-01-02T19:00:00Z" }, status: { code: "onsale" } } };
      globalThis.fetch = async u => String(u).includes("ticketmaster") ? { ok: true, status: 200, json: async () => ({ _embedded: { events: [ev] } }) } : real(u);
      guide("london").push({ id: "second-show", title: "Second Show", venue: "Test Theatre", status: "running", audience: "family", vibes: [], blurb: "", runtime: "2h", dates: "", bookingUntil: "", _keys: [key("Second Show")] });
      const { default: handler } = await import("./api/pages.js");
      const ask = async () => { const o = {}; const res = { setHeader(k, v) { o[k] = v; }, status() { return res; }, send(b) { o.sp = b.includes("seatplan.com%2Flondon%2Fsecond-show-tickets"); } };
        await handler({ query: { type: "show", city: "london", slug: "second-show" } }, res); return { sp: o.sp, cache: o["Cache-Control"] }; };
      down = true; const half = await ask();
      down = false; clock += 180e3; const whole = await ask();
      console.log(JSON.stringify({ half, whole }));`);
    expect(r.half.sp).toBe(false);
    expect(r.half.cache).toContain("s-maxage=1800");
    expect(r.whole.sp).toBe(true);
    expect(r.whole.cache).toContain("s-maxage=21600");
  });

  // 30 Dec 2026: the list was in each server's memory only, so every merge emptied it. `fresh` loads the
  // code anew, as a new deployment does; the made-up database stays.
  test("a whole list is shared through the database, so a new deployment doesn't read SeatPlan again", () => {
    const r = inSite(`${SETUP}
      const kept = new Map(), store = { async get(k) { return kept.get(k) || null; }, async put(k, value) { kept.set(k, { value: JSON.parse(JSON.stringify(value)), at: Date.now() }); } };
      let n = 0; const fresh = () => import("./lib/seatplan.js?deploy=" + ++n);
      const names = async m => ({ n: (await m.loadSeatPlanShows("london", { store })).map(s => s.name), ready: m.seatPlanListReady("london"), reads });
      const out = {};
      down = true; await names(await fresh()); out.halfKept = kept.size;   // a half list is not passed on
      down = false; reads = 0; out.first = await names(await fresh());
      clock += 5 * 3600e3; out.deployed = await names(await fresh());      // no new reads
      down = true; clock += 2 * 3600e3; out.old = await names(await fresh()); // old, and a page fails: nothing is lost
      clock += 4 * 86400e3; out.tooOld = await names(await fresh());       // more than three days: not used
      down = false; reads = 0; const bad = { async get() { return null; }, async put() {} };
      out.noDatabase = (await (await fresh()).loadSeatPlanShows("london", { store: bad })).length;
      console.log(JSON.stringify(out));`);
    expect(r).toEqual({
      halfKept: 0,
      first: { n: ["first-show", "second-show"], ready: true, reads: 2 },
      deployed: { n: ["first-show", "second-show"], ready: true, reads: 2 },
      old: { n: ["first-show", "second-show"], ready: false, reads: 4 },
      tooOld: { n: ["first-show"], ready: false, reads: 6 },
      noDatabase: 2,
    });
  });

  test("dates with tickets are shared too, but an old answer never says sold out", () => {
    const r = inSite(`
      const kept = new Map(), store = { async get(k) { return kept.get(k) || null; }, async put(k, value) { kept.set(k, { value: JSON.parse(JSON.stringify(value)), at: now }); } };
      let n = 0, reads = 0, status = 200, now = Date.parse("2026-12-30T08:00:00Z");
      const fetchImpl = async () => { reads++; return { status, text: async () => '<a href="/london/x-tickets/tickets/2-jan-2027/7-30pm/">x</a>' }; };
      const ask = async () => { const m = await import("./lib/seatplan-availability.js?deploy=" + ++n); const a = await m.seatPlanAvailability("https://seatplan.com/london/x-tickets/", { fetchImpl, now, store }); return { ok: a.ok, listed: a.listed, reads }; };
      const out = {};
      status = 403; out.refused = await ask(); out.refusedKept = kept.size;
      status = 200; out.first = await ask();
      status = 403; now += 2 * 3600e3; out.deployed = await ask();
      now += 2 * 3600e3; out.old = await ask();
      console.log(JSON.stringify(out));`);
    expect(r).toEqual({
      refused: { ok: false, listed: [], reads: 1 }, refusedKept: 0,
      first: { ok: true, listed: ["2027-01-02"], reads: 2 },
      deployed: { ok: true, listed: ["2027-01-02"], reads: 2 },
      old: { ok: false, listed: [], reads: 3 },
    });
  });
});
