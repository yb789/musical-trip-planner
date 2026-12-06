// Broadway on Sunday evening (6 Dec 2026): /new-york/sunday-evening/. Many Broadway shows end their
// week with a Sunday matinee and have no Sunday evening performance, so visitors look for the ones that
// play on Sunday night. The page lists the shows that play on the next four Sunday evenings (from 5 pm),
// with their times, roughly when they end, and which of those Sundays they play. It is built by the
// same code as the Monday page (renderWeekdayPage in lib/site-pages.js).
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

test.describe("Broadway on Sunday evening", () => {
  test("lists the shows that play on the next four Sunday evenings, with times and which Sundays", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderSundayEvenings, nextSundays, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-05T10:00:00Z");
      const w = (start, end, schedule) => ({ start, end, shows: [{ name: "Wicked", venue: "Gershwin Theatre" }], schedule });
      // Week ending Sunday 6 Dec: Chicago and Wicked play Sunday evening; Hamilton only a Sunday matinee.
      const w1 = w("2026-11-30", "2026-12-06", { "2026-12-06": [["Chicago", "19:00"], ["Wicked", "18:30"], ["Hamilton", "15:00"], ["Wicked", "14:00"]], "2026-12-05": [["Hamilton", "20:00"]] });
      // Week ending Sunday 13 Dec: only Chicago in the evening.
      const w2 = w("2026-12-07", "2026-12-13", { "2026-12-13": [["Chicago", "19:00"], ["Wicked", "14:00"]] });
      console.log(JSON.stringify({
        sundays: nextSundays(now), onSunday: nextSundays(new Date("2026-12-06T10:00:00Z")),
        page: renderSundayEvenings("new-york", [w1, w2, null, null], { now }),
        empty: renderSundayEvenings("new-york", [null, null, null, null], { now }),
        matineesOnly: renderSundayEvenings("new-york", [w("2026-11-30", "2026-12-06", { "2026-12-06": [["Hamilton", "15:00"]] }), null, null, null], { now }),
        london: renderSundayEvenings("london", [w1], { now }),
        sitemap: sitemapXml("2026-12-05"), ny: renderCity("new-york"), ldn: renderCity("london")
      }));`);
    // The next four Sundays; a Sunday counts itself.
    expect(r.sundays).toEqual(["2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27"]);
    expect(r.onSunday[0]).toBe("2026-12-06");
    expect(r.page).toContain("<title>Broadway Shows on Sunday Evening: What Plays &amp; When (Dec 2026)</title>");
    expect(r.page).toContain('<link rel="canonical" href="https://musicaltripplanner.com/new-york/sunday-evening/"');
    expect(r.page).not.toMatch(/<meta name="robots" content="noindex/);
    const table = (r.page.split('id="shows"')[1] || "").split("</table>")[0];
    expect(table).toContain("<th>Sunday evening times</th>");
    // Chicago plays both listed Sunday evenings, so it comes first; Wicked one (its matinee isn't listed);
    // Hamilton (a Sunday matinee only, and a Saturday evening) never.
    expect(table).toMatch(/Chicago<\/a><\/td><td>7:00 pm \(ends about [^)]+\)<\/td><td class="nw">all 2 Sunday evenings<\/td>/);
    expect(table).toMatch(/Wicked<\/a><\/td><td>6:30 pm \(ends about 9:15 pm\)<\/td><td class="nw">6 Dec<\/td>/);
    expect(table.indexOf("Chicago")).toBeLessThan(table.indexOf("Wicked"));
    expect(table).not.toContain("Hamilton");
    expect(table).not.toContain("2:00 pm");
    // At a glance: listed Sundays with their evening counts; the two later ones are not listed yet.
    expect(r.page).toContain("<th>Sunday</th><th>Evening shows</th></tr>");
    expect(r.page).toMatch(/6 December<\/td><td>2 shows<\/td><\/tr>/);
    expect(r.page).toMatch(/13 December<\/td><td>1 show<\/td><\/tr>/);
    expect((r.page.match(/<td colspan="1" class="muted">not listed yet<\/td>/g) || []).length).toBe(2);
    expect(r.page).toContain("Which Broadway shows play on Sunday evening?");
    expect(r.page).toContain("Are there Broadway shows on Sunday night?");
    expect(r.page).toContain('"@type":"FAQPage"');
    // Only matinees listed: no table, and the page stays out of Google.
    expect(r.matineesOnly).toMatch(/6 December<\/td><td><b>No shows<\/b><\/td><\/tr>/);
    expect(r.matineesOnly).toMatch(/<meta name="robots" content="noindex/);
    // Nothing listed: says so and stays out of Google. London has no Sunday evening page.
    expect(r.empty).toContain("aren't available right now");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    expect(r.london).toBeNull();
    // In the sitemap; a button on the New York page only.
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/new-york/sunday-evening/</loc>");
    expect(r.sitemap).not.toContain("/london/sunday-evening/");
    expect(r.ny).toContain('href="/new-york/sunday-evening/">Sunday evening</a>');
    expect(r.ldn).not.toContain("/london/sunday-evening/");
  });

  test("the page opens", async ({ page }) => {
    const res = await page.goto("/new-york/sunday-evening/");
    expect(res.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Broadway shows on Sunday evening");
  });
});
