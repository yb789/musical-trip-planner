// "Closing soon" pages (5 Dec 2026): /london/closing-soon/ and /new-york/closing-soon/ list the
// shows with an announced last performance in the next 90 days, soonest first, and link each show
// page. "When is the last performance of <show>" was the top gap in Audience Researcher's reports
// (1 and 5 Dec 2026). Only shows with an announced end (limitedRun) are listed: for open-ended
// shows bookingUntil is how far ahead tickets are sold, not a closing date.
//
// The first test renders the pages from the site's code with a fixed date (local copy only). The
// second opens the real pages on whichever site is being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("closing-soon pages", () => {
  test("list the shows with an announced last performance in the next 90 days, soonest first", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderClosingSoon, closingSoon, renderCity, sitemapXml, guide } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-05T12:00:00Z");
      const out = {};
      for (const c of ["london", "new-york"]) {
        const rows = closingSoon(c, now).map(x => ({ id: x.g.id, until: x.g.bookingUntil, days: x.days }));
        const openEnded = guide(c).filter(g => !g.limitedRun && g.bookingUntil && g.bookingUntil >= "2026-12-05" && g.bookingUntil <= "2027-03-05").map(g => g.id);
        out[c] = { html: renderClosingSoon(c, { now }), rows, openEnded, city: renderCity(c) };
      }
      out.sitemap = sitemapXml("2026-12-05");
      out.none = renderClosingSoon("paris");
      console.log(JSON.stringify(out));`);
    for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
      const { html, rows, openEnded, city } = r[c];
      expect(html).toContain(`<title>${area} Shows Closing Soon: Last Performances (Dec 2026)</title>`);
      expect(html).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/closing-soon/"`);
      expect(rows.length).toBeGreaterThan(5);
      // Soonest first, nothing already past, nothing beyond 90 days.
      const dates = rows.map(x => x.until);
      expect(dates).toEqual([...dates].sort());
      expect(dates[0] >= "2026-12-05").toBe(true);
      expect(dates[dates.length - 1] <= "2027-03-05").toBe(true);
      // The page links every listed show, in that order.
      const linked = [...html.matchAll(new RegExp(`<td><a href="/${c}/([a-z0-9-]+)/" translate="no">`, "g"))].map(m => m[1]);
      expect(linked).toEqual(rows.map(x => x.id));
      // Open-ended shows (no announced end) are never called closing.
      for (const id of openEnded) expect(linked).not.toContain(id);
      // Quick answers as FAQ structured data; linked from the city page; in the sitemap.
      expect(html).toContain(`Which ${area} shows are closing soon?`);
      expect(html).toContain('"@type":"FAQPage"');
      expect(city).toContain(`href="/${c}/closing-soon/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/closing-soon/</loc>`);
    }
    // Stranger Things closes 23 Dec in London (checked on 8 Dec 2026 against the show's own site and
    // ATG; the June news said 27 Dec) and 3 Jan on Broadway (checked 5 Dec 2026, PR #139). Father Christmas
    // Needs a Wee! ends 24 Dec, 19 days after the fixed "today". A show marked closed is never listed, even
    // when its last date is inside the window: Million Dollar Quartet ended 6 Dec (14 Dec 2026: this used
    // to expect it listed for "tomorrow", which stopped the show data from marking it closed).
    expect(r.london.rows).toContainEqual({ id: "stranger-things-the-first-shadow", until: "2026-12-23", days: 18 });
    expect(r["new-york"].rows).toContainEqual({ id: "stranger-things-the-first-shadow", until: "2027-01-03", days: 29 });
    expect(r.london.html).toMatch(/father-christmas-needs-a-wee\/" translate="no">Father Christmas Needs a Wee!<\/a>[\s\S]*?Thu 24 Dec 2026<\/td><td class="nw">in 3 weeks</);
    expect(r.london.rows.map(x => x.id)).not.toContain("million-dollar-quartet");
    // The Lion King's "booking until" is a sales horizon, not a closing: never listed.
    expect(r.london.rows.map(x => x.id)).not.toContain("the-lion-king");
    expect(r.none).toBeNull();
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
