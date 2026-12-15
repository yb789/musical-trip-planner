// "This weekend" pages (15 Dec 2026): /london/this-weekend/ and /new-york/this-weekend/. Phrase Scout's
// 15 Dec report: people search "west end shows this weekend", "broadway shows this saturday", and no big
// site has a dedicated London page. Every show playing the coming Saturday and Sunday (by the city's own
// clock), matinee and evening, with finish times and ticket buttons, from the rolling 7-day schedule.
//
// The first tests render the page from the site's code with a made-up schedule (local copy only: the
// page reads the stored live schedule). The shows are taken from the guide when the test runs, not
// named here, so a show closing never breaks the test. The last test opens the real pages.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("This weekend pages", () => {
  test("the coming Saturday and Sunday, by the city's own clock", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { weekendDates } from "./lib/site-pages.js";
      console.log(JSON.stringify({
        tuesday: weekendDates("london", new Date("2026-12-15T10:00:00Z")),
        friday: weekendDates("london", new Date("2026-12-18T22:00:00Z")),
        saturday: weekendDates("london", new Date("2026-12-19T09:00:00Z")),
        sunday: weekendDates("london", new Date("2026-12-20T09:00:00Z")),
        // 10 pm Saturday in New York is already Sunday by UTC: still this Saturday there.
        nyLateSaturday: weekendDates("new-york", new Date("2026-12-20T03:00:00Z")),
        // Just after midnight on Sunday in London (UTC in winter): Sunday only.
        londonSundayEarly: weekendDates("london", new Date("2026-12-20T00:30:00Z"))
      }));`);
    expect(r.tuesday).toEqual(["2026-12-19", "2026-12-20"]);
    expect(r.friday).toEqual(["2026-12-19", "2026-12-20"]);
    expect(r.saturday).toEqual(["2026-12-19", "2026-12-20"]);
    expect(r.sunday).toEqual(["2026-12-20"]);
    expect(r.nyLateSaturday).toEqual(["2026-12-19", "2026-12-20"]);
    expect(r.londonSundayEarly).toEqual(["2026-12-20"]);
  });

  test("lists every show on Saturday and Sunday with times, finish times and ticket buttons", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderWeekend, guide, runtimeMinutes, kindOf, sitemapXml, renderCity, renderMatinees, renderMondays } from "./lib/site-pages.js";
      const now = new Date("2026-12-15T10:00:00Z");
      // Three current London musicals with a running time and a London Theatre Direct page, from the guide.
      const [a, b, c] = guide("london").filter(g => !g.closed && g.ltd && g.parts !== 2 && kindOf(g) === "musical" && runtimeMinutes(g.runtime) && g.status !== "upcoming");
      const data = { start: "2026-12-15", end: "2026-12-21", refreshedAt: "2026-12-15T03:00:00Z", shows: [],
        schedule: {
          "2026-12-18": [[a.title, "19:30"]],                       // Friday: not on the page
          "2026-12-19": [[a.title, "19:30"], [b.title, "14:30"], [a.title, "14:30"], [c.title, "19:00"], [a.title, "14:30"]],
          "2026-12-20": [[a.title, "15:00"]],
          "2026-12-21": [[b.title, "19:30"]]                        // Monday: not on the page
        } };
      const spShows = [{ name: a.title, href: "https://seatplan.com/london/x-tickets/" }];
      const page = renderWeekend("london", data, { now, spShows });
      console.log(JSON.stringify({
        a: { id: a.id, title: a.title, mins: runtimeMinutes(a.runtime) }, b: { id: b.id, title: b.title }, c: { id: c.id, title: c.title },
        page,
        // Saturday evening in New York, after the stored copy has moved on to Sunday (UTC): Sunday only.
        lateSat: renderWeekend("new-york", { ...data, start: "2026-12-20", schedule: { "2026-12-20": [] } }, { now: new Date("2026-12-20T03:00:00Z") }),
        empty: renderWeekend("london", null, { now }),
        noShows: renderWeekend("london", { ...data, schedule: {} }, { now }),
        unknown: renderWeekend("paris", data, { now }),
        sitemap: sitemapXml("2026-12-15"), ldn: renderCity("london"), ny: renderCity("new-york"),
        matinees: renderMatinees("london", data), monday: renderMondays("new-york", [null], { now })
      }));`);
    const { a, b, c, page } = r;
    const esc = s => s.replace(/&/g, "&amp;").replace(/'/g, "&#39;");
    expect(page).toContain("<title>West End Shows This Weekend (19–20 Dec): Times &amp; Tickets</title>");
    expect(page).toContain('<link rel="canonical" href="https://musicaltripplanner.com/london/this-weekend/"');
    expect(page).not.toMatch(/<meta name="robots" content="noindex/);
    expect(page).toContain("<h1>West End shows this weekend</h1>");
    expect(page).toContain("Saturday 19 and Sunday 20 December · 3 shows");
    // Saturday: matinees then evening, each sorted by time; the repeated listing counts once.
    const sat = page.split('id="saturday"')[1].split('id="sunday"')[0];
    expect(sat).toContain("Saturday 19 December: 3 shows");
    expect(sat).toContain("2 matinees and 2 evening performances (one show plays twice)");
    const satMat = sat.split('id="saturday-matinees"')[1].split('id="saturday-evening"')[0];
    const satEve = sat.split('id="saturday-evening"')[1];
    expect(satMat).toContain(`>${esc(a.title)}</a>`);
    expect(satMat).toContain(`>${esc(b.title)}</a>`);
    expect(satMat).not.toContain(`>${esc(c.title)}</a>`);
    expect((satMat.match(/<tr><td>/g) || []).length).toBe(2);
    expect(satEve.indexOf(`>${esc(c.title)}</a>`)).toBeLessThan(satEve.indexOf(`>${esc(a.title)}</a>`)); // 7:00 pm before 7:30 pm
    // Finish time = start + the guide's running time.
    const end = m => { const t = 19 * 60 + 30 + m; return `${((Math.floor(t / 60) + 11) % 12) + 1}:${String(t % 60).padStart(2, "0")} ${Math.floor(t / 60) % 24 >= 12 ? "pm" : "am"}`; };
    expect(satEve).toMatch(new RegExp(`/london/${a.id}/"[^]*?<td class="nw">7:30 pm</td><td class="nw">${end(a.mins)}</td>`));
    // Sunday: one matinee, no evening, said plainly.
    const sun = page.split('id="sunday"')[1];
    expect(sun).toContain("Sunday 20 December: 1 show");
    expect(sun).toContain("No evening performances are listed on Sunday.");
    // Friday and Monday performances are not on the page.
    expect(page).not.toContain("18 December");
    expect(page).not.toContain("21 December");
    // Ticket buttons go through /go tagged weekend-<show>: LTD and SeatPlan for the exact performance;
    // Ticketmaster hidden until /api/tm-link (src=weekend) fills it in.
    expect(page).toContain(`subId1=weekend-${a.id}"`);
    expect(page).toContain("seatplan.com%2Flondon%2Fx-tickets%2F");
    expect(page).not.toMatch(/subId1=holiday-/);
    expect(page).toMatch(new RegExp(`<a class="chip tm" hidden data-tm="[^"]+" data-date="2026-12-19" data-time="19:30"`));
    expect(page).toContain("/api/tm-link?city=london&src=weekend&date='");
    // Facts, quick answers and Google's FAQ data.
    expect(page).toContain("Fewer shows play on Sunday (1) than on Saturday (3)");
    expect(page).toContain("Which West End shows are on this weekend?");
    expect(page).toContain("What West End shows are on this Saturday?");
    expect(page).toContain("What West End shows are on this Sunday?");
    expect(page).toContain("Are there West End matinees this weekend?");
    expect(page).toContain('"@type":"FAQPage"');
    expect(page).toContain('"name":"This weekend"');
    // Late Saturday in New York with the listings already on Sunday: the page covers Sunday only.
    expect(r.lateSat).toContain("<title>Broadway Shows This Weekend (20 Dec): Times &amp; Tickets</title>");
    expect(r.lateSat).toContain("No Broadway shows are listed for Sunday 20 December.");
    expect(r.lateSat).toMatch(/<meta name="robots" content="noindex/);
    // No listings, or no shows: says so and stays out of Google. Unknown city: no page.
    expect(r.empty).toContain("listings aren't available right now");
    expect(r.empty).toMatch(/<meta name="robots" content="noindex/);
    expect(r.noShows).toMatch(/<meta name="robots" content="noindex/);
    expect(r.unknown).toBeNull();
    // In the sitemap and linked from the city, matinee and weekday pages.
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/london/this-weekend/</loc>");
    expect(r.sitemap).toContain("<loc>https://musicaltripplanner.com/new-york/this-weekend/</loc>");
    expect(r.ldn).toContain('href="/london/this-weekend/">This weekend</a>');
    expect(r.ny).toContain('href="/new-york/this-weekend/">This weekend</a>');
    expect(r.matinees).toContain('href="/london/this-weekend/">West End shows this weekend</a>');
    expect(r.monday).toContain('href="/new-york/this-weekend/">This weekend</a>');
  });

  for (const [city, h1] of [["london", "West End shows this weekend"], ["new-york", "Broadway shows this weekend"]]) {
    test(`the ${city} page opens`, async ({ page }) => {
      const res = await page.goto(`/${city}/this-weekend/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://musicaltripplanner.com/${city}/this-weekend/`);
      // Every ticket button on screen goes through /go; Ticketmaster ones without a link stay hidden.
      for (const href of await page.locator("a.chip:visible").evaluateAll(l => l.map(a => a.getAttribute("href")))) expect(href).toMatch(/^\/go\?u=/);
    });
  }
});
