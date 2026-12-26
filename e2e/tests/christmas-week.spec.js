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
        city: renderCity("london", { now })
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
    // SeatPlan before Ticketmaster in every seller pair (Yuval, 5 Dec 2026; PR #135).
    // In London, London Theatre Direct comes first (Yuval, 9 Dec 2026), to the show's page there, through /go.
    expect(r.page).toMatch(/<span class="sellers"><a class="chip ltd" href="\/go\?u=https%3A%2F%2Fwww\.londontheatredirect\.com%2Fmusical%2Fwicked-tickets&amp;subId1=holiday-wicked"[^>]*>London Theatre Direct<\/a><a class="chip sp"[^>]*>SeatPlan<\/a><a class="chip tm"/);
    expect(r.page).not.toMatch(/<a class="chip (sp|tm)"[^>]*>[^<]+<\/a><a class="chip ltd"/);
    expect(r.page).not.toMatch(/<a class="chip tm"[^>]*>Ticketmaster<\/a><a class="chip sp"/);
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

  test("after Christmas the pages say New Year, and leave out the days that have passed", () => {
    // 26 Dec 2026: /new-york/christmas-week/ said "No shows are listed on Monday 21 December ... and
    // Thursday 24 December" (the listings drop a day once it has passed), and the Christmas Eve links
    // led to an empty page about 2027.
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderChristmasWeek, renderCity, renderHolidayDay, christmasOver } from "./lib/site-pages.js";
      const at = d => new Date(d + "T10:00:00Z");
      const w1 = { start: "2026-12-21", end: "2026-12-27", shows: [], schedule: { "2026-12-26": [["Wicked", "19:30"]], "2026-12-27": [["Hamilton", "14:00"]] } };
      const w2 = { start: "2026-12-28", end: "2027-01-03", shows: [], schedule: { "2026-12-28": [["Wicked", "19:30"]], "2026-12-29": [["Wicked", "19:30"], ["Hamilton", "19:30"]],
        "2026-12-30": [["Wicked", "19:30"]], "2026-12-31": [["Wicked", "14:30"]], "2027-01-01": [], "2027-01-02": [["Wicked", "19:30"]], "2027-01-03": [["Hamilton", "14:00"]] } };
      const page = (city, d) => renderChristmasWeek(city, [w1, w2], { now: at(d) });
      const over = city => ["2026-06-01", "2026-12-25", "2026-12-26", "2026-12-27", "2027-01-03", "2027-01-04", "2027-12-10", "2027-12-27"].map(d => christmasOver(city, at(d)));
      console.log(JSON.stringify({ over: [over("london"), over("new-york")],
        boxing: page("london", "2026-12-26"), after: page("london", "2026-12-27"), ny: page("new-york", "2026-12-26"), last: page("london", "2027-01-03"),
        city: renderCity("london", { now: at("2026-12-27") }), cityBefore: renderCity("london", { now: at("2026-12-26") }),
        nye: renderHolidayDay("london", "new-years-eve", w2, { now: at("2026-12-27") }), gone: renderHolidayDay("london", "christmas-eve", null, { now: at("2026-12-27") }) }));`);
    // London changes the day after Boxing Day, New York the day after Christmas Day; both change back when the fortnight ends.
    expect(r.over).toEqual([[false, false, false, true, true, false, false, true], [false, false, true, true, true, false, false, true]]);
    const h1 = h => h.match(/<h1[^>]*>([^<]*)/)[1];
    expect(h1(r.boxing)).toBe("West End shows over Christmas &amp; New Year 2026–27");
    expect(h1(r.after)).toBe("West End shows over New Year 2026–27");
    expect(h1(r.ny)).toBe("Broadway shows over New Year 2026–27");
    // The address and the title Google knows stay.
    expect(r.after).toContain("<title>West End Shows Christmas Week 2026–27: Day-by-Day Schedule to New Year</title>");
    expect(r.after).toContain('<link rel="canonical" href="https://musicaltripplanner.com/london/christmas-week/"');
    // Only today and later: no "No shows" for a day that has passed; a real empty day still says so.
    expect(r.after).toContain("Sunday 27 December 2026 to Sunday 3 January 2027");
    expect(r.after).not.toMatch(/2[1-6] Dec/);
    expect(r.after).toContain("No shows are listed on Friday 1 January.");
    expect(r.after).toContain("What is the best day for West End shows over New Year 2026–27?");
    expect(r.after).toContain("at least one performance from 27 December to 3 January.");
    expect(r.boxing).toMatch(/Sat 26 Dec<br><a href="\/london\/boxing-day\/">/);
    expect(r.last).toContain("1 West End show plays on 3 January.");
    // Links: no day page that has already moved on to next year.
    const nav = h => [...(h.match(/<nav class="hdnav"[\s\S]*?<\/nav>/) || [""])[0].matchAll(/href="\/(?:london|new-york)\/([a-z-]+)\/"/g)].map(m => m[1]);
    expect(nav(r.boxing)).toEqual(["christmas-week", "boxing-day", "new-years-eve", "new-years-day"]);
    expect(nav(r.after)).toEqual(["christmas-week", "new-years-eve", "new-years-day"]);
    expect(nav(r.nye)).toEqual(["christmas-week", "new-years-eve", "new-years-day"]);
    expect(nav(r.gone)).toEqual(["christmas-week", "christmas-eve", "new-years-eve", "new-years-day"]);
    // The city page's two buttons.
    expect(r.cityBefore).toContain('href="/london/boxing-day/">Shows over Christmas &amp; New Year</a>');
    expect(r.city).toContain('href="/london/new-years-eve/">Shows over New Year</a>');
    expect(r.city).toContain('href="/london/christmas-week/">New Year week, day by day</a>');
  });

  test("Ticketmaster links are asked for only for the day a visitor opens", async ({ page }) => {
    // Live site, 5 Dec 2026 (right after PR #137): the page asked /api/tm-link for every one of its
    // ~540 performances as soon as it opened: slow, and a server call each (Vercel CPU paused the
    // site on 4 Dec). Now only the performances of a day the visitor opens are looked up, once.
    test.skip(!LOCAL, CODE_ONLY);
    const html = inSite(`import { renderChristmasWeek } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const w1 = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-12-05T03:00:00Z", shows: [],
        schedule: { "2026-12-21": [["Wicked", "19:30"], ["Hamilton", "19:30"]], "2026-12-22": [["Wicked", "14:30"], ["Wicked", "19:30"]] } };
      console.log(JSON.stringify(renderChristmasWeek("london", [w1, null], { now })));`);
    const asked = [];
    await page.route("**/api/tm-link**", r => { asked.push(new URL(r.request().url()).searchParams.get("date")); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "/go?u=https%3A%2F%2Fwww.ticketmaster.co.uk%2Fx&subId1=holiday-wicked" }) }); });
    await page.route("https://musicaltripplanner.test/**", r => {
      const u = new URL(r.request().url());
      if (u.pathname.startsWith("/api/tm-link")) return r.fallback();
      if (u.pathname === "/london/christmas-week/") return r.fulfill({ status: 200, contentType: "text/html", body: html });
      return r.fulfill({ status: 204, body: "" });
    });
    await page.goto("https://musicaltripplanner.test/london/christmas-week/");
    await page.waitForLoadState("networkidle");
    expect(asked).toEqual([]);
    // Open Tuesday 22 December: its two performances are looked up, and their buttons appear.
    await page.locator("#d-2026-12-22 > summary").click();
    await expect(page.locator("#d-2026-12-22 a.chip.tm:not([hidden])")).toHaveCount(2);
    expect(asked).toEqual(["2026-12-22", "2026-12-22"]);
    await expect(page.locator("#d-2026-12-21 a.chip.tm[hidden]")).toHaveCount(2);
    // Tapping a day's count in the "Day by day" table opens that day (and looks up its links).
    await page.locator('a[href="#d-2026-12-21"]').click();
    await expect(page.locator("#d-2026-12-21")).toHaveAttribute("open", "");
    await expect(page.locator("#d-2026-12-21 a.chip.tm:not([hidden])")).toHaveCount(2);
    expect(asked).toHaveLength(4);
    // Closing and opening a day again doesn't ask again.
    await page.locator("#d-2026-12-22 > summary").click();
    await page.locator("#d-2026-12-22 > summary").click();
    await page.waitForLoadState("networkidle");
    expect(asked).toHaveLength(4);
  });

  test("the live pages load and their ticket buttons go through /go", async ({ page }) => {
    test.skip(LOCAL, "the Christmas week pages read the live schedule");
    for (const city of ["london", "new-york"]) {
      const res = await page.goto(`/${city}/christmas-week/`);
      expect(res.status(), `/${city}/christmas-week/`).toBe(200);
      await expect(page.locator("h1")).toContainText(city === "london" ? /West End shows over (Christmas|New Year)/ : /Broadway shows over (Christmas|New Year)/);
      await expect(page.locator(`.hdnav a[aria-current="page"][href="/${city}/christmas-week/"]`)).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `/${city}/christmas-week/ is wider than the screen`).toBe(true);
      // The page has hundreds of performances: read all SeatPlan links in one go.
      const sp = await page.locator("a.chip.sp").evaluateAll(l => l.map(a => a.getAttribute("href")));
      for (const h of sp) {
        const u = new URL(h, page.url());
        expect(u.pathname).toBe("/go");
        expect(u.searchParams.get("subId1")).toMatch(/^holiday-[a-z0-9-]+$/);
      }
      // Open the first day: its Ticketmaster buttons get links (through /go) or stay hidden; none is visible without a link.
      const first = page.locator("details[id^='d-'] > summary").first();
      if (await first.count()) {
        await first.click();
        await page.waitForLoadState("networkidle").catch(() => {});
        const bad = await page.locator("details[open] a.chip.tm").evaluateAll(l => l.filter(a => a.offsetParent !== null && !a.getAttribute("href")).length);
        expect(bad, `/${city}/christmas-week/: a Ticketmaster button with no link is visible`).toBe(0);
        const tm = await page.locator("details[open] a.chip.tm:not([hidden])").evaluateAll(l => l.map(a => a.getAttribute("href")));
        for (const h of tm) expect(h).toMatch(/^\/go\?u=https%3A%2F%2F[^&]+&subId1=holiday-[a-z0-9-]+$/);
      }
    }
  });
});
