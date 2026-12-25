// "Closing soon" pages (5 Dec 2026): /london/closing-soon/ and /new-york/closing-soon/ list the
// shows with an announced last performance in the next 90 days, soonest first, and link each show
// page. "When is the last performance of <show>" was the top gap in Audience Researcher's reports
// (1 and 5 Dec 2026). Only shows with an announced end (limitedRun) are listed: for open-ended
// shows bookingUntil is how far ahead tickets are sold, not a closing date.
//
// The first two tests render the pages from the site's code (local copy only): one with made-up shows
// and a fixed date, one with the real show list and today's date. Real shows' dates are not written
// here (since 24 Dec 2026): runs get extended or cut short, and that must not fail a test. The last
// ones open the real pages on whichever site is being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

// The shows a page's tables link, in the page's order.
const linkedShows = (html, c) => [...html.matchAll(new RegExp(`<td><a href="/${c}/([a-z0-9-]+)/" translate="no">`, "g"))].map(m => m[1]);

test.describe("closing-soon pages", () => {
  test("list the shows with an announced last performance in the next 90 days, soonest first", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderClosingSoon, closingSoon, guide } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-05T12:00:00Z");
      const show = (id, bookingUntil, more = {}) => ({ id, title: "Show " + id, match: [], _keys: ["show" + id], venue: "Test Theatre", status: "running", dates: "", bookingUntil, limitedRun: true, vibes: [], audience: "adults", familiar: false, runtime: "2h 00m", blurb: "Test.", listen: "", ...more });
      const shows = [
        show("day-91", "2027-03-06"), show("day-90", "2027-03-05"), show("day-19", "2026-12-24"),
        show("yesterday", "2026-12-04"), show("today", "2026-12-05"), show("day-18", "2026-12-23"),
        show("marked-closed", "2026-12-06", { closed: true }), show("open-ended", "2026-12-20", { limitedRun: false }), show("no-date", ""),
      ];
      const out = { none: renderClosingSoon("paris") };
      for (const c of ["london", "new-york"]) {
        guide(c).splice(0, Infinity, ...shows);
        out[c] = { html: renderClosingSoon(c, { now }), rows: closingSoon(c, now).map(x => ({ id: x.g.id, until: x.g.bookingUntil, days: x.days })) };
      }
      console.log(JSON.stringify(out));`);
    for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
      const { html, rows } = r[c];
      // Soonest first, from today up to 90 days ahead. Never listed: a date already past or beyond 90
      // days, a show marked closed even when its last date is inside the window, and an open-ended show,
      // whose "booking until" is a sales horizon and not a closing.
      expect(rows).toEqual([
        { id: "today", until: "2026-12-05", days: 0 },
        { id: "day-18", until: "2026-12-23", days: 18 },
        { id: "day-19", until: "2026-12-24", days: 19 },
        { id: "day-90", until: "2027-03-05", days: 90 },
      ]);
      expect(linkedShows(html, c)).toEqual(rows.map(x => x.id));
      expect(html).toContain(`<title>${area} Shows Closing Soon: Last Performances (Dec 2026)</title>`);
      expect(html).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/closing-soon/"`);
      expect(html).toMatch(/day-19\/" translate="no">Show day-19<\/a>[\s\S]*?Thu 24 Dec 2026<\/td><td class="nw">in 3 weeks</);
      // Quick answers as FAQ structured data.
      expect(html).toContain(`Which ${area} shows are closing soon?`);
      expect(html).toContain('"@type":"FAQPage"');
    }
    expect(r.none).toBeNull();
  });

  test("the real show list gives a page that matches it today, linked from the city page and in the sitemap", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderClosingSoon, closingSoon, renderCity, sitemapXml, guide } from "./lib/site-pages.js";
      const now = Date.now();
      const today = new Date(now).toISOString().slice(0, 10);
      const out = { today, sitemap: sitemapXml(today) };
      for (const c of ["london", "new-york"]) {
        const never = guide(c).filter(g => g.closed || !g.limitedRun).map(g => g.id);
        out[c] = { html: renderClosingSoon(c, { now }), rows: closingSoon(c, now).map(x => ({ id: x.g.id, until: x.g.bookingUntil })), never, city: renderCity(c) };
      }
      console.log(JSON.stringify(out));`);
    for (const c of ["london", "new-york"]) {
      const { html, rows, never, city } = r[c];
      const dates = rows.map(x => x.until);
      expect(dates).toEqual([...dates].sort());
      for (const d of dates) expect(d >= r.today, `${c}: ${d} is not past`).toBe(true);
      expect(linkedShows(html, c)).toEqual(rows.map(x => x.id));
      for (const id of never) expect(linkedShows(html, c)).not.toContain(id);
      expect(city).toContain(`href="/${c}/closing-soon/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/closing-soon/</loc>`);
    }
  });

  for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
    test(`${area} page opens and links show pages`, async ({ page }) => {
      const res = await page.goto(`/${c}/closing-soon/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${area} shows closing soon`);
      const first = page.locator(`table a[href^="/${c}/"]`).first();
      await expect(first).toBeVisible();
      const href = await first.getAttribute("href");
      const show = await page.request.get(href);
      expect(show.status()).toBe(200);
    });
  }
});
