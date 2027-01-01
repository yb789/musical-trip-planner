// The page list for Google (/sitemap.xml) says when each page last changed (8 Dec 2026).
// Before, every page carried the day of the last deploy, so all 146 pages always said "changed
// today" and Google could not tell a new or changed page from the rest. Now:
//   - a show page carries the date in its own data: the later of "changed" (the day its data
//     last changed) and the date in "review" (the day it was added or checked);
//   - a guide carries its "updated" date;
//   - pages whose content really changes every day (city lists, matinees, closing soon, the
//     holiday pages) carry the day of the build;
//   - pages with no real date of their own carry none, which is better than a made-up one.
//
// The first test checks the site's code with today's date in Israel (local copy only). The second reads the
// page list of whichever site is being tested.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL, apiGet } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const SITE = "https://musicaltripplanner.com";

// { "/london/hamilton/": "2026-10-16" | "" } from the page list's text.
function lastmods(xml) {
  const out = {};
  for (const m of xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]*)<\/lastmod>)?/g)) out[m[1].replace(SITE, "")] = m[2] || "";
  return out;
}

test.describe("page list for Google (sitemap)", () => {
  test("each page carries its own last-changed date", () => {
    test.skip(!LOCAL, CODE_ONLY);
    // The build day is today's date in Israel, where the show data is dated (agents write "review"
    // and "changed" in Israel time). A fixed day here used to break every later show-data change:
    // the code caps each page's date at the build day, so a show reviewed after it failed (21 Dec 2026).
    const TODAY = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
    const r = inSite(`import { sitemapXml, guide, CITIES } from "./lib/site-pages.js";
      import { GUIDES } from "./lib/guides-content.js";
      const shows = [];
      for (const c of Object.keys(CITIES)) for (const g of guide(c)) shows.push({ loc: "/" + c + "/" + g.id + "/", review: g.review || "", changed: g.changed || "" });
      console.log(JSON.stringify({ xml: sitemapXml("${TODAY}"), early: sitemapXml("2026-10-01"), shows, guides: GUIDES.map(g => ({ loc: "/guides/" + g.slug + "/", updated: g.updated })) }));`);
    const mods = lastmods(r.xml);
    expect(Object.keys(mods).length).toBeGreaterThan(100);

    // Show pages: the date in the show's own data.
    expect(r.shows.length).toBeGreaterThan(100);
    for (const s of r.shows) {
      const reviewed = (s.review.match(/\d{4}-\d{2}-\d{2}/) || [""])[0];
      expect(reviewed, `${s.loc} has a date in its "review" field`).not.toBe("");
      if (s.changed) expect(s.changed, `${s.loc} "changed" is a day`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(mods[s.loc], s.loc).toBe(s.changed > reviewed ? s.changed : reviewed);
    }
    // A show whose data changed after its review carries the day of the change (8 Dec 2026: the
    // last performance of Stranger Things in London was corrected that day).
    expect(mods["/london/stranger-things-the-first-shadow/"] >= "2026-12-08").toBe(true);
    // They are not all the same day, and none says the build day unless its data does.
    expect(new Set(r.shows.map(s => mods[s.loc])).size).toBeGreaterThan(3);

    // Guides: their "updated" date.
    for (const g of r.guides) expect(mods[g.loc], g.loc).toBe(g.updated);

    // Pages that change every day carry the build day.
    for (const loc of ["/london/", "/new-york/", "/london/matinees/", "/new-york/matinees/", "/london/closing-soon/", "/new-york/closing-soon/", "/new-york/monday/", "/new-york/sunday-evening/", "/london/this-week/", "/new-york/this-week/", "/london/this-weekend/", "/new-york/this-weekend/"]) expect(mods[loc], loc).toBe(TODAY);

    // Pages with no real date of their own carry none.
    for (const loc of ["/about/", "/privacy/", "/terms/"]) expect(mods[loc], loc).toBe("");

    // No page claims a date later than the build day, whatever its data says.
    for (const [loc, d] of Object.entries(mods)) expect(d <= TODAY, `${loc} ${d}`).toBe(true);
    for (const [loc, d] of Object.entries(lastmods(r.early))) expect(d <= "2026-10-01", `${loc} ${d}`).toBe(true);

    // Still a valid list: every entry has an address, and every date that is there is a real day.
    expect(r.xml).not.toContain("<lastmod></lastmod>");
    expect(r.xml).not.toContain("undefined");
    for (const d of Object.values(mods)) if (d) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("the live page list does not give every page the same date", async ({ request }) => {
    const res = await apiGet(request, "/sitemap.xml");
    expect(res.status()).toBe(200);
    const mods = lastmods(await res.text());
    const showDates = Object.entries(mods).filter(([loc]) => /^\/(london|new-york)\/[a-z0-9-]+\/$/.test(loc)).map(([, d]) => d).filter(Boolean);
    expect(showDates.length).toBeGreaterThan(80);
    expect(new Set(showDates).size).toBeGreaterThan(3);
  });
});
