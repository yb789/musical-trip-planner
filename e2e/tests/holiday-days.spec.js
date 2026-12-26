// Christmas & New Year day pages (27 Nov 2026): /london/christmas-eve/, /london/christmas-day/,
// /london/boxing-day/, /london/new-years-eve/, /london/new-years-day/ and the same for New York
// (no Boxing Day). Every show playing that day, matinee and evening, with finish times and
// Ticketmaster and SeatPlan buttons for that performance.
//
// The first test renders the pages from the site's code with a made-up schedule (local copy only:
// the pages read the live schedule). The second opens the real pages on a deployed site.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, reachSeller, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const LONDON = ["christmas-eve", "christmas-day", "boxing-day", "new-years-eve", "new-years-day"];
const NEW_YORK = ["christmas-eve", "christmas-day", "new-years-eve", "new-years-day"];
const MONTH_DAY = { "christmas-eve": "12-24", "christmas-day": "12-25", "boxing-day": "12-26", "new-years-eve": "12-31", "new-years-day": "01-01" };
// Whether that holiday of the running season (24 Dec to the Sunday after New Year's Day) is more than `days` days behind us.
function passedThisSeason(slug, days) {
  const now = new Date(), y = now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  const monday = new Date(`${y}-12-24T12:00:00Z`); monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const end = new Date(monday.getTime() + 13 * 86400000).toISOString().slice(0, 10), iso = t => new Date(t).toISOString().slice(0, 10);
  if (iso(now) > end) return false;
  return `${slug === "new-years-day" ? y + 1 : y}-${MONTH_DAY[slug]}` < iso(now.getTime() - days * 86400000);
}

test.describe("Christmas & New Year day pages", () => {
  test("list every show of the day with times, finish times and both sellers", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderHolidayDay, holidayDate, holidayDayUrls, sitemapXml, renderCity, renderMatinees } from "./lib/site-pages.js";
      const now = new Date("2026-11-27T10:00:00Z");
      const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-11-27T03:00:00Z",
        shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }],
        schedule: { "2026-12-24": [["Wicked", "14:30"], ["Wicked", "14:30"]], "2026-12-25": [],
          "2026-12-26": [["Wicked", "19:30"], ["Les Misérables", "14:30"], ["Wicked", "14:30"], ["Hamilton", "19:30"]] } };
      const spShows = [{ name: "Wicked", href: "https://seatplan.com/london/wicked-tickets/" }];
      const boxing = renderHolidayDay("london", "boxing-day", data, { now, spShows });
      console.log(JSON.stringify({
        boxing, eve: renderHolidayDay("london", "christmas-eve", data, { now, spShows }),
        xmas: renderHolidayDay("london", "christmas-day", data, { now, spShows }),
        nyBoxing: renderHolidayDay("new-york", "boxing-day", data, { now }),
        unlisted: renderHolidayDay("london", "new-years-day", null, { now }),
        dates: { nyd: holidayDate("new-years-day", now), eveAfter: holidayDate("christmas-eve", new Date("2026-12-25T10:00:00Z")) },
        near: holidayDayUrls(now).map(d => d.url), far: holidayDayUrls(new Date("2026-06-01T10:00:00Z")).length,
        sitemap: sitemapXml("2026-11-27"), city: renderCity("london", { now }),
        week: renderMatinees("london", data, { week: "2026-12-21", weeks: ["2026-12-21"] })
      }));`);
    // Boxing Day: title, both sessions in start-time order, finish times from the running time.
    expect(r.boxing).toContain("<title>West End Shows on Boxing Day 2026: Matinees, Evening Shows &amp; Finish Times</title>");
    expect(r.boxing).toContain("Saturday 26 December 2026");
    // 13 Dec 2026 (batch A wording): the summary says it counts performances, and that a show plays twice.
    expect(r.boxing).toContain("3 West End shows play on Boxing Day 2026 (Saturday 26 December 2026), with 2 matinee performances and 2 evening performances (one show plays twice that day).");
    const section = (html, id) => (html.split(`id="${id}"`)[1] || "").split("</table>")[0];
    expect(section(r.boxing, "matinees")).toMatch(/Les Misérables[\s\S]*2:30 pm[\s\S]*Wicked[\s\S]*2:30 pm[\s\S]*5:15 pm/);
    expect(section(r.boxing, "evening")).toMatch(/Hamilton[\s\S]*7:30 pm[\s\S]*Wicked[\s\S]*7:30 pm[\s\S]*10:15 pm/);
    expect(r.boxing).toContain('href="/london/wicked/"');
    // SeatPlan opens that performance, through /go, tagged holiday-<show>; none when SeatPlan doesn't list the show.
    const sp = [...r.boxing.matchAll(/<a class="chip sp" href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, "&"), "https://musicaltripplanner.com"));
    expect(sp.map(u => u.pathname)).toEqual(["/go", "/go"]);
    expect(sp.map(u => u.searchParams.get("u"))).toEqual(["https://seatplan.com/london/wicked-tickets/tickets/26-dec-2026/2-30pm/", "https://seatplan.com/london/wicked-tickets/tickets/26-dec-2026/7-30pm/"]);
    expect(sp.map(u => u.searchParams.get("subId1"))).toEqual(["holiday-wicked", "holiday-wicked"]);
    // SeatPlan before Ticketmaster in every seller pair (Yuval, 5 Dec 2026).
    // In London, London Theatre Direct comes first (Yuval, 9 Dec 2026), to the show's page there, through /go.
    expect(r.boxing).toMatch(/<span class="sellers"><a class="chip ltd" href="\/go\?u=https%3A%2F%2Fwww\.londontheatredirect\.com%2Fmusical%2Fwicked-tickets&amp;subId1=holiday-wicked"[^>]*>London Theatre Direct<\/a><a class="chip sp"[^>]*>SeatPlan<\/a><a class="chip tm"/);
    expect(r.boxing).not.toMatch(/<a class="chip (sp|tm)"[^>]*>[^<]+<\/a><a class="chip ltd"/);
    expect(r.boxing).not.toMatch(/<a class="chip tm"[^>]*>Ticketmaster<\/a><a class="chip sp"/);
    // Ticketmaster: filled in by the page from /api/tm-link (src=holiday), hidden until then.
    expect((r.boxing.match(/<a class="chip tm" hidden data-tm="[^"]+" data-date="\d{4}-\d\d-\d\d" data-time="\d\d:\d\d"/g) || []).length).toBe(4);
    expect(r.boxing).toContain("/api/tm-link?city=london&src=holiday&date='+a.getAttribute('data-date')");
    expect((r.boxing.match(/data-date="2026-12-26"/g) || []).length).toBe(4);
    // The same show and time listed twice appears once.
    expect((section(r.eve, "matinees").match(/href="\/london\/wicked\/"/g) || []).length).toBe(1);
    // Christmas Day with nothing listed says so in one line, then shows the nearest days that have
    // shows (Christmas Eve, Boxing Day) with their own dates on the ticket buttons (27 Nov 2026).
    expect(r.xmas).toContain("No West End shows are listed on Christmas Day 2026 (Friday 25 December 2026).");
    expect(r.xmas).not.toContain('content="noindex');
    expect(r.xmas).toContain("There is theatre either side: Christmas Eve (Thursday 24 December): 1 show, 1 matinee; Boxing Day (Saturday 26 December): 3 shows, 2 matinees and 2 evening performances. Both are listed below with ticket links.");
    expect(r.xmas).toContain("nothing on that day, so here&#39;s what&#39;s on Christmas Eve and Boxing Day instead");
    expect(r.xmas).toMatch(/<h2 id="christmas-eve">Christmas Eve instead: 1 show<\/h2>[\s\S]*href="\/london\/christmas-eve\/">More about Christmas Eve →/);
    expect(r.xmas).toMatch(/<h2 id="boxing-day">Boxing Day instead: 3 shows<\/h2>/);
    const xsp = [...r.xmas.matchAll(/<a class="chip sp" href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, "&"), "https://musicaltripplanner.com").searchParams.get("u"));
    expect(xsp).toEqual(["https://seatplan.com/london/wicked-tickets/tickets/24-dec-2026/2-30pm/", "https://seatplan.com/london/wicked-tickets/tickets/26-dec-2026/2-30pm/", "https://seatplan.com/london/wicked-tickets/tickets/26-dec-2026/7-30pm/"]);
    expect(r.xmas).toContain("Which West End shows are on Boxing Day 2026?");
    // A day that has shows doesn't get the "instead" sections.
    expect(r.boxing).not.toContain(" instead: ");
    // No Boxing Day page for New York; a day not listed yet is noindex and says so.
    expect(r.nyBoxing).toBeNull();
    expect(r.unlisted).toContain("aren't listed yet");
    expect(r.unlisted).toMatch(/<meta name="robots" content="noindex/);
    // Dates: the next occurrence, today included.
    expect(r.dates).toEqual({ nyd: "2027-01-01", eveAfter: "2027-12-24" });
    // While the holidays are within the listings' reach: 9 pages, in the sitemap, linked from the
    // city page and from the holiday-week matinee page. Far from Christmas: none.
    expect(r.near).toHaveLength(9);
    expect(r.far).toBe(0);
    for (const u of r.near) expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com${u}</loc>`);
    expect(r.city).toContain('href="/london/christmas-eve/">Shows over Christmas &amp; New Year</a>');
    expect(r.week).toContain('see <a href="/london/christmas-eve/">Christmas Eve</a>, <a href="/london/christmas-day/">Christmas Day</a> and <a href="/london/boxing-day/">Boxing Day</a>');
  });

  // 8 Dec 2026: /new-york/new-years-eve/ listed 4 shows where London's page listed 35, and said
  // nothing about why, so it looked broken. It was right: almost every Broadway show is dark on
  // New Year's Eve 2026 (Broadway.com, Ticketmaster and New York Theatre Guide agree). A day with
  // far fewer shows than the rest of its week now says so plainly and names the busy days.
  test("a day when most shows are dark says so and names the busy days around it", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-12-08T10:00:00Z");
      const names = Array.from({ length: 12 }, (_, i) => "Test Show Number " + String.fromCharCode(65 + i));
      const full = t => names.map(n => [n, t]);
      const week = quiet => ({ start: "2026-12-28", end: "2027-01-03", refreshedAt: "2026-12-08T03:00:00Z", shows: [],
        schedule: { "2026-12-28": full("19:00").slice(0, 9), "2026-12-29": full("19:00").slice(0, 10), "2026-12-30": [...full("14:00"), ...full("19:00")],
          "2026-12-31": quiet, "2027-01-01": full("19:00").slice(0, 6), "2027-01-02": [...full("14:00"), ...full("20:00")], "2027-01-03": full("15:00").slice(0, 11) } });
      console.log(JSON.stringify({
        quiet: renderHolidayDay("new-york", "new-years-eve", week([[names[0], "13:00"], [names[1], "14:00"], [names[1], "19:00"]]), { now }),
        busy: renderHolidayDay("new-york", "new-years-eve", week(full("14:00").slice(0, 8)), { now }),
        london: renderHolidayDay("london", "new-years-eve", week([[names[0], "13:00"]]), { now }),
        none: renderHolidayDay("new-york", "new-years-eve", week([]), { now })
      }));`);
    // 2 of the week's 12 shows play: said in the facts at the top, in the description and as a quick answer.
    const line = "Most Broadway shows do not play on New Year's Eve 2026: 2 of the 12 shows playing that week have a performance that day.";
    const where = "Nearly all of them play on Wednesday 30 December (12 shows) and Saturday 2 January (12 shows).";
    const text = h => h.replace(/&#39;/g, "'");
    expect(text(r.quiet)).toContain(`<li>${line}</li>`);
    expect(text(r.quiet)).toContain(`<li>${where}</li>`);
    expect(text(r.quiet)).toContain("<h3>Do Broadway shows play on New Year's Eve 2026?</h3>");
    expect(text(r.quiet)).toMatch(/<h3>Do Broadway shows play on New Year's Eve 2026\?<\/h3><p>Only a few\. Most Broadway shows do not play on New Year's Eve 2026: 2 of the 12 shows playing that week have a performance that day\. Nearly all of them play on Wednesday 30 December \(12 shows\) and Saturday 2 January \(12 shows\)\.<\/p>/);
    expect(text(r.quiet)).toMatch(/<meta name="description" content="2 Broadway shows play on New Year's Eve 2026[^"]*Most Broadway shows do not play on New Year's Eve 2026/);
    // The day's own list is still there, complete.
    expect(text(r.quiet)).toContain("2 Broadway shows play on New Year's Eve 2026 (Thursday 31 December 2026), with 2 matinee performances and 1 evening performance (one show plays twice that day).");
    // The same rule in London, in its own words.
    expect(text(r.london)).toContain("<li>Most West End shows do not play on New Year's Eve 2026: 1 of the 12 shows playing that week has a performance that day.</li>");
    // A day when most shows play (8 of 12) gets no such line; nor does a day with nothing on,
    // which already has its own answer.
    for (const h of [r.busy, r.none]) {
      expect(text(h)).not.toContain("shows do not play on");
      expect(text(h)).not.toContain("Do Broadway shows play on");
    }
    expect(text(r.none)).toContain("No Broadway shows are listed on New Year's Eve 2026");
  });

  test("a Ticketmaster button with no performance stays hidden (no dead buttons)", async ({ page }) => {
    // Bug on the live site (1 Dec 2026): on /london/christmas-eve/ Ticketmaster had nothing for
    // Pinocchio, The Phantom of the Opera and The Lion King, so /api/tm-link gave no link and the
    // button kept its hidden attribute, but the chip style (display:inline-flex) showed it anyway:
    // a blue "Ticketmaster" button that did nothing when tapped.
    test.skip(!LOCAL, CODE_ONLY);
    const html = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-11-27T10:00:00Z");
      const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-11-27T03:00:00Z",
        shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }],
        schedule: { "2026-12-24": [["Wicked", "14:30"]], "2026-12-26": [["Wicked", "19:30"]] } };
      const spShows = [{ name: "Wicked", href: "https://seatplan.com/london/wicked-tickets/" }];
      console.log(JSON.stringify(renderHolidayDay("london", "christmas-eve", data, { now, spShows })));`);
    // Ticketmaster has no performance: the lookup answers with an empty link.
    await page.route("**/api/tm-link**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "" }) }));
    // The rendered page is served as is; its other files (scripts, styles, icons) are left empty.
    await page.route("https://musicaltripplanner.test/**", r => {
      const u = new URL(r.request().url());
      if (u.pathname.startsWith("/api/tm-link")) return r.fallback();
      if (u.pathname === "/london/christmas-eve/") return r.fulfill({ status: 200, contentType: "text/html", body: html });
      return r.fulfill({ status: 204, body: "" });
    });
    await page.goto("https://musicaltripplanner.test/london/christmas-eve/");
    await page.waitForLoadState("networkidle");
    const tm = page.locator("a.chip.tm");
    await expect(tm).toHaveCount(1);
    await expect(tm).toBeHidden();
    // The SeatPlan button for the same performance is still there.
    await expect(page.locator("a.chip.sp")).toBeVisible();
  });

  test("a show with two labels still fits a phone screen", async ({ page }) => {
    // Live site, 6 Dec 2026: /new-york/new-years-eve/ was wider than an iPhone screen. Masquerade
    // (Spectacular, Off-Broadway) had its name and both labels with no space between them, so
    // Safari could not wrap that line. Rendered here from the site's code at phone size.
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-12-06T10:00:00Z");
      const data = { start: "2026-12-28", end: "2027-01-03", refreshedAt: "2026-12-06T03:00:00Z", shows: [],
        schedule: { "2026-12-31": [["Masquerade", "13:00"], ["Masquerade", "13:15"], ["Masquerade", "19:00"], ["Hamilton", "14:00"], ["Hamilton", "20:00"]] } };
      console.log(JSON.stringify({ html: renderHolidayDay("new-york", "new-years-eve", data, { now }) }));`);
    expect(r.html).toMatch(/Masquerade<\/a> <span class="tag">Spectacular<\/span> <span class="tag">Off-Broadway<\/span>/);
    await page.setContent(r.html);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "the page is wider than the screen").toBe(true);
  });

  // 10 Dec 2026 (Yuval): his r/TheWestEnd thread asked how bad getting home is after a show on New
  // Year's Eve, and the London page is getting that traffic. The page now has a "getting home"
  // section with the tips, tied to that day's finish times, linking the official pages to check.
  test("London's New Year's Eve page tells you how to get home, with the official links", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
      const now = new Date("2026-12-10T10:00:00Z");
      const data = { start: "2026-12-28", end: "2027-01-03", refreshedAt: "2026-12-10T03:00:00Z", shows: [],
        schedule: { "2026-12-31": [["Wicked", "14:30"], ["Wicked", "19:30"], ["Hamilton", "19:00"]], "2027-01-01": [["Wicked", "19:30"]] } };
      console.log(JSON.stringify({
        nye: renderHolidayDay("london", "new-years-eve", data, { now }),
        unlisted: renderHolidayDay("london", "new-years-eve", null, { now }),
        nyd: renderHolidayDay("london", "new-years-day", data, { now }),
        ny: renderHolidayDay("new-york", "new-years-eve", data, { now })
      }));`);
    const text = h => h.replace(/&#39;/g, "'");
    const nye = text(r.nye);
    expect(nye).toContain('<h2 id="getting-home">Getting home after a show on New Year\'s Eve</h2>');
    expect(nye).toContain('<a class="btn" href="#getting-home">Getting home that night</a>');
    // Tied to the day's own finish times (Hamilton 7:00 pm + 2h 45m, Wicked 7:30 pm + 2h 45m; Wicked's matinee).
    expect(nye).toContain("Evening shows on New Year's Eve 2026 finish between about 9:45 pm and 10:15 pm, so if you head home straight after the show you are ahead of the midnight crowds. A matinee is the easy choice: the last one finishes at about 5:15 pm.");
    for (const tip of ["Take the Tube.", "Avoid about 11 pm to 1 am.", "Cross the river by Tube, not on foot or by bus.", "Skip buses and taxis near the river."]) expect(nye).toContain(`<strong>${tip}</strong>`);
    // What only regulars report is said to be that; the official pages are linked to check on the day.
    expect(nye).toContain("Regulars report that by early evening the central bridges are closed");
    expect(nye).toContain('href="https://www.london.gov.uk/events/london-new-years-eve-2026/london-new-years-eve-2026-information-businesses-and-residents"');
    expect(nye).toContain('href="https://tfl.gov.uk/status-updates/major-works-and-events/31-december"');
    // The section comes after the day's shows, before the quick answers, and is one of them too.
    expect(nye.indexOf('id="evening"')).toBeLessThan(nye.indexOf('id="getting-home"'));
    expect(nye.indexOf('id="getting-home"')).toBeLessThan(nye.indexOf("<h2>Quick answers</h2>"));
    expect(nye).toContain("<h3>How do I get home after a West End show on New Year's Eve?</h3><p>Take the Tube, and avoid travelling between about 11 pm and 1 am.");
    expect(nye).toMatch(/"name":"How do I get home after a West End show on New Year's Eve\?"/);
    // Before the listings are out the tips are still there, without the finish-time line.
    expect(text(r.unlisted)).toContain('id="getting-home"');
    expect(text(r.unlisted)).not.toContain("Evening shows on New Year's Eve 2026 finish");
    // Only London's New Year's Eve: not New Year's Day, not Broadway.
    for (const h of [r.nyd, r.ny]) expect(h).not.toContain("getting-home");
  });

  test("the live pages load, link each other and their ticket buttons reach the sellers", async ({ page, context }) => {
    test.skip(LOCAL, "the day pages read the live schedule");
    for (const [city, days] of [["london", LONDON], ["new-york", NEW_YORK]]) {
      for (const day of days) {
        const res = await page.goto(`/${city}/${day}/`);
        expect(res.status(), `/${city}/${day}/`).toBe(200);
        await expect(page.locator("h1")).toContainText(city === "london" ? "West End shows on" : "Broadway shows on");
        // The day links: the whole fortnight (5 Dec 2026) and one per holiday of that city, the current one
        // marked. While the fortnight runs, a holiday that has passed is left out (26 Dec 2026).
        const linked = await page.locator(".hdnav a[href$='/']").evaluateAll(l => l.map(a => a.getAttribute("href").split("/")[2]));
        expect(linked.filter(s => s !== "christmas-week" && !days.includes(s))).toEqual([]);
        // The stored copy of a page can be up to a day and a half old, so a day that passed yesterday may still be there.
        for (const d of days) if (d === day || !passedThisSeason(d, 0)) expect(linked, `/${city}/${day}/ links ${d}`).toContain(d);
        for (const d of days) if (d !== day && passedThisSeason(d, 2)) expect(linked, `/${city}/${day}/ still links ${d}, which has passed`).not.toContain(d);
        await expect(page.locator(`.hdnav a[href="/${city}/christmas-week/"]`)).toHaveCount(1);
        await expect(page.locator(`.hdnav a[aria-current="page"][href="/${city}/${day}/"]`)).toHaveCount(1);
        // Getting home on New Year's Eve (10 Dec 2026): London's page only.
        await expect(page.locator("#getting-home")).toHaveCount(city === "london" && day === "new-years-eve" ? 1 : 0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `/${city}/${day}/ is wider than the screen`).toBe(true);
        for (const a of await page.locator("a.chip.sp").all()) {
          const u = new URL(await a.getAttribute("href"), page.url());
          expect(u.pathname).toBe("/go");
          expect(u.searchParams.get("subId1")).toMatch(/^holiday-[a-z0-9-]+$/);
          expect(new URL(u.searchParams.get("u")).pathname).toMatch(/-tickets\/tickets\/\d{1,2}-[a-z]{3}-\d{4}\/\d{1,2}-\d{2}(am|pm)\/$/);
        }
      }
    }
    // New York has no Boxing Day page.
    expect((await page.goto("/new-york/boxing-day/")).status()).toBe(404);
    // Ticketmaster buttons appear once /api/tm-link answers, tagged holiday-<show>; a SeatPlan button reaches the seller.
    let clicked = false;
    for (const url of ["/london/boxing-day/", "/london/christmas-eve/", "/new-york/christmas-eve/", "/london/new-years-day/"]) {
      await page.goto(url);
      const tm = page.locator("a.chip.tm:not([hidden])");
      await tm.first().waitFor({ timeout: 8000 }).catch(() => {});
      // A Ticketmaster button with no link must not be on screen (1 Dec 2026: dead buttons).
      await page.waitForLoadState("networkidle").catch(() => {});
      for (const a of await page.locator("a.chip.tm").all()) {
        if (await a.isVisible()) expect(await a.getAttribute("href"), `${url}: a Ticketmaster button with no link is visible`).toBeTruthy();
      }
      for (const a of (await tm.all()).slice(0, 3)) await expect(a).toHaveAttribute("href", /^\/go\?u=https%3A%2F%2F[^&]+&subId1=holiday-[a-z0-9-]+$/);
      const sp = page.locator("a.chip.sp").first();
      if (!clicked && await sp.count()) {
        const popup = context.waitForEvent("page", { timeout: 15_000 }).catch(() => null);
        await sp.evaluate(el => el.scrollIntoView({ block: "center" }));
        await sp.click();
        const dest = await popup;
        expect(dest, "the SeatPlan button opened nothing").not.toBeNull();
        const { viaContinuePage } = await reachSeller(dest);
        expect(viaContinuePage).toBe(false);
        clicked = true;
      }
    }
  });
});
