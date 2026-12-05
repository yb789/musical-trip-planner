// The whole Christmas-to-New-Year fortnight (5 Dec 2026, Phrase Scout's report: people search for
// "Broadway shows Christmas week", "week after Christmas", "West End shows this Christmas"):
// /london/christmas-week/ and /new-york/christmas-week/. Two weeks from the Monday before Christmas,
// day by day: how many shows play, which days each show is off, and every performance with ticket
// buttons that go through /go (tagged holiday-<show>).
//
// The first test renders the page from the site's code with a made-up schedule (local copy only:
// the page reads the live schedule). The second opens the real pages on a deployed site.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("Christmas week pages", () => {
  test("show the fortnight day by day, each show's days off and every performance with both sellers", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderChristmasWeek, christmasWeekRange, christmasWeekUrls, sitemapXml, renderHolidayDay, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const w1 = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-12-05T03:00:00Z",
        shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }],
        schedule: { "2026-12-21": [["Wicked", "19:30"], ["Hamilton", "19:30"]], "2026-12-22": [["Wicked", "14:30"], ["Wicked", "19:30"], ["Wicked", "19:30"]],
          "2026-12-23": [["Hamilton", "19:30"]], "2026-12-24": [["Wicked", "14:30"]], "2026-12-25": [],
          "2026-12-26": [["Wicked", "14:30"], ["Hamilton", "19:30"]], "2026-12-27": [["Hamilton", "14:00"]] } };
      const spShows = [{ name: "Wicked", href: "https://seatplan.com/london/wicked-tickets/" }];
      console.log(JSON.stringify({
        page: renderChristmasWeek("london", [w1, null], { now, spShows }),
        empty: renderChristmasWeek("new-york", [null, null], { now }),
        range: christmasWeekRange(now), after: christmasWeekRange(new Date("2027-01-04T10:00:00Z")).start,
        lastDay: christmasWeekRange(new Date("2027-01-03T10:00:00Z")).start,
        near: christmasWeekUrls(now).map(x => x.url), far: christmasWeekUrls(new Date("2026-06-01T10:00:00Z")).length,
        sitemap: sitemapXml("2026-12-05"), day: renderHolidayDay("london", "boxing-day", w1, { now, spShows }),
        city: renderCity("london")
      }));`);
    // The fortnight: Monday 21 Dec 2026 to Sunday 3 Jan 2027; after it ends, next year's.
    expect(r.range).toEqual({ year: 2026, start: "2026-12-21", end: "2027-01-03", mondays: ["2026-12-21", "2026-12-28"] });
    expect(r.lastDay).toBe("2026-12-21");
    expect(r.after).toBe("2027-12-20");
    expect(r.page).toContain("<title>West End Shows Christmas Week 2026–27: Day-by-Day Schedule to New Year</title>");
    expect(r.page).not.toMatch(/<meta name="robots" content="noindex/);
    // At a glance: a row per day; a day with no shows says so; the second week isn't listed yet.
    const glance = (r.page.split('id="glance"')[1] || "").split("</table>")[0];
    expect((glance.match(/<tr>/g) || []).length).toBe(15);
    expect(glance).toMatch(/Fri 25 Dec<br><a href="\/london\/christmas-day\/">Christmas Day<\/a><\/td><td colspan="3"><b>No shows<\/b>/);
    expect(glance).toMatch(/Tue 22 Dec<\/td><td><a href="#d-2026-12-22">1<\/a><\/td><td>1<\/td><td>1<\/td>/);
    expect((glance.match(/not listed yet/g) || []).length).toBe(7);
    // Days off per show (Christmas Day, with nothing on, isn't counted as a day off).
    const off = (r.page.split('id="shows"')[1] || "").split("</table>")[0];
    expect(off).toMatch(/Hamilton<\/a><\/td><td>4<\/td><td>off Tue 22 Dec, Thu 24 Dec<\/td>/);
    expect(off).toMatch(/Wicked<\/a><\/td><td>5<\/td><td>off Wed 23 Dec, Sun 27 Dec<\/td>/);
    // Every performance, with finish times, and SeatPlan for that performance through /go.
    expect(r.page).toMatch(/<details id="d-2026-12-26"><summary><b>Saturday 26 December<\/b> · Boxing Day: 2 shows<\/summary>/);
    expect(r.page).toMatch(/id="d-2026-12-27"[\s\S]*?Hamilton[\s\S]*?2:00 pm[\s\S]*?4:45 pm/);
    const sp = [...r.page.matchAll(/<a class="chip sp" href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, "&"), "https://musicaltripplanner.com"));
    expect(sp).toHaveLength(5);
    expect(new Set(sp.map(u => u.pathname))).toEqual(new Set(["/go"]));
    expect(new Set(sp.map(u => u.searchParams.get("subId1")))).toEqual(new Set(["holiday-wicked"]));
    expect(sp[0].searchParams.get("u")).toBe("https://seatplan.com/london/wicked-tickets/tickets/21-dec-2026/7-30pm/");
    // Ticketmaster: filled in by the page from /api/tm-link (src=holiday), hidden until then; one per performance.
    expect((r.page.match(/<a class="chip tm" hidden data-tm="[^"]+" data-date="\d{4}-\d\d-\d\d" data-time="\d\d:\d\d"/g) || []).length).toBe(9);
    expect(r.page).toContain("/api/tm-link?city=london&src=holiday&date='+a.getAttribute('data-date')");
    // Quick answers.
    expect(r.page).toContain("Which West End shows are on between Christmas and New Year 2026–27?");
    expect(r.page).toContain("Which days have no West End shows over Christmas 2026?");
    // Nothing listed yet: says so and stays out of Google.
    expect(r.empty).toContain("aren't listed yet");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    // While the fortnight is within the listings' reach: in the sitemap, linked from the day pages and the city page.
    expect(r.near).toEqual(["/london/christmas-week/", "/new-york/christmas-week/"]);
    expect(r.far).toBe(0);
    for (const u of r.near) expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com${u}</loc>`);
    expect(r.day).toContain('<nav class="hdnav" aria-label="Christmas and New Year days"><a href="/london/christmas-week/">Whole fortnight</a>');
    expect(r.city).toContain('href="/london/christmas-week/">Christmas week, day by day</a>');
  });

  test("the live pages load and their ticket buttons go through /go", async ({ page }) => {
    test.skip(LOCAL, "the Christmas week pages read the live schedule");
    for (const city of ["london", "new-york"]) {
      const res = await page.goto(`/${city}/christmas-week/`);
      expect(res.status(), `/${city}/christmas-week/`).toBe(200);
      await expect(page.locator("h1")).toContainText(city === "london" ? "West End shows over Christmas" : "Broadway shows over Christmas");
      await expect(page.locator(`.hdnav a[aria-current="page"][href="/${city}/christmas-week/"]`)).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `/${city}/christmas-week/ is wider than the screen`).toBe(true);
      for (const a of await page.locator("a.chip.sp").all()) {
        const u = new URL(await a.getAttribute("href"), page.url());
        expect(u.pathname).toBe("/go");
        expect(u.searchParams.get("subId1")).toMatch(/^holiday-[a-z0-9-]+$/);
      }
      // A Ticketmaster button with no link must not be on screen.
      await page.waitForLoadState("networkidle").catch(() => {});
      for (const a of await page.locator("a.chip.tm").all()) {
        if (await a.isVisible()) expect(await a.getAttribute("href"), `/${city}/christmas-week/: a Ticketmaster button with no link is visible`).toBeTruthy();
      }
    }
  });
});
