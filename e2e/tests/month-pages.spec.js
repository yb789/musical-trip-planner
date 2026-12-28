// Month pages (18 Dec 2026, Google push batch 2): /<city>/<month>-<year>/ for the next two months,
// e.g. /new-york/january-2027/. People search "broadway shows january 2027" and "west end shows
// january 2027" (Phrase Scout, 15 Dec). Each page lists, from the guide's own dates, the shows that
// close during the month, the ones that open, and everything playing all month, plus the winter
// ticket sale (NYC Broadway Week, Official London Theatre New Year Sale) in January and February, with
// its dates in the winter they were announced for and without dates in any other.
//
// The first tests use the site's code (local copy only). The last opens the real pages.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

test.describe("month pages", () => {
  test("first dates are read from the guide's date text", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { firstDate, monthPageMonths } from "./lib/site-pages.js";
      console.log(JSON.stringify({
        a: firstDate({ dates: "19 Jan – 24 Apr 2027" }), b: firstDate({ dates: "From 28 Jan 2027, booking until 17 Apr 2027" }),
        c: firstDate({ dates: "Previews from 27 Feb 2027" }), d: firstDate({ dates: "Spring 2027" }),
        e: firstDate({ dates: "18 Dec 2026 – 23 Jan 2027" }), f: firstDate({ dates: "12 Feb", bookingUntil: "2027-05-16" }),
        dec: monthPageMonths(new Date("2026-12-18T10:00:00Z")), nov: monthPageMonths(new Date("2027-11-05T10:00:00Z"))
      }));`);
    expect([r.a, r.b, r.c, r.d, r.e, r.f]).toEqual(["2027-01-19", "2027-01-28", "2027-02-27", "", "2026-12-18", "2027-02-12"]);
    expect(r.dec.map(m => m.slug)).toEqual(["january-2027", "february-2027"]);
    expect(r.nov.map(m => m.slug)).toEqual(["december-2027", "january-2028"]);
  });

  test("January lists closings, openings and the whole month from the guide", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMonthPage, guide, firstDate, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-18T10:00:00Z");
      const out = { sitemap: sitemapXml("2026-12-18"), march: renderMonthPage("london", "march-2027", { now }), bad: renderMonthPage("london", "smarch-2027", { now }) };
      for (const c of ["london", "new-york"]) {
        const live = guide(c).filter(g => !g.closed);
        out[c] = { page: renderMonthPage(c, "january-2027", { now }), feb: renderMonthPage(c, "february-2027", { now }), city: renderCity(c),
          closing: live.filter(g => g.limitedRun && g.bookingUntil >= "2027-01-01" && g.bookingUntil <= "2027-01-31" && !(g.status === "upcoming" && firstDate(g) > "2027-01-31")).map(g => g.id),
          opening: live.filter(g => g.status === "upcoming" && firstDate(g) >= "2027-01-01" && firstDate(g) <= "2027-01-31").map(g => g.id) };
      }
      console.log(JSON.stringify(out));`);
    for (const [c, area, sale] of [["london", "West End", "Official London Theatre New Year Sale"], ["new-york", "Broadway", "NYC Broadway Week"]]) {
      const { page, feb, city, closing, opening } = r[c];
      expect(page).toContain(`<title>${area} Shows in January 2027: What&#39;s On, Closing &amp; Opening</title>`);
      expect(page).toContain(`<link rel="canonical" href="https://musicaltripplanner.com/${c}/january-2027/"`);
      expect(page).not.toMatch(/<meta name="robots" content="noindex/);
      const section = id => (page.split(`id="${id}"`)[1] || "").split("<h2")[0];
      const ids = html => [...html.matchAll(new RegExp(`href="/${c}/([a-z0-9-]+)/"`, "g"))].map(m => m[1]);
      expect(closing.length).toBeGreaterThan(3);
      expect([...ids(section("closing"))].sort()).toEqual([...closing].sort());
      expect([...ids(section("opening"))].sort()).toEqual([...opening].sort());
      // A show is in one list only.
      const whole = ids(section("all-month"));
      expect(whole.length).toBeGreaterThan(15);
      for (const id of [...closing, ...opening]) expect(whole).not.toContain(id);
      // The winter sale is named near the top and in its own section.
      expect(page).toContain(`Cheaper tickets: <a href="#tickets">${sale}</a>`);
      expect(section("tickets")).toContain(sale);
      expect(page).toContain('"@type":"FAQPage"');
      expect(feb).toContain(`${area} shows in February 2027`);
      expect(page).toContain(`href="/${c}/february-2027/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/january-2027/</loc>`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/february-2027/</loc>`);
    }
    expect(r.london.opening.length + r["new-york"].opening.length).toBeGreaterThan(0);
    // Only the next two months, and only real month names.
    expect(r.march).toBeNull();
    expect(r.bad).toBeNull();
    expect(r.sitemap).not.toContain("/march-2027/");
  });

  // 28 Dec 2026: the two sales' 2027 dates, from https://www.nyctourism.com/broadway-week/ and
  // https://officiallondontheatre.com/sale/. They belong to that winter only.
  test("the winter sale has its 2027 dates in 2027 only", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { winterSale, renderMonthPage } from "./lib/site-pages.js";
      const now = new Date("2026-12-28T10:00:00Z"), later = new Date("2027-12-28T10:00:00Z");
      const both = (slug, at) => ({ ny: renderMonthPage("new-york", slug, { now: at }), london: renderMonthPage("london", slug, { now: at }) });
      console.log(JSON.stringify({ jan: both("january-2027", now), feb: both("february-2027", now), next: both("january-2028", later),
        march: winterSale("london", { month: 3, year: 2027 }) }));`);
    for (const p of [r.jan, r.feb]) {
      expect(p.ny).toContain("from Tuesday 19 January to Thursday 11 February 2027");
      expect(p.ny).toContain("Wednesday 6 January at 10 am New York time");
      expect(p.ny).toContain('href="https://www.nyctourism.com/broadway-week/"');
      expect(p.london).toContain("starts on Tuesday 5 January 2027 at 10 am");
      expect(p.london).toContain('href="https://officiallondontheatre.com/sale/"');
    }
    // The weekdays in the text are the real ones.
    for (const [d, day] of [["2027-01-19", 2], ["2027-02-11", 4], ["2027-01-06", 3], ["2027-01-05", 2]]) expect(new Date(d + "T12:00:00Z").getUTCDay()).toBe(day);
    for (const page of [r.next.ny, r.next.london]) {
      expect(page).toContain("dates and shows are announced on its official page");
      expect(page).not.toContain("2027 at 10 am");
      expect(page).not.toContain("11 February 2027");
      expect(page).not.toContain("Cheaper tickets: <a");
    }
    expect(r.march).toBeNull();
  });

  for (const [url, h1] of [["/new-york/january-2027/", "Broadway shows in January 2027"], ["/london/january-2027/", "West End shows in January 2027"]]) {
    test(`${url} opens while January 2027 is one of the next two months`, async ({ page }) => {
      test.skip(Date.now() >= Date.parse("2026-12-31T23:00:00Z"), "January 2027 is no longer one of the next two months");
      const res = await page.goto(url);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    });
  }
});
