// Valentine's and Presidents' Day weekend on Broadway (28 Dec 2026): /new-york/presidents-day-weekend/.
// The page is the Martin Luther King one (mlk-weekend.spec.js tests what they share) around the third
// Monday of February. New here: Valentine's Day, named only in the years it falls inside the weekend.
//
// The first tests render the page from the site's code with a made-up schedule and their own "now"
// (local copy only), so neither today's date nor a show closing can break them. The last test opens
// the real page.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const NOINDEX = /<meta name="robots" content="noindex/;
const URL_ = "/new-york/presidents-day-weekend/";

test.describe("Valentine's and Presidents' Day weekend page", () => {
  test("the weekend of the third Monday of February, by New York's clock", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { holidayWeekend, holidayWeekendUrls, holidayWeekendKey, presidentsLink } from "./lib/site-pages.js";
      const at = s => holidayWeekend("presidents", new Date(s)).dates;
      console.log(JSON.stringify({
        y2027: at("2026-12-28T12:00:00Z"), mondayNight: at("2027-02-16T04:00:00Z"), after: at("2027-02-16T12:00:00Z"), y2029: at("2029-01-02T12:00:00Z"),
        far: holidayWeekendUrls("presidents", new Date("2026-12-01T12:00:00Z")), near: holidayWeekendUrls("presidents", new Date("2026-12-28T12:00:00Z")),
        keys: ["mlk-weekend", "presidents-day-weekend", "wicked"].map(holidayWeekendKey),
        link: presidentsLink("new-york", new Date("2026-12-28T12:00:00Z")), london: presidentsLink("london", new Date("2026-12-28T12:00:00Z")),
        over: presidentsLink("new-york", new Date("2027-02-17T12:00:00Z")), link2028: presidentsLink("new-york", new Date("2028-02-01T12:00:00Z"))
      }));`);
    expect(r.y2027).toEqual(["2027-02-13", "2027-02-14", "2027-02-15"]);
    expect(r.mondayNight).toEqual(r.y2027);
    expect(r.after).toEqual(["2028-02-19", "2028-02-20", "2028-02-21"]);
    expect(r.y2029).toEqual(["2029-02-17", "2029-02-18", "2029-02-19"]);
    expect(r.far).toEqual([]);
    expect(r.near.map(x => x.url)).toEqual([URL_]);
    expect(r.keys).toEqual(["mlk", "presidents", ""]);
    expect(r.link).toContain(`href="${URL_}"`);
    expect(r.link).toContain("Valentine&#39;s and Presidents&#39; Day weekend (13–15 February)");
    expect(r.london).toBe("");
    expect(r.over).toBe("");
    // 14 February 2028 is a week before Presidents' Day.
    expect(r.link2028).toContain("Presidents&#39; Day weekend (19–21 February)");
    expect(r.link2028).not.toContain("Valentine");
  });

  test("names Valentine's Day, its evening shows and the holiday Monday's extra shows", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderHolidayWeekend, guide, runtimeMinutes, kindOf } from "./lib/site-pages.js";
      const [a, b, c] = guide("new-york").filter(g => g.parts !== 2 && kindOf(g) === "musical" && runtimeMinutes(g.runtime)).slice(0, 3);
      const week = (start, end, schedule) => ({ start, end, refreshedAt: "2026-12-28T03:00:00Z", shows: [], schedule });
      const page = (weeks, now) => renderHolidayWeekend("presidents", "new-york", weeks, { now: new Date(now), spShows: [{ name: a.title, href: "https://seatplan.com/new-york/x-tickets/" }] });
      const first = week("2027-02-08", "2027-02-14", { "2027-02-08": [[b.title, "19:00"]], "2027-02-12": [[c.title, "20:00"]],
        "2027-02-13": [[a.title, "14:00"], [b.title, "20:00"], [c.title, "20:00"]], "2027-02-14": [[a.title, "14:00"], [b.title, "14:00"], [b.title, "19:00"]] });
      const second = week("2027-02-15", "2027-02-21", { "2027-02-15": [[a.title, "14:00"]], "2027-02-16": [[c.title, "19:00"]] });
      const y28 = [week("2028-02-14", "2028-02-20", { "2028-02-14": [[b.title, "19:00"]], "2028-02-19": [[a.title, "14:00"]], "2028-02-20": [[a.title, "14:00"]] }), week("2028-02-21", "2028-02-27", { "2028-02-21": [[a.title, "14:00"]] })];
      const now = "2026-12-28T12:00:00Z";
      console.log(JSON.stringify({ a: { id: a.id, title: a.title }, b: { title: b.title }, page: page([first, second], now), none: page([null, null], now), y2028: page(y28, "2028-02-01T12:00:00Z"),
        london: renderHolidayWeekend("presidents", "london", [first, second], { now: new Date(now) }) }));`);
    const { a, b, page } = r;
    const esc = s => s.replace(/&/g, "&amp;").replace(/'/g, "&#39;");
    expect(page).toContain("<title>Broadway Shows Valentine&#39;s Day Weekend 2027 (13–15 Feb): Times &amp; Tickets</title>");
    expect(page).toContain(`<link rel="canonical" href="https://musicaltripplanner.com${URL_}"`);
    expect(page).toContain("<h1>Broadway shows on Valentine&#39;s and Presidents&#39; Day weekend 2027</h1>");
    expect(page).not.toMatch(NOINDEX);
    expect(page).not.toMatch(/Martin Luther King Day|MLK/);
    expect(page).toContain("Sunday 14 February (Valentine&#39;s Day): 2 shows");
    expect(page).toContain("Monday 15 February (Presidents&#39; Day): 1 show<");
    expect(page).toContain("Valentine&#39;s Day is the Sunday: 1 show has an evening performance and 2 have a matinee.");
    expect(page).toContain(`${esc(a.title)} plays on the holiday Monday but not on the Monday before.`);
    // The evening question is answered with the evening shows only.
    const evening = page.split("have an evening performance on Valentine&#39;s Day?</h3>")[1].split("</p>")[0];
    expect(evening).toContain(esc(b.title));
    expect(evening).not.toContain(esc(a.title));
    expect(page).toContain("but not every play.");
    expect(page).toContain('href="/new-york/february-2027/"');
    expect(page).toContain(`subId1=presidents-${a.id}"`);
    expect(page).toContain("/api/tm-link?city=broadway&src=presidents&date='");
    expect(page).toContain('"@type":"FAQPage"');
    // A year when 14 February is outside the weekend: Presidents' Day only.
    expect(r.y2028).toContain("<title>Broadway Shows Presidents&#39; Day Weekend 2028 (19–21 Feb): Times &amp; Tickets</title>");
    expect(r.y2028).not.toContain("Valentine");
    // Nothing listed: says so and stays out of Google. London has no such page.
    expect(r.none).toContain("aren't listed yet");
    expect(r.none).toMatch(NOINDEX);
    expect(r.london).toBeNull();
  });

  test("in the sitemap and linked from the New York pages, only in season", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { sitemapXml, renderCity, renderMatinees, renderMondays, renderWeekend, renderTwoShows, renderMonthPage } from "./lib/site-pages.js";
      const week = start => ({ start, end: start, refreshedAt: start + "T03:00:00Z", shows: [], schedule: {} });
      const pages = (city, day) => { const now = new Date(day + "T12:00:00Z"); return {
        city: renderCity(city, { now }), matinees: renderMatinees(city, week(day), { now }), monday: renderMondays(city, [null], { now }),
        weekend: renderWeekend(city, null, { now }), twoShows: renderTwoShows(city, week(day), { now }), february: renderMonthPage(city, "february-2027", { now }) }; };
      const has = o => Object.fromEntries(Object.entries(o).map(([k, h]) => [k, String(h).includes('href="${URL_}"')]));
      console.log(JSON.stringify({ ny: has(pages("new-york", "2026-12-28")), london: has(pages("london", "2026-12-28")), after: has(pages("new-york", "2027-02-17")),
        inMap: ["2026-12-01", "2026-12-28", "2027-02-15", "2027-02-17"].map(d => sitemapXml(d).includes("<loc>https://musicaltripplanner.com${URL_}</loc>")) }));`);
    expect(r.ny).toEqual({ city: true, matinees: true, monday: true, weekend: true, twoShows: true, february: true });
    expect(Object.values(r.london)).not.toContain(true);
    expect(Object.values(r.after)).not.toContain(true);
    expect(r.inMap).toEqual([false, true, true, false]);
  });

  test("a Ticketmaster link asked for by the page is tagged presidents, and named in the sales report", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { buttonName } from "./lib/daily-report.js";
      import handler from "./api/tm-link.js";
      import { guide } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const show = guide("new-york").find(g => g.id === "wicked") || guide("new-york")[0];
      const event = { name: show.title, url: "https://www.ticketmaster.com/x/event/1", dates: { start: { localDate: "2027-02-15", localTime: "19:00:00", dateTime: "2027-02-16T00:00:00Z" }, status: { code: "onsale" } },
        _embedded: { venues: [{ name: show.venue, city: { name: "New York" } }] } };
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events: [event] } }) });
      let body = ""; const res = { status() { return res; }, setHeader() {}, end(b) { body = b; } };
      await handler({ method: "GET", query: { city: "broadway", name: show.title, date: "2027-02-15", time: "19:00", src: "presidents" }, tmOptions: { fetchImpl, sleep: async () => {} } }, res);
      console.log(JSON.stringify({ id: show.id, url: JSON.parse(body).url, button: buttonName("presidents-wicked") }));`);
    expect(r.url).toContain(`subId1=presidents-${r.id}`);
    expect(r.button).toBe("Valentine's and Presidents' Day weekend page");
  });

  test("the page opens and fits the screen", async ({ page }) => {
    const res = await page.goto(URL_);
    expect(res.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Broadway shows on (Valentine's and )?Presidents' Day weekend \d{4}$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://musicaltripplanner.com${URL_}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    for (const href of await page.locator("a.chip:visible").evaluateAll(l => l.map(a => a.getAttribute("href")))) expect(href).toMatch(/^\/go\?u=/);
  });
});
