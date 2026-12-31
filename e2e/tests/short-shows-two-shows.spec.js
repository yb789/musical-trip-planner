// Two pages per city from Phrase Scout's 8 Dec 2026 gaps, chosen by Yuval on 10 Dec 2026, and links
// to the New Year's Eve and New Year's Day pages from the busiest pages while those days are near:
//   /new-york/no-intermission/, /london/no-interval/: every current show with no break, shortest
//     first, with this week's start times and when each ends; then the short shows with a break.
//   /new-york/two-shows-one-day/, /london/two-shows-one-day/: this week's matinees with their
//     finish times and how many evening shows still start an hour or more later.
//
// The first tests render the pages from the site's code (local copy only). The last ones open the
// real pages on whichever site is being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("shows with no interval", () => {
  test("lists every show with no break, shortest first, with start and finish times", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderNoBreak, guide, runtimeMinutes, isPastBooking } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-10T12:00:00Z");
      // A New York show with no break and no closing date, so the test outlives any one show.
      const short = guide("new-york").find(g => !g.closed && g.status === "running" && !g.bookingUntil && /\\bno intermission/.test(g.runtime));
      const week = { start: "2026-12-07", end: "2026-12-13", shows: [], schedule: {
        "2026-12-12": [[short.title, "14:00"], [short.title, "20:00"], ["Wicked", "19:00"]] } };
      const out = { short: { id: short.id, mins: runtimeMinutes(short.runtime) } };
      for (const c of ["london", "new-york"]) {
        const live = guide(c).filter(g => !g.closed && !isPastBooking(g) && g.parts !== 2 && runtimeMinutes(g.runtime));
        out[c] = { page: renderNoBreak(c, { now, week }), plain: renderNoBreak(c, { now }),
          noBreak: live.filter(g => /\\bno (interval|intermission)/.test(g.runtime)).map(g => g.id),
          mins: Object.fromEntries(guide(c).map(g => [g.id, runtimeMinutes(g.runtime)])) };
      }
      out.none = renderNoBreak("paris");
      console.log(JSON.stringify(out));`);
    for (const [c, area, word, slug] of [["london", "West End", "interval", "no-interval"], ["new-york", "Broadway", "intermission", "no-intermission"]]) {
      const { page, plain, noBreak, mins } = r[c];
      const Word = word[0].toUpperCase() + word.slice(1);
      expect(page).toContain(`<title>${area} Shows With No ${Word}: Every Short Show (Dec 2026)</title>`);
      expect(page).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/${slug}/"`);
      expect(page).not.toMatch(/<meta name="robots" content="noindex/);
      // The first table: every current show with no break, once each, shortest first.
      const table = (page.split(`${area} shows with no ${word}</h2>`)[1] || "").split("</table>")[0];
      const ids = [...table.matchAll(new RegExp(`href="/${c}/([a-z0-9-]+)/"`, "g"))].map(m => m[1]);
      expect(noBreak.length).toBeGreaterThan(0);
      expect([...ids].sort()).toEqual([...noBreak].sort());
      const order = ids.map(id => mins[id]);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(page).toContain(`Which ${area} shows have no ${word}?`);
      expect(page).toContain('"@type":"FAQPage"');
      // It links the running times and the two-shows page; without a schedule there is no times column.
      expect(page).toContain(`href="/${c}/running-times/"`);
      expect(page).toContain(`href="/${c}/two-shows-one-day/"`);
      expect(plain).not.toContain("This week: starts");
    }
    // New York: that show's start times this week, with when each ends.
    const ends = hour => `${hour + Math.floor(r.short.mins / 60)}:${String(r.short.mins % 60).padStart(2, "0")} pm`;
    const row = r["new-york"].page.split(`/new-york/${r.short.id}/`).slice(1).map(s => s.split("</tr>")[0]).join("");
    expect(row).toContain(`<td>2:00 pm (ends about ${ends(2)}), 8:00 pm (ends about ${ends(8)})</td>`);
    expect(r.none).toBeNull();
  });
});

test.describe("two shows in one day", () => {
  test("lists each day's matinees with finish times and the evening shows still in reach", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderTwoShows } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-10T12:00:00Z");
      const week = { start: "2026-12-07", end: "2026-12-13", shows: [], schedule: {
        "2026-12-09": [["Wicked", "14:00"], ["Wicked", "19:00"]],
        "2026-12-11": [["Hamilton", "19:00"], ["Chicago", "20:00"]],
        // Saturday: SIX (1h 20m) ends 3:20 pm; Wicked (2h 45m) ends 4:45 pm, too close to a 5:30 pm start.
        "2026-12-12": [["SIX", "14:00"], ["Wicked", "14:00"], ["Wicked", "19:00"], ["Hamilton", "19:00"], ["Chicago", "20:00"], ["Early Bird Show", "17:30"]],
        "2026-12-13": [] } };
      console.log(JSON.stringify({ page: renderTwoShows("new-york", week, { now }), empty: renderTwoShows("new-york", null, { now }), none: renderTwoShows("paris", week, { now }) }));`);
    const p = r.page;
    expect(p).toContain("<title>Two Broadway Shows in One Day: This Week&#39;s Matinee Finish Times (Dec 2026)</title>");
    expect(p).toContain('<link rel="canonical" href="https://musicaltripplanner.com/new-york/two-shows-one-day/"');
    expect(p).not.toMatch(/<meta name="robots" content="noindex/);
    // Days before today (9 Dec) are left out; the glance table names the matinee days.
    expect(p).not.toContain("9 December");
    expect(p).toMatch(/Friday 11 December<\/td><td><b>None<\/b><\/td><td>2<\/td>/);
    expect(p).toContain('href="#d-2026-12-12">Saturday 12 December</a>');
    const sat = (p.split('id="d-2026-12-12"')[1] || "").split("</table>")[0];
    // SIX ends 3:20 pm: all four evening shows start an hour later. Wicked ends 4:45 pm: Hamilton and
    // Chicago do (Wicked itself never counts), the 5:30 pm show doesn't.
    expect(sat).toMatch(/SIX: The Musical<\/a><\/td><td class="nw">2:00 pm<\/td><td class="nw">3:20 pm<\/td><td>4 of 4<\/td>/);
    expect(sat).toMatch(/Wicked<\/a><\/td><td class="nw">2:00 pm<\/td><td class="nw">4:45 pm<\/td><td>2 of 4<\/td>/);
    expect(p).toContain("Can you see two Broadway shows in one day?");
    expect(p).toContain("How much time is there between a matinee and an evening show?");
    expect(p).toContain('"@type":"FAQPage"');
    expect(p).toContain('href="/new-york/no-intermission/"');
    // Nothing readable: says so and stays out of Google.
    expect(r.empty).toContain("aren't available right now");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    expect(r.none).toBeNull();
  });

  test("linked from the sitemap, city, running-times, matinees and show pages and the guide", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { sitemapXml, renderCity, renderRunningTimes, renderGuide } from "./lib/site-pages.js";
      const now = new Date("2026-12-10T12:00:00Z");
      console.log(JSON.stringify({ sitemap: sitemapXml("2026-12-10"), ny: renderCity("new-york", { now }), ldn: renderCity("london", { now }),
        rtNy: renderRunningTimes("new-york", { now }), rtLdn: renderRunningTimes("london", { now }), guide: renderGuide("two-shows-one-day") }));`);
    for (const u of ["/london/two-shows-one-day/", "/new-york/two-shows-one-day/", "/london/no-interval/", "/new-york/no-intermission/"]) {
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com${u}</loc>`);
    }
    for (const [page, c, slug] of [[r.ny, "new-york", "no-intermission"], [r.ldn, "london", "no-interval"], [r.rtNy, "new-york", "no-intermission"], [r.rtLdn, "london", "no-interval"]]) {
      expect(page).toContain(`href="/${c}/two-shows-one-day/"`);
      expect(page).toContain(`href="/${c}/${slug}/"`);
    }
    expect(r.guide).toContain('href="/new-york/two-shows-one-day/"');
    expect(r.guide).toContain('href="/london/two-shows-one-day/"');
  });
});

test.describe("links to the New Year pages", () => {
  test("busy pages link New Year's Eve and New Year's Day only while those days are near", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { newYearLinks, renderCity, renderRunningTimes, renderClosingSoon } from "./lib/site-pages.js";
      const dec = new Date("2026-12-10T12:00:00Z"), jan = new Date("2027-01-02T12:00:00Z"), sep = new Date("2026-09-15T12:00:00Z");
      console.log(JSON.stringify({
        ldn: newYearLinks("london", dec), ny: newYearLinks("new-york", dec), jan: newYearLinks("london", jan), sep: newYearLinks("new-york", sep),
        city: renderCity("london", { now: dec }), rt: renderRunningTimes("new-york", { now: dec }), cs: renderClosingSoon("london", { now: dec }),
        citySep: renderCity("london", { now: sep }) }));`);
    expect(r.ldn).toContain('href="/london/new-years-eve/">New Year&#39;s Eve</a>');
    expect(r.ldn).toContain('href="/london/new-years-day/">New Year&#39;s Day</a>');
    expect(r.ldn).toContain("how to get home on New Year's Eve");
    expect(r.ny).toContain('href="/new-york/new-years-eve/"');
    expect(r.ny).not.toContain("get home");
    // Out of season: nothing.
    expect(r.jan).toBe("");
    expect(r.sep).toBe("");
    expect(r.city).toContain('href="/london/new-years-eve/"');
    expect(r.rt).toContain('href="/new-york/new-years-day/"');
    expect(r.cs).toContain('href="/london/new-years-eve/"');
    expect(r.citySep).not.toContain('class="ny-links');
  });

  test("the opening screen links the New Year pages in season", async ({ page }) => {
    test.skip(!LOCAL, "the opening screen's links are fixed on the day the site is built; the local copy is built today");
    const inSeason = inSite(`import { holidayDayUrls } from "./lib/site-pages.js";
      console.log(JSON.stringify(holidayDayUrls(new Date()).filter(d => d.slug === "new-years-eve").map(d => d.url)));`);
    await page.goto("/");
    const browse = page.locator("#mh-browse");
    if (inSeason.length) {
      await expect(browse.locator('a[href="/london/new-years-eve/"]')).toHaveCount(1);
      await expect(browse.locator('a[href="/new-york/new-years-eve/"]')).toHaveCount(1);
    } else {
      await expect(browse.locator('a[href$="/new-years-eve/"]')).toHaveCount(0);
    }
  });

  // 30 Dec 2026: the links change by the date in each city, without a new build on the day.
  const SOON = c => [`/${c}/closing-soon/`, `/${c}/coming-soon/`];
  const shown = page => page.locator("#mh-browse a").evaluateAll(l => l.filter(a => !a.closest("[hidden]")).map(a => a.getAttribute("href")));
  const pills = page => page.locator(".mh-browse a").evaluateAll(l => l.map(a => a.getAttribute("href")));

  test("the home page's source links the ending-soon and coming-soon pages, for Google", async ({ request }) => {
    const html = await (await apiGet(request, "/")).text();
    const line = html.match(/<p id="mh-browse"[\s\S]*?<\/p>/)[0];
    for (const url of [...SOON("london"), ...SOON("new-york"), "/guides/", "/about/"]) expect(line).toContain(`href="${url}"`);
  });

  test("after New Year's Day in each city, ending soon and coming soon take the holiday links' place", async ({ page }) => {
    // Put this winter's holiday links in the page whatever day it was built, as a build in December does.
    await page.route(u => u.pathname === "/", async route => {
      const res = await route.fetch();
      const add = [["london", "london"], ["broadway", "new-york"]].map(([key, c]) => [["eve", "2026-12-31"], ["day", "2027-01-01"]]
        .map(([d, until]) => `<span data-city="${key}" data-until="${until}"> · <a href="/${c}/new-years-${d}/">New Year</a></span>`).join("")).join("");
      const body = (await res.text()).replace(/<span data-city="\w+" data-until[\s\S]*?<\/span>/g, "").replace(/(<p id="mh-browse"[\s\S]*?)<\/p>/, (m, a) => a + add + "</p>");
      await route.fulfill({ response: res, body });
    });
    const nye = c => `/${c}/new-years-eve/`, nyd = c => `/${c}/new-years-day/`;
    const at = async (when, yes, no) => {
      await page.clock.setFixedTime(new Date(when));
      await page.goto("/");
      await expect(page.locator(".mh-browse")).toBeVisible();
      const links = await shown(page);
      for (const url of yes) expect(links, when).toContain(url);
      for (const url of no) expect(links, when).not.toContain(url);
      return pills(page);
    };
    const [ldn, ny] = [SOON("london"), SOON("new-york")];
    expect(await at("2026-12-31T12:00:00Z", [nye("london"), nyd("london"), nye("new-york"), nyd("new-york")], [...ldn, ...ny])).not.toContain(ldn[0]);
    // New Year's Day: the day before is over, the swap has not come yet.
    expect(await at("2027-01-01T23:30:00Z", [nyd("london"), nyd("new-york")], [nye("london"), nye("new-york"), ...ldn, ...ny])).not.toContain(ldn[0]);
    // 00:30 on 2 January in London is still New Year's Day in New York.
    expect(await at("2027-01-02T00:30:00Z", [...ldn, nyd("new-york")], [nyd("london"), ...ny])).toEqual(expect.arrayContaining(ldn));
    await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
    expect(await pills(page)).not.toContain(ny[0]);
    await at("2027-01-02T05:30:00Z", [...ldn, ...ny], [nye("london"), nyd("london"), nye("new-york"), nyd("new-york")]);
    // The opening screen's row follows the chosen city, and fits the screen.
    await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
    expect(await pills(page)).toEqual(expect.arrayContaining(ny));
    expect(await pills(page)).not.toContain(ldn[0]);
    await expect(page.locator(".mh-browse").getByRole("link", { name: "Ending soon in New York" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "London · West End", exact: true }).click();
    await page.locator(".mh-browse").getByRole("link", { name: "Ending soon in London" }).click();
    await expect(page).toHaveURL(/\/london\/closing-soon\/$/);
  });
});

test.describe("the new pages open", () => {
  for (const [c, slug, h1] of [["new-york", "no-intermission", "Broadway shows with no intermission"], ["london", "no-interval", "West End shows with no interval"],
    ["new-york", "two-shows-one-day", "Two Broadway shows in one day"], ["london", "two-shows-one-day", "Two West End shows in one day"]]) {
    test(`/${c}/${slug}/ opens and its show links work`, async ({ page, request }) => {
      const res = await page.goto(`/${c}/${slug}/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      expect((await apiGet(request, `/${c}/${slug}`)).status()).toBe(200);
      // The local copy has no stored schedule; with no network it can't read the live one either, and
      // then the two-shows page says so (its code is tested above). With a network it lists the week.
      if (LOCAL && slug === "two-shows-one-day" && !(await page.locator("main table a").count())) {
        await expect(page.locator("main")).toContainText("aren't available right now");
        return;
      }
      const links = page.locator(`main table a[href^="/${c}/"]`);
      expect(await links.count()).toBeGreaterThan(0);
      const first = await links.first().getAttribute("href");
      expect((await apiGet(request, first)).status(), first).toBe(200);
    });
  }
});
