// The week's timetable (1 Jan 2027): /london/this-week/ and /new-york/this-week/, its ticket window, the
// one-day view, and the picture of the week. Yuval asked for a page to book from, straight from the
// weekly picture. The first tests use the site's code with a made-up schedule (shows taken from the guide
// when the test runs); the last ones open the real pages.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL, IMPACT, apiGet, reachSeller } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1e8 }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

// A = sold by London Theatre Direct and SeatPlan, B = by neither (London Box Office only), P = a play.
const MADE_UP = `
  import { guide, kindOf, runtimeMinutes, sitemapXml, renderCity, renderWeekend } from "./lib/site-pages.js";
  import { weekModel, renderWeek, weekPicture, ticketmasterExtras } from "./lib/week-page.js";
  const now = new Date("2027-01-04T16:00:00Z"), live = guide("london").filter(g => !g.closed && g.parts !== 2 && g.status !== "upcoming" && (g.bookingUntil || "9999") > new Date().toISOString().slice(0, 10));
  const [A, C] = live.filter(g => kindOf(g) === "musical" && g.ltd && runtimeMinutes(g.runtime)), B = live.find(g => !g.ltd && g.id !== A.id), P = live.find(g => kindOf(g) === "play" && g.id !== B.id);
  const box = "https://www.londonboxoffice.co.uk/search/day/x-tickets/2027/01/05/1/19";
  const data = { start: "2027-01-04", end: "2027-01-10", refreshedAt: "2027-01-04T03:00:00Z", shows: [{ name: "Nobody's Show", venue: "Somewhere Hall", kind: "play" }], schedule: {
    "2027-01-04": [[A.title, "14:30"], [A.title, "19:30"]],
    "2027-01-05": [[A.title, "19:30"], [A.title, "19:30"], [B.title, "19:45", { url: box }], ["Nobody's Show", "20:00"]],
    "2027-01-09": [[A.title, "14:30"], [A.title, "19:30", { soldOut: true }], ...["17:00", "17:15", "17:30", "17:45"].map(t => [C.title, t]), [P.title, "15:00"]] } };
  const extras = [{ id: B.id, date: "2027-01-08", time: "19:45" }, { id: A.id, date: "2027-01-05", time: "19:45" }, { id: A.id, date: "2027-01-20", time: "19:30" }];
  const spShows = [{ name: A.title, href: "https://seatplan.com/london/x-tickets/" }];
  const ids = { A: { id: A.id, title: A.title }, B: { id: B.id, title: B.title }, C: { id: C.id }, P: { id: P.id } };`;

test.describe("This week's timetable", () => {
  test("every performance of the week, once, and what only Ticketmaster has", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${MADE_UP}
      const m = weekModel("london", data, { now, extras });
      const lookup = async (c, g, o) => ({ ok: true, performances: g.id === B.id ? [{ date: "2027-01-08", time: "19:45", url: "https://www.ticketmaster.co.uk/x", status: "onsale" }, { date: "2027-01-09", time: "19:45", url: "https://www.ticketmaster.co.uk/y", status: "cancelled" }, { date: "2027-02-01", time: "19:45", url: "https://www.ticketmaster.co.uk/z", status: "onsale" }] : [] });
      console.log(JSON.stringify({ ids, dates: m.dates, days: Object.fromEntries(m.shows.map(s => [s.id, s.days])), kinds: [m.musicals.length, m.others.length],
        found: await ticketmasterExtras("london", ["2027-01-04", "2027-01-10"], { lookup }),
        refused: await ticketmasterExtras("london", ["2027-01-04", "2027-01-10"], { lookup: async () => ({ ok: false, reason: "rate-limited" }) }),
        slow: (await ticketmasterExtras("london", ["2027-01-04", "2027-01-10"], { budgetMs: 50, lookup: () => new Promise(() => {}) })).complete,
        later: weekModel("london", data, { now: new Date("2027-01-06T10:00:00Z") }).dates }));
      process.exit(0);`);
    const { A, B, C } = r.ids, times = (id, d) => (r.days[id][d] || []).map(p => p.time);
    expect(r.dates).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
    expect(times(A.id, "2027-01-04"), "the matinee that has started is left out").toEqual(["19:30"]);
    expect(times(A.id, "2027-01-05"), "a repeat, and Ticketmaster's 19:45 for the same evening, count once").toEqual(["19:30"]);
    expect(times(B.id, "2027-01-08"), "an evening only Ticketmaster has").toEqual(["19:45"]);
    expect(r.days[A.id]["2027-01-20"]).toBeUndefined();
    expect(r.days[A.id]["2027-01-09"].map(p => p.sold)).toEqual([false, true]);
    expect(r.days[C.id]["2027-01-09"], "timed entry is one cell").toEqual([expect.objectContaining({ time: "17:00", until: "17:45" })]);
    expect(r.found).toEqual({ performances: [{ id: B.id, date: "2027-01-08", time: "19:45" }], complete: true });
    expect(r.refused).toEqual({ performances: [], complete: false });
    expect(r.slow).toBe(false);
    expect(r.later[0], "days that are over are left out").toBe("2027-01-06");
  });

  test("the picture holds the same times and both addresses; nothing listed means no page for Google", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${MADE_UP}
      const { weekImage } = await import("./api/og.js");
      const pic = weekPicture("london", "musicals", data, { now, extras });
      const texts = []; (function walk(e) { if (Array.isArray(e)) e.forEach(walk); else if (e && e.props) walk(e.props.children); else if (e != null) texts.push(String(e)); })(weekImage(pic).element);
      const handler = (await import("./api/og.js")).default, asked = {};
      for (const q of [{ week: "london", kind: "musicals", start: "2020-01-06" }, { week: "constructor", start: "x" }]) await handler({ query: q }, { setHeader() {}, status(s) { asked[q.week] = s; return this; }, json() {}, send() {} });
      const ny = JSON.stringify(weekImage({ ...pic, blue: true }).element), ldn = JSON.stringify(weekImage(pic).element);
      console.log(JSON.stringify({ ids, pic, texts, asked, colours: [ldn.includes("#7a1326"), ldn.includes("#14226b"), ny.includes("#7a1326"), ny.includes("#14226b")], none: weekPicture("london", "musicals", { ...data, schedule: {} }, { now }),
        empty: renderWeek("london", null, { now }), unknown: renderWeek("paris", data, { now }), sitemap: sitemapXml("2027-01-04"), city: renderCity("new-york"), weekend: renderWeekend("london", data, { now }) }));
      process.exit(0);`);
    expect(r.texts).toContain("musicaltripplanner.com/london/this-week");
    expect(r.texts).toContain("musicaltripplanner.com");
    const a = r.pic.rows.find(x => x.title.replace(/\u00a0\*$/, "") === r.ids.A.title);
    expect(a.days.map(d => d.map(t => t.text)), "the sold-out evening is not in the picture").toEqual([["19:30"], ["19:30"], [], [], [], ["14:30"], []]);
    const cells = r.pic.rows.flatMap(x => x.days.flat()).length;
    expect(r.texts.filter(t => /^\d{1,2}:\d\d\+?$/.test(t)).length, "every time is drawn, plus the two in the key").toBe(cells + 2);
    expect(r.texts.join(" ")).not.toMatch(/commission|affiliate/i);
    expect(r.asked).toEqual({ london: 404, constructor: 404 });
    expect(r.colours, "London's picture is wine, New York's is blue").toEqual([true, false, false, true]);
    expect(r.none).toBeNull();
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    expect(r.unknown).toBeNull();
    for (const c of ["london", "new-york"]) expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/this-week/</loc>`);
    expect(r.city).toContain('href="/new-york/this-week/"');
    expect(r.weekend).toContain('href="/london/this-week/"');
  });

  test("a tap on a time opens that performance's tickets; the one-day view", async ({ page }) => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`${MADE_UP} console.log(JSON.stringify({ ids, html: renderWeek("london", data, { now, extras, spShows, weeks: [] }) }));`);
    const { A, B } = r.ids, asked = [];
    await page.route("**/london/this-week/", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: r.html }));
    await page.route(u => u.pathname === "/api/tm-link", route => {
      const q = new URL(route.request().url()).searchParams;
      asked.push(`${q.get("src")} ${q.get("name")} ${q.get("date")} ${q.get("time")}`);
      return route.fulfill({ json: { url: q.get("name") === A.title ? `/go?u=${encodeURIComponent("https://www.ticketmaster.co.uk/event/1")}&subId1=week-${A.id}` : "" } });
    });
    await page.goto("/london/this-week/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out sideways").toBe(true);
    expect(asked, "Ticketmaster is asked only when a time is opened").toEqual([]);
    const rowOf = id => page.locator(`.wrow[data-page="/london/${id}/"]`), box = page.locator("#wkBuy");

    await rowOf(A.id).locator('.wt[data-d="2027-01-05"]').click();
    await expect(box.getByRole("heading")).toHaveText(A.title);
    await expect(box.locator(".when")).toContainText("Tuesday 5 January, 7:30 pm");
    await expect(box.getByRole("link", { name: "London Theatre Direct" })).toHaveAttribute("href", new RegExp(`^/go\\?u=https%3A%2F%2Fwww\\.londontheatredirect\\.com.*subId1=week-${A.id}$`));
    await expect(box.getByRole("link", { name: "Ticketmaster" })).toBeVisible();
    await expect(box.getByRole("link", { name: "London Box Office" })).toBeHidden();
    expect(asked).toEqual([`week ${A.title} 2027-01-05 19:30`]);
    const sp = box.getByRole("link", { name: "SeatPlan" });
    expect(decodeURIComponent(await sp.getAttribute("href"))).toContain("/x-tickets/tickets/5-jan-2027/7-30pm/");
    const [shop] = await Promise.all([page.context().waitForEvent("page"), sp.click()]);
    expect((await reachSeller(shop)).url).toMatch(IMPACT.seatplan);
    await shop.close();
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();

    // Nobody but London Box Office has this one: its link is offered, and nothing is left over from before.
    await rowOf(B.id).locator('.wt[data-d="2027-01-05"]').click();
    await expect(box.getByRole("link", { name: "London Box Office" })).toBeVisible();
    for (const name of ["SeatPlan", "Ticketmaster", "London Theatre Direct"]) await expect(box.getByRole("link", { name })).toBeHidden();
    await box.getByRole("button", { name: "Close" }).click();

    // One day: only that day's shows, and the address keeps the day.
    await page.getByRole("button", { name: "Sat 9" }).click();
    await expect(rowOf(B.id)).toBeHidden();
    await expect(rowOf(A.id).locator(".wt:visible")).toHaveCount(2);
    await expect(page.locator("#musicals")).toContainText("on Saturday 9: ");
    expect(page.url()).toMatch(/#sat-9$/);
    await page.reload();
    await expect(page.getByRole("button", { name: "Sat 9" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Whole week" }).click();
    await expect(rowOf(B.id)).toBeVisible();
    await expect(rowOf(A.id).locator(".wt:visible")).toHaveCount(4);
  });

  test("an old week's link goes to the next seven days and keeps its tracking name", async ({ request }) => {
    const res = await apiGet(request, "/london/this-week/?week=2020-01-06&utm_source=reddit-test", { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(res.headers().location).toBe("/london/this-week/?utm_source=reddit-test");
  });

  for (const [city, h1] of [["london", "West End shows this week"], ["new-york", "Broadway shows this week"]]) {
    test(`the ${city} page opens`, async ({ page }) => {
      const res = await page.goto(`/${city}/this-week/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      await expect(page.getByRole("link", { name: "Plan my own dates" })).toBeVisible();
      if (LOCAL) return; // the live schedule can't be read there
      const times = page.locator(".wrow .wt");
      expect(await times.count()).toBeGreaterThan(40);
      await times.nth(5).click();
      await expect(page.locator("#wkBuy .buy a:visible, #wkBuy .none:visible").first()).toBeVisible();
      for (const href of await page.locator("#wkBuy .buy a:visible").evaluateAll(l => l.map(a => a.getAttribute("href")))) expect(href).toMatch(/^\/go\?u=/);
      const src = await page.locator('main a[href^="/api/og?week="]').first().getAttribute("href");
      const png = await apiGet(page.request, src);
      expect(png.status()).toBe(200);
      expect(png.headers()["content-type"]).toBe("image/png");
    });
  }
});
