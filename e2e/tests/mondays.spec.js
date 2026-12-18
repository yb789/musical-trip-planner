// Broadway on Mondays (5 Dec 2026): /new-york/monday/. Phrase Scout's most open gap: "broadway shows
// on mondays", where Google shows one seller guide and old forum threads. Most Broadway shows are
// dark on Monday; the page lists the ones that play on the next four Mondays, with their Monday
// times, roughly when they end, and which of those Mondays they play.
//
// The first test renders the page from the site's code with a made-up schedule (local copy only:
// the page reads the stored live schedule). The second opens the real page on the site being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("Broadway on Mondays", () => {
  test("lists the shows that play on the next four Mondays, with times and which Mondays", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMondays, nextMondays, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const w = (start, end, schedule) => ({ start, end, shows: [{ name: "Wicked", venue: "Gershwin Theatre" }], schedule });
      // Week of 7 Dec: Chicago and Wicked play Monday; Hamilton only Tuesday (dark on Monday).
      const w1 = w("2026-12-07", "2026-12-13", { "2026-12-07": [["Chicago", "19:00"], ["Wicked", "19:00"]], "2026-12-08": [["Hamilton", "19:00"]] });
      // Week of 14 Dec: only Chicago on Monday.
      const w2 = w("2026-12-14", "2026-12-20", { "2026-12-14": [["Chicago", "19:00"]], "2026-12-15": [["Wicked", "19:00"]] });
      console.log(JSON.stringify({
        mondays: nextMondays(now), onMonday: nextMondays(new Date("2026-12-07T10:00:00Z")),
        page: renderMondays("new-york", [w1, w2, null, null], { now }),
        empty: renderMondays("new-york", [null, null, null, null], { now }),
        london: renderMondays("london", [w1], { now }),
        sitemap: sitemapXml("2026-12-05"), ny: renderCity("new-york"), ldn: renderCity("london")
      }));`);
    // The next four Mondays; a Monday counts itself.
    expect(r.mondays).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(r.onMonday[0]).toBe("2026-12-07");
    expect(r.page).toContain("<title>Broadway Shows on Mondays: What Plays &amp; When (Dec 2026)</title>");
    expect(r.page).toContain('<link rel="canonical" href="https://musicaltripplanner.com/new-york/monday/"');
    expect(r.page).not.toMatch(/<meta name="robots" content="noindex/);
    const table = (r.page.split('id="shows"')[1] || "").split("</table>")[0];
    // Chicago plays both listed Mondays, so it comes first; Wicked one; Hamilton (Tuesday only) never.
    expect(table).toMatch(/Chicago<\/a><\/td><td>7:00 pm \(ends about [^)]+\)<\/td><td class="nw">all 2 Mondays<\/td>/);
    expect(table).toMatch(/Wicked<\/a><\/td><td>7:00 pm \(ends about 9:45 pm\)<\/td><td class="nw">7 Dec<\/td>/);
    expect(table.indexOf("Chicago")).toBeLessThan(table.indexOf("Wicked"));
    expect(table).not.toContain("Hamilton");
    // At a glance: listed Mondays with their counts; the two later ones are not listed yet.
    expect(r.page).toMatch(/7 December<\/td><td>2 shows<\/td>/);
    expect(r.page).toMatch(/14 December<\/td><td>1 show<\/td>/);
    expect((r.page.match(/not listed yet/g) || []).length).toBe(2);
    expect(r.page).toContain("Which Broadway shows play on Mondays?");
    expect(r.page).toContain('"@type":"FAQPage"');
    // Nothing listed: says so and stays out of Google.
    expect(r.empty).toContain("aren't available right now");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    // London has had its own Monday page since 18 Dec 2026 (tested in london-days-kids.spec.js);
    // before, this test checked that there was none.
    expect(r.london).toContain("<title>West End Shows on Mondays");
    // In the sitemap; a button on both city pages.
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/new-york/monday/</loc>");
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/monday/</loc>");
    expect(r.ny).toContain('href="/new-york/monday/">On Mondays</a>');
    expect(r.ldn).toContain('href="/london/monday/">On Mondays</a>');
  });

  test("the page opens", async ({ page }) => {
    const res = await page.goto("/new-york/monday/");
    expect(res.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Broadway shows on Mondays");
  });
});
