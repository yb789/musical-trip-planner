// Show pages of shows Ticketmaster doesn't list (29 Dec 2026). 14 pages told visitors "No performances
// of <show> are listed" although the planner had their times. Two causes:
//  - Ticketmaster did list two of them, under names we didn't recognise ("Disney's THE LION KING",
//    "Shakespeare's Globe - Pinocchio");
//  - it doesn't list the other twelve (Paddington, ABBA Voyage, Masquerade...), and the page asked
//    nobody else. Such a page now takes its times from the planner's stored schedule.
//
// The tests render pages from the site's code with made-up shows, a made-up Ticketmaster and a made-up
// stored schedule (local copy only), so a real show closing never breaks them.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

const SETUP = `
  import { renderShow, guide, key, tmEventIsShow, findShow } from "./lib/site-pages.js";
  process.env.TICKETMASTER_API_KEY = "test";
  const add = (city, s) => guide(city).push({ status: "running", audience: "family", vibes: [], blurb: "A test show.", runtime: "2h 30m, 1 interval", dates: "", bookingUntil: "", ...s, _keys: [key(s.title)] });
  add("london", { id: "test-show", title: "Test Showtune", venue: "Savoy Theatre", ltd: "https://www.londontheatredirect.com/musical/test-showtune-tickets" });
  add("london", { id: "test-small", title: "Test Smallshow", venue: "Savoy Theatre" });
  add("london", { id: "test-globe", title: "Test Globeshow", venue: "Shakespeare\\u2019s Globe" });
  add("new-york", { id: "test-entry", title: "Test Entryshow", venue: "218 West 57th Street", runtime: "", tickets: "https://www.broadway.com/shows/test-entryshow/" });
  const now = Date.parse("2026-12-29T15:00:00Z");
  const events = list => async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events: list } }) });
  const nothing = events([]);
  const week = { shows: [{ name: "Test Showtune", venue: "The Savoy" }, { name: "Test Smallshow", venue: "London" }], schedule: {
    "2026-12-29": [["Test Showtune", "14:30", { from: "£20" }], ["Test Showtune", "19:30", { from: "£35" }]],
    "2026-12-30": [["Test Showtune", "14:30", { from: "£25" }], ["Test Showtune Tribute Night", "20:00"], ["Test Smallshow", "19:00", { from: "£18", url: "https://www.londonboxoffice.co.uk/search/day/test-smallshow-tickets/2026/12/30/1/19" }]] } };
  const later = { shows: [], schedule: { "2026-12-30": [["Test Showtune", "11:00"]], "2027-01-06": [["Test Showtune", "14:30"], ["Test Showtune", "19:30"]] } };
  const SP = "https://seatplan.com/london/test-showtune-tickets/";
`;
const text = h => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const box = h => (h.match(/<section class="card nexttix"[\s\S]*?<\/section>/) || [""])[0];
const dates = h => (h.match(/<div class="card" id="dates">[\s\S]*?<\/table>/) || [""])[0];
const links = h => [...h.matchAll(/<a class="(?:chip|btn tix) \w+" href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, "&"), "https://musicaltripplanner.com"));

test.describe("show pages when Ticketmaster lists nothing", () => {
  test.beforeEach(() => { test.skip(!LOCAL, CODE_ONLY); });

  test("the page shows the planner's times with the sellers that have the show", () => {
    const r = inSite(`${SETUP}
      const meta = {};
      const html = await renderShow("london", "test-show", { fetchImpl: nothing, now, seatPlanPage: SP, schedule: week, laterWeeks: async () => [null, later], meta });
      console.log(JSON.stringify({ html, meta }));`);
    const page = text(r.html);
    expect(page).not.toContain("No performances of");
    expect(r.meta).toMatchObject({ tmOk: true, hasTimes: true });
    // The next ones: today's 2:30 pm has started (it is 3 pm in London), so tomorrow's matinee and tonight.
    expect(text(box(r.html))).toContain("Next matinee Wed 30 Dec · 2:30 pm ends about 5:00 pm London Theatre Direct ↗ SeatPlan ↗");
    // No price: £25 is London Box Office's, and its button isn't here (1 Jan 2027).
    expect(box(r.html) + dates(r.html)).not.toMatch(/[£$]\d/);
    expect(text(box(r.html))).toContain("compare before you pay");
    expect(text(box(r.html))).toContain("Next evening Tue 29 Dec · 7:30 pm");
    // The later weeks are in the table too; a date the first copy covers is not taken from an older one.
    expect(text(dates(r.html))).toContain("Wed 6 Jan");
    expect(text(dates(r.html))).not.toContain("11:00 am");
    // Every button goes through /go to a seller that has the show; there is no dead Ticketmaster one.
    const all = links(box(r.html) + dates(r.html));
    expect(all.length).toBe(4 + 8);
    for (const u of all) {
      expect(u.pathname).toBe("/go");
      expect(u.searchParams.get("u")).toMatch(/^https:\/\/(www\.londontheatredirect\.com|seatplan\.com)\//);
    }
    expect(all[1].searchParams.get("u")).toBe("https://seatplan.com/london/test-showtune-tickets/tickets/30-dec-2026/2-30pm/");
    expect(box(r.html) + dates(r.html)).not.toContain("Ticketmaster");
    // It says where the times come from, and never claims that a missing time means no performance.
    expect(page).toContain("A performance that is sold out can be missing");
    expect(page).not.toContain("no performance listed");
    // Google gets the exact moments (London is on UTC in winter).
    expect(r.html).toContain('"startDate":"2026-12-29T19:30:00.000Z"');
  });

  test("a show no partner sells links to the seller that listed it", () => {
    const r = inSite(`${SETUP}
      console.log(JSON.stringify({ html: await renderShow("london", "test-small", { fetchImpl: nothing, now, seatPlanPage: null, schedule: week }) }));`);
    const all = links(box(r.html));
    expect(all.map(u => u.searchParams.get("u"))).toEqual(["https://www.londonboxoffice.co.uk/search/day/test-smallshow-tickets/2026/12/30/1/19"]);
    // The price is London Box Office's own, so it stays, with its name.
    expect(text(box(r.html))).toContain("Tickets from £18 lowest price seen on London Box Office London Box Office ↗");
  });

  test("timed entry is one line per session, and a sold-out session has no button", () => {
    const r = inSite(`${SETUP}
      const t = ["19:00", "19:15", "19:30", "19:45", "20:00"];
      const ny = { shows: [{ name: "Test Entryshow", venue: "Broadway, New York" }], schedule: {
        "2026-12-30": t.map(x => ["Test Entryshow", x, { soldOut: true }]),
        "2026-12-31": t.map((x, i) => ["Test Entryshow", x, i ? { from: "$" + (90 + i) } : { soldOut: true }]) } };
      console.log(JSON.stringify({ html: await renderShow("new-york", "test-entry", { fetchImpl: nothing, now, seatPlanPage: null, schedule: ny }) }));`);
    expect(text(dates(r.html))).toContain("Wed 30 Dec – 7:00 pm to 8:00 pm sold out Thu 31 Dec – 7:00 pm to 8:00 pm from $91 on Broadway.com Broadway.com");
    expect(links(dates(r.html))).toHaveLength(1);
    expect(text(box(r.html))).toContain("Next evening Thu 31 Dec · 7:00 pm to 8:00 pm");
    // 7 pm in New York is midnight in London.
    expect(r.html).toContain('"startDate":"2026-12-31T00:00:00.000Z"');
  });

  test("another theatre's show with the same name is not used, and no times anywhere keeps the honest message", () => {
    const r = inSite(`${SETUP}
      const fringe = { shows: [{ name: "Test Showtune", venue: "Hackney Empire" }], schedule: week.schedule };
      const o = { fetchImpl: nothing, now, seatPlanPage: SP };
      console.log(JSON.stringify({ fringe: await renderShow("london", "test-show", { ...o, schedule: fringe }),
        empty: await renderShow("london", "test-show", { ...o, schedule: null, laterWeeks: async () => { throw new Error("database down"); } }) }));`);
    for (const h of [r.fringe, r.empty]) {
      expect(text(h)).toContain("No performances of Test Showtune are listed");
      expect(box(h)).toBe("");
    }
  });

  test("when Ticketmaster has the show, its times are used and the later weeks are not read", () => {
    const r = inSite(`${SETUP}
      let asked = 0;
      const ev = { name: "Test Showtune", url: "https://www.ticketmaster.co.uk/x/event/1", dates: { start: { localDate: "2027-01-02", localTime: "19:00:00", dateTime: "2027-01-02T19:00:00Z" }, status: { code: "onsale" } } };
      const html = await renderShow("london", "test-show", { fetchImpl: events([ev]), now, seatPlanPage: SP, schedule: week, laterWeeks: async () => { asked++; return [later]; } });
      console.log(JSON.stringify({ html, asked }));`);
    expect(r.asked).toBe(0);
    expect(text(dates(r.html))).toContain("Sat 2 Jan – 7:00 pm");
    expect(text(dates(r.html))).not.toContain("30 Dec");
  });

  test("when Ticketmaster can't be read, the planner's times stand in", () => {
    const r = inSite(`${SETUP}
      const meta = {};
      const html = await renderShow("london", "test-show", { fetchImpl: async () => ({ ok: false, status: 500 }), now, seatPlanPage: SP, schedule: week, meta });
      console.log(JSON.stringify({ html, meta }));`);
    expect(text(r.html)).not.toContain("temporarily unavailable");
    expect(text(box(r.html))).toContain("Tue 29 Dec · 7:30 pm");
    expect(r.meta.tmOk).toBe(false); // so the page is kept for minutes, not hours
  });

  test("Ticketmaster's decorated names are recognised, other shows' are not", () => {
    const r = inSite(`${SETUP}
      const lion = guide("london").find(g => g._keys.includes("lionking")), globe = findShow("london", "test-globe"), t = findShow("london", "test-show");
      console.log(JSON.stringify([
        tmEventIsShow("london", lion, "Disney's THE LION KING"), tmEventIsShow("london", globe, "Shakespeare's Globe - Test Globeshow"),
        tmEventIsShow("london", t, "Hackney Empire - Test Showtune"), tmEventIsShow("london", globe, "Shakespeare's Globe - Test Showtune"),
        tmEventIsShow("london", t, "Test Showtune Tribute Night") ]));`);
    expect(r).toEqual([true, true, false, false, false]);
  });

  test("the later weeks come from stored copies only, up to a week old, and a slow database doesn't hold the page", () => {
    const r = inSite(`import { storedLaterWeeks } from "./lib/schedule-cache.js";
      const now = new Date("2026-12-29T15:00:00Z"), DAY = 86400000, keys = [];
      const ages = { "london|2027-01-04": 3, "london|2027-01-11": 8 };
      const store = { get: async k => { keys.push(k); return k in ages ? { data: { k }, at: new Date(now.getTime() - ages[k] * DAY) } : null; } };
      const got = await storedLaterWeeks("london", now, { store });
      const slow = await storedLaterWeeks("london", now, { store: { get: () => new Promise(() => {}) }, timeoutMs: 50 });
      console.log(JSON.stringify({ keys, got, slow }));`);
    expect(r.keys).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"].map(d => `london|${d}`));
    expect(r.got).toEqual([{ k: "london|2027-01-04" }, null, null, null, null]);
    expect(r.slow).toEqual([]);
  });

  test("on a phone nothing sticks out: seller names fit their buttons and the table fits the screen", async ({ page }) => {
    const r = inSite(`${SETUP}
      const t = ["19:00", "19:15", "19:30", "19:45"], m = ["13:00", "13:15", "13:30", "13:45"];
      const ny = { shows: [], schedule: { "2026-12-31": [...m, ...t].map(x => ["Test Entryshow", x, { from: "$90" }]) } };
      const o = { fetchImpl: nothing, now };
      console.log(JSON.stringify([await renderShow("london", "test-show", { ...o, seatPlanPage: SP, schedule: week }), await renderShow("new-york", "test-entry", { ...o, seatPlanPage: null, schedule: ny })]));`);
    await page.setViewportSize({ width: 375, height: 800 });
    for (const html of r) {
      await page.setContent(html.replace(/<script[\s\S]*?<\/script>/g, ""));
      const wide = await page.evaluate(() => [...document.querySelectorAll("#nextTickets a.btn, #dates, #dates table")]
        .filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).map(e => e.id || e.textContent || e.tagName));
      expect(wide).toEqual([]);
    }
  });
});
