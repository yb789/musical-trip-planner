// Month pages (18 Dec 2026, Google push batch 2): /<city>/<month>-<year>/ for this month and the next two,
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
        dec: monthPageMonths(new Date("2026-12-18T10:00:00Z")), nov: monthPageMonths(new Date("2027-11-05T10:00:00Z")),
        days: ["2027-01-01T00:00:00Z", "2027-01-15T10:00:00Z", "2027-01-31T23:00:00Z", "2027-02-01T00:00:00Z"].map(d => monthPageMonths(new Date(d)).map(m => m.slug))
      }));`);
    expect([r.a, r.b, r.c, r.d, r.e, r.f]).toEqual(["2027-01-19", "2027-01-28", "2027-02-27", "", "2026-12-18", "2027-02-12"]);
    expect(r.dec.map(m => m.slug)).toEqual(["december-2026", "january-2027", "february-2027"]);
    expect(r.nov.map(m => m.slug)).toEqual(["november-2027", "december-2027", "january-2028"]);
    // A month keeps its page from its first day to its last (1 Jan 2027: the January pages had gone).
    const jan = ["january-2027", "february-2027", "march-2027"];
    expect(r.days).toEqual([jan, jan, jan, ["february-2027", "march-2027", "april-2027"]]);
  });

  test("January lists closings, openings and the whole month from the guide", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMonthPage, guide, firstDate, sitemapXml, renderCity } from "./lib/site-pages.js";
      const now = new Date("2026-12-18T10:00:00Z");
      // Four made-up closings and one opening beside the guide's own: as January's shows are marked closed
      // in the show data the real lists run empty, and that must not fail this test.
      for (const c of ["london", "new-york"]) guide(c).push(
        ...[1, 2, 3, 4].map(n => ({ id: "test-closing-" + n, title: "Test Closing " + n, status: "running", limitedRun: true, dates: "Closes 2" + n + " Jan 2027", bookingUntil: "2027-01-2" + n })),
        { id: "test-opening", title: "Test Opening", status: "upcoming", limitedRun: true, dates: "20 Jan – 24 Apr 2027", bookingUntil: "2027-04-24" });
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
    for (const c of ["london", "new-york"]) expect(r[c].opening).toContain("test-opening");
    // Only this month and the next two, and only real month names.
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

  // 1 Jan 2027: both January pages answered "not found" from the first day of January.
  test("a month's page stays through the month and drops what has passed", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { guide, renderMonthPage, renderCity, sitemapXml } from "./lib/site-pages.js";
      const at = d => new Date(d + "T12:00:00Z");
      // Made-up shows, so the test does not depend on what the guide holds.
      for (const c of ["london", "new-york"]) guide(c).splice(0, Infinity,
        { id: "ends-early", title: "Ends Early", status: "running", limitedRun: true, dates: "Closes 3 Jan 2027", bookingUntil: "2027-01-03" },
        { id: "ends-late", title: "Ends Late", status: "running", limitedRun: true, dates: "Closes 23 Jan 2027", bookingUntil: "2027-01-23" },
        { id: "starts", title: "Starts", status: "running", limitedRun: true, dates: "12 Jan – 24 Apr 2027", bookingUntil: "2027-04-24" },
        { id: "stays", title: "Stays", status: "running", dates: "Booking until 9 Jan 2028", bookingUntil: "2028-01-09" });
      const out = {};
      for (const c of ["london", "new-york"]) {
        const on = d => renderMonthPage(c, "january-2027", { now: at(d) });
        out[c] = { first: on("2027-01-01"), lastDay: on("2027-01-03"), mid: on("2027-01-15"), end: on("2027-01-31"), gone: on("2027-02-01"),
          evening: renderMonthPage(c, "january-2027", { now: new Date("2027-01-04T01:00:00Z") }), city: renderCity(c, { now: at("2027-01-15") }),
          febOver: renderMonthPage(c, "february-2027", { now: at("2027-02-12") }) };
      }
      console.log(JSON.stringify({ ...out, sitemap: sitemapXml("2027-01-01") }));`);
    for (const c of ["london", "new-york"]) {
      const p = r[c];
      const section = (html, id) => (html.split(`id="${id}"`)[1] || "").split("<h2")[0];
      for (const html of [p.first, p.lastDay]) {
        expect(section(html, "closing")).toContain("Ends Early");
        expect(html).toContain("the next on Sun");
      }
      expect(p.mid).not.toContain("Ends Early");
      expect(section(p.mid, "closing")).toContain("Ends Late");
      expect(section(p.mid, "opening")).toContain("Starts");
      expect(section(p.mid, "all-month")).toContain("Stays");
      expect(section(p.mid, "all-month")).not.toContain("Starts");
      expect(p.end).not.toContain("Ends Late");
      expect(p.end).toContain("Stays");
      expect(p.gone).toBeNull();
      expect(p.city).toContain(`href="/${c}/january-2027/"`);
      expect(r.sitemap).toContain(`<loc>https://musicaltripplanner.com/${c}/january-2027/</loc>`);
    }
    // 1 am in London is still the evening before in New York: a last performance there is not over yet.
    expect(r.london.evening).not.toContain("Ends Early");
    expect(r["new-york"].evening).toContain("Ends Early");
    // The winter sales are written about in the right tense.
    expect(r.london.first).toContain("starts on Tuesday 5 January 2027 at 10 am");
    expect(r.london.mid).toContain("started on Tuesday 5 January 2027");
    expect(r["new-york"].first).toContain("go on sale on Wednesday 6 January");
    expect(r["new-york"].mid).toContain("went on sale on Wednesday 6 January");
    expect(r["new-york"].febOver).not.toContain("NYC Broadway Week");
  });

  test("only a month that has passed moves on to this month", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { pastMonthTarget } from "./lib/site-pages.js";
      const now = new Date("2027-02-01T00:00:00Z");
      console.log(JSON.stringify(["january-2027", "december-2026", "february-2027", "march-2027", "january-2028", "smarch-2026", "wicked"].map(s => pastMonthTarget("london", s, now)).concat(pastMonthTarget("paris", "january-2027", now))));`);
    expect(r).toEqual(["/london/february-2027/", "/london/february-2027/", "", "", "", "", "", ""]);
  });

  // 1 Jan 2027: pins and posts to a month's page live on after the month; they must not end at "not found".
  for (const city of ["london", "new-york"]) {
    test(`/${city}/ link to a past month opens this month's page and keeps its tracking`, async ({ request }) => {
      const d = new Date(), name = i => ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"][i];
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
      const res = await request.get(`/${city}/${name(last.getUTCMonth())}-${last.getUTCFullYear()}/?utm_source=e2e-test&x=1`, { maxRedirects: 0 });
      expect(res.status()).toBe(302);
      expect(res.headers().location).toBe(`/${city}/${name(d.getUTCMonth())}-${d.getUTCFullYear()}/?utm_source=e2e-test`);
      // A month too far ahead is still "not found".
      expect((await request.get(`/${city}/january-${d.getUTCFullYear() + 3}/`, { maxRedirects: 0 })).status()).toBe(404);
    });
  }

  // The real pages for this month and the next, whatever today's date is.
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  for (const [city, area] of [["new-york", "Broadway"], ["london", "West End"]]) for (const [when, ahead] of [["this month", 0], ["next month", 1]]) {
    test(`/${city}/ page for ${when} opens`, async ({ page }) => {
      const d = new Date(), x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + ahead, 1));
      const month = MONTHS[x.getUTCMonth()], year = x.getUTCFullYear();
      const res = await page.goto(`/${city}/${month.toLowerCase()}-${year}/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${area} shows in ${month} ${year}`);
    });
  }
});
