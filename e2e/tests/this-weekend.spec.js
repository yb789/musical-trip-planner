// "This weekend" pages (15 Dec 2026): /london/this-weekend/ and /new-york/this-weekend/. Phrase
// Scout's 15 Dec gap: people search "west end shows this weekend", "broadway shows this saturday",
// and no big site has a page for it. Every show on the coming Saturday and Sunday, matinees and
// evenings apart, with finish times and ticket buttons (the holiday day pages' tables).
//
// The first tests render the pages from the site's code with a made-up schedule (local copy only:
// the pages read the stored live schedule). The last opens the real pages on the site being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const section = (html, id) => (html.split(`id="${id}"`)[1] || "").split("<h2")[0];

test.describe("This weekend pages", () => {
  test("pick the coming Saturday and Sunday, or only today on a Sunday", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { weekendDates } from "./lib/site-pages.js";
      console.log(JSON.stringify(["2026-12-15", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-28"].map(d => weekendDates(new Date(d + "T10:00:00Z")))));`);
    expect(r).toEqual([["2026-12-19", "2026-12-20"], ["2026-12-19", "2026-12-20"], ["2026-12-19", "2026-12-20"], ["2026-12-20"], ["2026-12-26", "2026-12-27"], ["2027-01-02", "2027-01-03"]]);
  });

  test("list every show on Saturday and Sunday, matinees and evenings, with finish times and sellers", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderThisWeekend, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-15T10:00:00Z");
      const data = { start: "2026-12-14", end: "2026-12-20", refreshedAt: "2026-12-15T03:00:00Z",
        shows: [{ name: "Wicked", venue: "Gershwin Theatre" }],
        schedule: { "2026-12-15": [["Hamilton", "19:00"]],
          "2026-12-19": [["Wicked", "19:00"], ["Wicked", "14:00"], ["Chicago", "20:00"]],
          "2026-12-20": [["Wicked", "14:00"], ["Chicago", "14:30"]] } };
      const spShows = [{ name: "Wicked", href: "https://seatplan.com/new-york/wicked-tickets/" }];
      console.log(JSON.stringify({
        page: renderThisWeekend("new-york", data, { now, spShows }),
        empty: renderThisWeekend("new-york", null, { now }),
        nothing: renderThisWeekend("new-york", { ...data, schedule: {} }, { now }),
        sunday: renderThisWeekend("new-york", data, { now: new Date("2026-12-20T09:00:00Z") }),
        nowhere: renderThisWeekend("paris", data, { now }),
        sitemap: sitemapXml("2026-12-15"), ny: renderCity("new-york"), ldn: renderCity("london")
      }));`);
    const p = r.page;
    expect(p).toContain("<title>Broadway Shows This Weekend (19–20 Dec 2026): Times &amp; Tickets</title>");
    expect(p).toContain('<link rel="canonical" href="https://musicaltripplanner.com/new-york/this-weekend/"');
    expect(p).not.toMatch(/<meta name="robots" content="noindex/);
    expect(p).toContain("Saturday 19 and Sunday 20 December · 2 shows");
    // Saturday: one matinee (Wicked) and two evening shows, in start order, with Wicked's finish time.
    const sat = section(p, "saturday");
    expect(sat).toContain("Saturday 19 December: 2 shows");
    expect(sat).toMatch(/Saturday matinees[\s\S]*Wicked[\s\S]*2:00 pm[\s\S]*4:45 pm[\s\S]*Saturday evening[\s\S]*Wicked[\s\S]*7:00 pm[\s\S]*9:45 pm[\s\S]*Chicago[\s\S]*8:00 pm/);
    // Sunday: matinees only, said plainly; the Tuesday show is not on the page.
    const sun = section(p, "sunday");
    expect(sun).toMatch(/Sunday matinees[\s\S]*Wicked[\s\S]*2:00 pm[\s\S]*Chicago[\s\S]*2:30 pm/);
    expect(sun).toContain("No evening performances are listed on Sunday.");
    expect(p).not.toContain("Hamilton");
    expect(p).toContain("Saturday 19 December: 2 shows, 1 matinee and 2 evening performances, from 2:00 pm");
    // Ticket buttons through /go, tagged weekend-<show>; Ticketmaster filled in by the page.
    const sp = [...p.matchAll(/<a class="chip sp" href="([^"]+)"/g)].map(m => new URL(m[1].replace(/&amp;/g, "&"), "https://musicaltripplanner.com"));
    expect(sp.length).toBe(3);
    expect(sp.every(u => u.pathname === "/go" && u.searchParams.get("subId1") === "weekend-wicked")).toBe(true);
    expect(sp.map(u => u.searchParams.get("u"))).toContain("https://seatplan.com/new-york/wicked-tickets/tickets/19-dec-2026/7-00pm/");
    expect((p.match(/<a class="chip tm" hidden data-tm=/g) || []).length).toBe(5);
    expect(p).toContain("/api/tm-link?city=");
    // Quick answers, links to the matinees, two-shows and Sunday-evening pages.
    expect(p).toContain("Which Broadway shows are on this weekend?");
    expect(p).toContain("Are there Broadway shows on Sunday evening?");
    expect(p).toContain('"@type":"FAQPage"');
    expect(p).toContain('href="/new-york/matinees/"');
    expect(p).toContain('href="/new-york/two-shows-one-day/"');
    expect(p).toContain('href="/new-york/sunday-evening/"');
    // No listings, or nothing on: says so and stays out of Google.
    expect(r.empty).toContain("aren't available right now");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    expect(r.nothing).toContain("No Broadway shows are listed on Saturday 19 December.");
    expect(r.nothing).toMatch(/<meta name="robots" content="noindex/);
    // On a Sunday: that Sunday only.
    expect(r.sunday).toContain("<title>Broadway Shows This Weekend (20 Dec 2026): Times &amp; Tickets</title>");
    expect(r.sunday).not.toContain('id="saturday"');
    expect(r.nowhere).toBeNull();
    // In the sitemap, and a button on both city pages.
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/this-weekend/</loc>");
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/new-york/this-weekend/</loc>");
    expect(r.ny).toContain('href="/new-york/this-weekend/">This weekend</a>');
    expect(r.ldn).toContain('href="/london/this-weekend/">This weekend</a>');
  });

  test("a holiday weekend links its day page (London, Boxing Day on a Saturday)", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const html = inSite(`import { renderThisWeekend } from "./lib/site-pages.js";
      const data = { start: "2026-12-21", end: "2026-12-27", shows: [],
        schedule: { "2026-12-26": [["Wicked", "14:30"], ["Wicked", "19:30"]], "2026-12-27": [["Les Misérables", "14:30"]] } };
      console.log(JSON.stringify(renderThisWeekend("london", data, { now: new Date("2026-12-22T10:00:00Z") })));`);
    expect(html).toContain("<title>West End Shows This Weekend (26–27 Dec 2026): Times &amp; Tickets</title>");
    expect(section(html, "saturday")).toContain("Saturday 26 December · Boxing Day: 1 show");
    expect(html).toContain('href="/london/boxing-day/">More about Boxing Day');
    expect(html).toContain("A holiday weekend");
    // London: London Theatre Direct comes first among the sellers.
    expect(html).toMatch(/<span class="sellers"><a class="chip ltd" href="\/go\?u=[^"]+subId1=weekend-wicked"/);
  });

  test("the pages open", async ({ page }) => {
    for (const [city, h1] of [["london", "West End shows this weekend"], ["new-york", "Broadway shows this weekend"]]) {
      const res = await page.goto(`/${city}/this-weekend/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    }
  });
});
