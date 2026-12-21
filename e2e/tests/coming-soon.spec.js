// "Coming soon" pages (21 Dec 2026, Yuval: "shouldnt we build pages of 'coming up on West End'
// 'Coming up on Broadway'"): /london/coming-soon/ and /new-york/coming-soon/ list every show in the
// guide marked upcoming, by the month of its first performance, and link each show page. Shows with
// no exact first date ("Spring 2027") are listed under "Date not announced yet".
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

test.describe("coming-soon pages", () => {
  test("list every show not opened yet, by first performance, and are linked and in the sitemap", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderComingSoon, comingSoon, renderCity, renderClosingSoon, sitemapXml, guide } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-21T12:00:00Z");
      const out = {};
      for (const c of ["london", "new-york"]) {
        const rows = comingSoon(c, now).map(x => ({ id: x.g.id, start: x.start }));
        const expected = guide(c).filter(g => g.status === "upcoming" && !g.closed && !(g.bookingUntil && g.bookingUntil < "2026-12-21")).map(g => g.id).sort();
        const running = guide(c).filter(g => g.status !== "upcoming").map(g => g.id);
        out[c] = { html: renderComingSoon(c, { now }), rows, expected, running, city: renderCity(c), closing: renderClosingSoon(c, { now }) };
      }
      out.sitemap = sitemapXml("2026-12-21");
      out.none = renderComingSoon("paris");
      console.log(JSON.stringify(out));`);
    for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
      const { html, rows, expected, running, city, closing } = r[c];
      expect(html).toMatch(new RegExp(`<title>New ${area} Shows Coming Soon: Opening Dates 20\\d\\d(–20\\d\\d)?</title>`));
      expect(html).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/coming-soon/"`);
      // Every upcoming show, and only those.
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.map(x => x.id).sort()).toEqual(expected);
      for (const id of running) expect(rows.map(x => x.id)).not.toContain(id);
      // Dated shows first, earliest first; undated ones last.
      const dated = rows.filter(x => x.start).map(x => x.start);
      expect(dated).toEqual([...dated].sort());
      expect(rows.findIndex(x => !x.start) === -1 || rows.slice(rows.findIndex(x => !x.start)).every(x => !x.start)).toBe(true);
      // The page links every listed show, in that order.
      const linked = [...html.matchAll(new RegExp(`<td><a href="/${c}/([a-z0-9-]+)/" translate="no">`, "g"))].map(m => m[1]);
      expect(linked).toEqual(rows.map(x => x.id));
      expect(html).toContain(`What new shows are coming ${c === "london" ? "in the West End" : "on Broadway"}?`);
      expect(html).toContain('"@type":"FAQPage"');
      expect(html).toContain('"@type":"ItemList"');
      // Linked from the city page and the closing-soon page; in the sitemap.
      expect(city).toContain(`href="/${c}/coming-soon/"`);
      expect(closing).toContain(`href="/${c}/coming-soon/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/coming-soon/</loc>`);
    }
    // Each dated show sits under the heading of its first performance's month; a show with no exact
    // first day ("Spring 2027") sits under "Date not announced yet". Checked on whatever the show data
    // holds, not on named shows, so Show-Data Keeper's updates never make this test wrong.
    for (const c of ["london", "new-york"]) {
      const { html, rows } = r[c];
      for (const x of rows) {
        const at = html.indexOf(`<td><a href="/${c}/${x.id}/"`);
        const before = html.slice(0, at);
        const heading = [...before.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].pop()[1];
        if (!x.start) expect(heading, x.id).toBe("Date not announced yet");
        else if (x.start <= "2026-12-21") expect(heading, x.id).toBe("Just started");
        else expect(heading, x.id).toBe(`Opening in ${new Date(x.start + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`);
      }
    }
    expect(r.none).toBeNull();
  });

  for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
    test(`${area} coming-soon page opens and links show pages`, async ({ page }) => {
      const res = await page.goto(`/${c}/coming-soon/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`New ${area} shows coming soon`);
      const first = page.locator(`table a[href^="/${c}/"]`).first();
      await expect(first).toBeVisible();
      const href = await first.getAttribute("href");
      const show = await page.request.get(href);
      expect(show.status()).toBe(200);
    });
  }
});
