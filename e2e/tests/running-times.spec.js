// Running-time pages (30 Nov 2026): /london/running-times/ and /new-york/running-times/ list every
// show's published running time, shortest first, with its interval / intermission, and link each
// show page. "How long is <show>" was the biggest new search pattern in the weekly SEO report.
//
// The first test renders the pages from the site's code (local copy only). The second opens the
// real pages on whichever site is being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("running-time pages", () => {
  test("list every show shortest first and link the show pages", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderRunningTimes, renderCity, sitemapXml, guide, runtimeMinutes, isPastBooking } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-01T12:00:00Z");
      const out = {};
      for (const c of ["london", "new-york"]) {
        const html = renderRunningTimes(c, { now });
        const expected = guide(c).filter(g => !g.closed && !isPastBooking(g) && g.parts !== 2 && runtimeMinutes(g.runtime)).map(g => g.id);
        out[c] = { html, expected, mins: Object.fromEntries(guide(c).map(g => [g.id, runtimeMinutes(g.runtime)])), city: renderCity(c) };
      }
      out.sitemap = sitemapXml("2026-12-01");
      out.none = renderRunningTimes("paris");
      console.log(JSON.stringify(out));`);
    for (const [c, area, word] of [["london", "West End", "interval"], ["new-york", "Broadway", "intermission"]]) {
      const { html, expected, mins, city } = r[c];
      expect(html).toContain(`<title>How Long Are ${area} Shows? Running Times &amp; End Times (Dec 2026)</title>`);
      expect(html).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/running-times/"`);
      // The table: every current show with a running time, once, shortest first.
      const table = (html.split("Running times, shortest first")[1] || "").split("</table>")[0];
      const ids = [...table.matchAll(new RegExp(`href="/${c}/([a-z0-9-]+)/"`, "g"))].map(m => m[1]);
      expect(ids.length).toBeGreaterThan(20);
      expect([...ids].sort()).toEqual([...expected].sort());
      const order = ids.map(id => mins[id]);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(table).toContain(`No ${word}`);
      expect(table).toContain(`1 ${word}`);
      // Quick answers, also as FAQ structured data.
      expect(html).toContain(`Which ${area} shows are under 2 hours?`);
      expect(html).toContain(`Which ${area} shows have no ${word}?`);
      expect(html).toContain('"@type":"FAQPage"');
      // Linked from the city page and listed in the sitemap.
      expect(city).toContain(`href="/${c}/running-times/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/running-times/</loc>`);
    }
    // London: SIX has no interval and runs 1h 20m.
    expect(r.london.html).toMatch(/\/london\/six\/" translate="no">SIX<\/a><\/td><td class="nw">1h 20m<\/td><td>No interval/);
    expect(r.none).toBeNull();
  });

  // 7 Dec 2026 (Phrase Scout's third idea): a "Starts at" column and start-time answers, from the
  // week's stored schedule; without a schedule the page is unchanged.
  test("start times from the week's schedule: column and quick answers", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderRunningTimes, weekStarts } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-07T12:00:00Z");
      const week = { start: "2026-12-07", end: "2026-12-13", shows: [], schedule: {
        "2026-12-08": [["Wicked", "19:00"], ["Hamilton", "19:00"], ["Chicago", "20:00"], ["The Lion King", "19:00"]],
        "2026-12-09": [["Wicked", "14:00"], ["Wicked", "19:30"], ["Hamilton", "19:00"], ["Chicago", "20:00"], ["The Lion King", "19:00"]],
        "2026-12-10": [["Wicked", "19:00"], ["Hamilton", "19:00"], ["Chicago", "20:00"], ["Not A Real Show", "20:00"]]
      } };
      console.log(JSON.stringify({ starts: weekStarts("new-york", week), page: renderRunningTimes("new-york", { now, week }), plain: renderRunningTimes("new-york", { now }) }));`);
    // Most frequent evening start per show (Wicked: 19:00 twice, 19:30 once); matinees apart; unknown names left out.
    expect(r.starts.wicked).toEqual({ eve: "19:00", eveAll: ["19:00", "19:30"], mat: ["14:00"] });
    expect(r.starts.chicago).toEqual({ eve: "20:00", eveAll: ["20:00"], mat: [] });
    expect(Object.keys(r.starts)).not.toContain("not-a-real-show");
    const table = (r.page.split("Running times, shortest first, with start and end times")[1] || "").split("</table>")[0];
    expect(table).toContain("<th>Starts at</th>");
    expect(table).toMatch(/\/new-york\/wicked\/[^]*?<td>Evenings 7:00 pm or 7:30 pm · Matinees 2:00 pm<\/td>/);
    expect(table).toMatch(/\/new-york\/chicago\/[^]*?<td>Evenings 8:00 pm<\/td>/);
    expect(table).toContain("not playing this week");
    // 18 Dec 2026: an "Ends about" column (start + running time) and "what time do shows end"
    // answers (Phrase Scout, 15 Dec: "what time do broadway shows end"). Wicked runs 2h 45m.
    expect(table).toContain("<th>Ends about</th>");
    expect(table).toMatch(/\/new-york\/wicked\/[^]*?<td>Evening about 9:45 pm · Matinee about 4:45 pm<\/td>/);
    expect(r.page).toContain("What time do Broadway shows end?");
    expect(r.page).toMatch(/The earliest finish is [^.]+ \(about \d+:\d\d pm\) and the latest [^.]+ \(about \d+:\d\d pm\)/);
    expect(r.page).toContain("A typical evening show ends about <b>");
    // Quick answers: the usual start, and which shows start at the other times.
    expect(r.page).toContain("What time do Broadway shows start?");
    expect(r.page).toContain("Most Broadway evening performances start at 7:00 pm: 3 of the 4 shows playing in the week of 7 December.");
    expect(r.page).toContain("Which Broadway shows start at 8 pm?");
    expect(r.page).toContain("Chicago starts its evening performance at 8:00 pm");
    expect(r.page).toContain("Most evening shows start at <b>7:00 pm</b>; most matinees at <b>2:00 pm</b>.");
    // Without a schedule: no column, no start answers.
    expect(r.plain).not.toContain("Starts at");
    expect(r.plain).not.toContain("What time do Broadway shows start?");
    expect(r.plain).not.toContain("Ends about");
    expect(r.plain).not.toContain("What time do Broadway shows end?");
  });

  for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
    test(`${area} page opens and links show pages`, async ({ page, request }) => {
      const res = await page.goto(`/${c}/running-times/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${area} running times`);
      const links = page.locator(`main table a[href^="/${c}/"]`);
      expect(await links.count()).toBeGreaterThan(20);
      const first = await links.first().getAttribute("href");
      expect((await apiGet(request, first)).status(), first).toBe(200);
      // Also without the trailing slash.
      expect((await apiGet(request, `/${c}/running-times`)).status()).toBe(200);
    });
  }
});
