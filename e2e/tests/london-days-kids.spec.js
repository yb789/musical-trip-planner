// Google push, batch 1 (18 Dec 2026, Yuval's yes to "a bigger Google push"):
//   /london/monday/ and /london/sunday/: Phrase Scout (15 Dec) found "west end shows on mondays /
//     on sundays" with no London page. In London most shows play Monday to Saturday and take Sunday
//     off, so the Monday page also names the shows with no Monday performance, and the Sunday page
//     lists matinees as well as evenings.
//   /london/shows-for-kids/ and /new-york/shows-for-kids/: every current show the guide marks as
//     good for families, shortest first, with this week's matinees and when they end.
//
// The first tests render the pages from the site's code with a made-up schedule (local copy only).
// The last opens the real pages on the site being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

// Week of 21 Dec 2026: Hamilton and Wicked play Monday; Matilda, SIX and The Lion King play only
// later in the week, and on Sunday (Matilda 1 pm, The Lion King 2:30 pm, SIX 3 pm).
const WEEK = `{ start: "2026-12-21", end: "2026-12-27", shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }], schedule: {
  "2026-12-21": [["Hamilton", "19:30"], ["Wicked", "19:30"]],
  "2026-12-22": [["The Lion King", "19:30"], ["Wicked", "14:30"], ["Matilda The Musical", "19:00"]],
  "2026-12-27": [["The Lion King", "14:30"], ["SIX", "15:00"], ["Matilda The Musical", "13:00"]] } }`;

test.describe("London Mondays and Sundays", () => {
  test("Monday page lists Monday shows and the ones that take Monday off", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMondays, renderSundays, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-18T10:00:00Z");
      const week = ${WEEK};
      console.log(JSON.stringify({
        monday: renderMondays("london", [week, null, null, null], { now }),
        sunday: renderSundays("london", [week, null, null, null], { now }),
        emptySunday: renderSundays("london", [null, null, null, null], { now }),
        nySunday: renderSundays("new-york", [week], { now }),
        sitemap: sitemapXml("2026-12-18"), ldn: renderCity("london"), ny: renderCity("new-york")
      }));`);
    expect(r.monday).toContain("<title>West End Shows on Mondays: What Plays &amp; When (Dec 2026)</title>");
    expect(r.monday).toContain('<link rel="canonical" href="https://musicaltripplanner.com/london/monday/"');
    expect(r.monday).not.toMatch(/<meta name="robots" content="noindex/);
    // London wording: most shows play Monday; Sunday is the day off.
    expect(r.monday).toContain("Most West End shows play on Monday: in London, Sunday is the usual day off.");
    const table = (r.monday.split('id="shows"')[1] || "").split("</table>")[0];
    expect(table).toMatch(/Hamilton<\/a><\/td><td>7:30 pm \(ends about [^)]+\)<\/td>/);
    expect(table).toContain("Wicked");
    expect(table).not.toContain("Matilda");
    // The shows that play that week but not on Monday.
    const off = (r.monday.split('id="off"')[1] || "").split("</p>")[0];
    expect(off).toContain("West End shows with no Monday performance");
    for (const t of ["Matilda The Musical", "SIX", "The Lion King"]) expect(off).toContain(`>${t}</a>`);
    expect(off).not.toContain("Hamilton");
    expect(r.monday).toContain("Which West End shows don&#39;t play on Mondays?");
    expect(r.monday).toContain('"@type":"FAQPage"');

    // Sunday: matinees count (unlike the New York Sunday-evening page).
    expect(r.sunday).toContain("<title>West End Shows on Sundays: What Plays &amp; When (Dec 2026)</title>");
    expect(r.sunday).toContain('<link rel="canonical" href="https://musicaltripplanner.com/london/sunday/"');
    const sun = (r.sunday.split('id="shows"')[1] || "").split("</table>")[0];
    expect(sun).toMatch(/Matilda The Musical<\/a><\/td><td>1:00 pm \(ends about 3:35 pm\)<\/td>/);
    expect(sun).toContain("The Lion King");
    expect(sun).toContain("SIX");
    expect(sun).not.toContain("Hamilton");
    expect(r.sunday).toContain("Are West End theatres open on Sundays?");
    expect(r.sunday).toContain("all of them in the afternoon");
    expect(r.emptySunday).toMatch(/<meta name="robots" content="noindex/);
    expect(r.nySunday).toBeNull();
    // Sitemap and city-page buttons.
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/monday/</loc>");
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/sunday/</loc>");
    expect(r.sitemap).not.toContain("/new-york/sunday/");
    expect(r.ldn).toContain('href="/london/sunday/">On Sundays</a>');
    expect(r.ny).not.toContain("/new-york/sunday/");
  });
});

test.describe("shows for kids and families", () => {
  test("lists the guide's family shows, shortest first, with matinees", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderKidsShows, guide, isPastBooking, runtimeMinutes, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = Date.parse("2026-12-18T10:00:00Z");
      const week = ${WEEK};
      const out = { sitemap: sitemapXml("2026-12-18"), none: renderKidsShows("paris") };
      for (const c of ["london", "new-york"]) out[c] = {
        page: renderKidsShows(c, { now, week: c === "london" ? week : null }),
        family: guide(c).filter(g => !g.closed && !isPastBooking(g) && g.audience === "family").map(g => g.id),
        teens: guide(c).filter(g => !g.closed && !isPastBooking(g) && g.audience === "teens").map(g => g.id),
        mins: Object.fromEntries(guide(c).map(g => [g.id, runtimeMinutes(g.runtime)])),
        city: renderCity(c)
      };
      console.log(JSON.stringify(out));`);
    expect(r.none).toBeNull();
    for (const [c, area] of [["london", "West End"], ["new-york", "Broadway"]]) {
      const { page, family, teens, mins, city } = r[c];
      expect(page).toContain(`<title>${area} Shows for Kids &amp; Families: Running Times &amp; Matinees (Dec 2026)</title>`);
      expect(page).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/shows-for-kids/"`);
      // The table: every current family show once, those with a running time shortest first.
      const table = (page.split(`${area} shows for kids and families</h2>`)[1] || "").split("</table>")[0];
      const ids = [...table.matchAll(new RegExp(`href="/${c}/([a-z0-9-]+)/"`, "g"))].map(m => m[1]);
      expect(family.length).toBeGreaterThan(5);
      expect([...ids].sort()).toEqual([...family].sort());
      const timed = ids.map(id => mins[id]).filter(Boolean);
      expect(timed).toEqual([...timed].sort((a, b) => a - b));
      // Teens-and-up shows are named separately, not in the family table.
      for (const id of teens) expect(ids).not.toContain(id);
      if (teens.length) expect(page).toContain("<h2>For teenagers</h2>");
      expect(page).toContain(`What are good ${area} shows for kids?`);
      expect(page).toContain("age guidance");
      expect(page).toContain('"@type":"FAQPage"');
      expect(city).toContain(`href="/${c}/shows-for-kids/">Shows for kids</a>`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/shows-for-kids/</loc>`);
    }
    // London with the week: matinee times with when they end (Matilda 2h 35m from 1 pm).
    expect(r.london.page).toContain("<th>Matinees this week (ends about)</th>");
    expect(r.london.page).toMatch(/\/london\/matilda-the-musical\/[^]*?<td>1:00 pm \(ends about 3:35 pm\)<\/td>/);
    expect(r.london.page).toContain("Are there West End matinees for families?");
    // New York without a schedule: no matinee column.
    expect(r["new-york"].page).not.toContain("Matinees this week");
  });
});

test.describe("new Google pages open", () => {
  for (const [url, h1] of [["/london/monday/", "West End shows on Mondays"], ["/london/sunday/", "West End shows on Sundays"],
    ["/london/shows-for-kids/", "West End shows for kids and families"], ["/new-york/shows-for-kids/", "Broadway shows for kids and families"]]) {
    test(url, async ({ page }) => {
      const res = await page.goto(url);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    });
  }
});
