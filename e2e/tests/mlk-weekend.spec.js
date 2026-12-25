// Martin Luther King weekend on Broadway (23 Dec 2026): /new-york/mlk-weekend/. Phrase Scout, 22 Dec
// 2026: people search "broadway shows mlk weekend" and "broadway shows mlk day", and only old articles
// came up. Every show on the Saturday, the Sunday and the holiday Monday (the third Monday of January),
// with finish times and ticket buttons, and which shows play that Monday but not the Monday before.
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

test.describe("Martin Luther King weekend page", () => {
  test("the weekend of the third Monday of January, by New York's clock", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { mlkWeekend, mlkWeekendUrls, mlkLink } from "./lib/site-pages.js";
      const at = s => mlkWeekend(new Date(s)).dates;
      console.log(JSON.stringify({
        before: at("2026-12-23T16:00:00Z"), y2028: at("2028-01-02T12:00:00Z"), y2029: at("2029-01-02T12:00:00Z"),
        // 11 pm on the Monday in New York is already Tuesday by UTC: still this year's weekend.
        mondayNight: at("2027-01-19T04:00:00Z"), after: at("2027-01-19T12:00:00Z"),
        far: mlkWeekendUrls(new Date("2026-11-01T12:00:00Z")), near: mlkWeekendUrls(new Date("2026-12-23T12:00:00Z")),
        link: mlkLink("new-york", new Date("2026-12-23T12:00:00Z")),
        london: mlkLink("london", new Date("2026-12-23T12:00:00Z")), over: mlkLink("new-york", new Date("2027-01-20T12:00:00Z"))
      }));`);
    expect(r.before).toEqual(["2027-01-16", "2027-01-17", "2027-01-18"]);
    expect(r.mondayNight).toEqual(r.before);
    expect(r.y2028).toEqual(["2028-01-15", "2028-01-16", "2028-01-17"]);
    expect(r.after).toEqual(r.y2028);
    expect(r.y2029).toEqual(["2029-01-13", "2029-01-14", "2029-01-15"]); // January starts on a Monday
    expect(r.far).toEqual([]);
    expect(r.near.map(x => x.url)).toEqual(["/new-york/mlk-weekend/"]);
    expect(r.link).toContain('href="/new-york/mlk-weekend/"');
    expect(r.link).toContain("16–18 January");
    expect(r.london).toBe("");
    expect(r.over).toBe("");
  });

  test("lists the three days, and the shows that only add the holiday Monday", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderMlkWeekend, guide, runtimeMinutes, kindOf } from "./lib/site-pages.js";
      const now = new Date("2026-12-23T16:00:00Z");
      const [a, b, c] = guide("new-york").filter(g => g.parts !== 2 && kindOf(g) === "musical" && runtimeMinutes(g.runtime)).slice(0, 3);
      const first = { start: "2027-01-11", end: "2027-01-17", refreshedAt: "2026-12-23T03:00:00Z", shows: [], schedule: {
        "2027-01-11": [[b.title, "19:00"]],                                              // the Monday before
        "2027-01-15": [[a.title, "20:00"]],                                              // Friday: not on the page
        "2027-01-16": [[a.title, "14:00"], [a.title, "20:00"], [b.title, "20:00"], [c.title, "19:00"], [a.title, "14:00"]],
        "2027-01-17": [[a.title, "15:00"], [c.title, "15:00"]] } };
      const second = { start: "2027-01-18", end: "2027-01-24", refreshedAt: "2026-12-23T03:10:00Z", shows: [], schedule: {
        "2027-01-18": [[a.title, "14:00"], [b.title, "19:00"]],
        "2027-01-19": [[c.title, "19:30"]] } };                                          // Tuesday: not on the page
      const spShows = [{ name: a.title, href: "https://seatplan.com/new-york/x-tickets/" }];
      const page = (weeks, o = {}) => renderMlkWeekend("new-york", weeks, { now, spShows, ...o });
      console.log(JSON.stringify({
        a: { id: a.id, title: a.title, mins: runtimeMinutes(a.runtime) }, b: { id: b.id, title: b.title }, c: { id: c.id, title: c.title },
        page: page([first, second]), noMonday: page([first, null]), none: page([null, null]),
        quietMonday: page([first, { ...second, schedule: { "2027-01-18": [] } }]),
        onMonday: page([null, second], { now: new Date("2027-01-18T15:00:00Z") }),
        london: renderMlkWeekend("london", [first, second], { now })
      }));`);
    const { a, b, c, page } = r;
    const esc = s => s.replace(/&/g, "&amp;").replace(/'/g, "&#39;");
    expect(page).toContain("<title>Broadway Shows MLK Weekend 2027 (16–18 Jan): Times &amp; Tickets</title>");
    expect(page).toContain('<link rel="canonical" href="https://musicaltripplanner.com/new-york/mlk-weekend/"');
    expect(page).toContain("<h1>Broadway shows on MLK weekend 2027</h1>");
    expect(page).toContain("Saturday 16 to Monday 18 January 2027 · 3 shows");
    expect(page).not.toMatch(NOINDEX);
    // Each day has its own shows; a repeated listing counts once.
    const [, sat] = page.split('<h2 id="saturday"'), [, sun] = page.split('<h2 id="sunday"'), [, mon] = page.split('<h2 id="monday"');
    expect(sat).toContain("Saturday 16 January: 3 shows");
    expect(sat).toContain("1 matinee and 3 evening performances.");
    expect(sun).toContain("Sunday 17 January: 2 shows");
    expect(mon).toContain("Monday 18 January (Martin Luther King Day): 2 shows");
    const monMat = mon.split('id="monday-matinees"')[1].split('id="monday-evening"')[0];
    const monEve = mon.split('id="monday-evening"')[1].split("<h2>Quick answers")[0];
    expect(monMat).toContain(`>${esc(a.title)}</a>`);
    expect(monMat).not.toContain(`>${esc(b.title)}</a>`);
    expect(monEve).toContain(`>${esc(b.title)}</a>`);
    expect(mon.split("<h2>Quick answers")[0]).not.toContain(`>${esc(c.title)}</a>`);
    // Finish time = start + the guide's running time.
    const t = 14 * 60 + a.mins;
    expect(monMat).toContain(`<td class="nw">2:00 pm</td><td class="nw">${((Math.floor(t / 60) + 11) % 12) + 1}:${String(t % 60).padStart(2, "0")} pm</td>`);
    // A also plays on the holiday Monday but not on the Monday before; B plays every Monday.
    expect(page).toContain(`${esc(a.title)} plays on the holiday Monday but not on the Monday before.`);
    expect(page).not.toContain("15 January");
    expect(page).not.toContain("19 January");
    // Ticket buttons: SeatPlan through /go tagged mlk-<show>, Ticketmaster hidden until it has a link.
    expect(page).toContain(`subId1=mlk-${a.id}"`);
    expect(page).not.toMatch(/subId1=(holiday|weekend)-/);
    expect(page).toMatch(/<a class="chip tm" hidden data-tm="[^"]+" data-date="2027-01-18" data-time="14:00"/);
    expect(page).toContain("/api/tm-link?city=broadway&src=mlk&date='");
    // Quick answers, also as Google's FAQ data.
    expect(page).toContain("Which Broadway shows play on Martin Luther King Day 2027?");
    expect(page).toContain("Is Broadway closed on Martin Luther King Day?");
    expect(page).toContain('"@type":"FAQPage"');
    // Two of three shows play on Monday here, so the page does not say that most are off.
    expect(page).not.toContain("most shows");

    // The Monday's week can't be read: said plainly, nothing claimed about the Monday.
    expect(r.noMonday).toContain("not listed yet");
    expect(r.noMonday).not.toContain("Is Broadway closed");
    expect(r.noMonday).not.toContain("not on the Monday before");
    // A Monday with nothing on.
    expect(r.quietMonday).toContain("No Broadway shows are listed on Martin Luther King Day, Monday 18 January.");
    // On the Monday itself the days that are over are gone, and no comparison is made without data.
    expect(r.onMonday).toContain('<h2 id="monday"');
    expect(r.onMonday).not.toContain('<h2 id="saturday"');
    expect(r.onMonday).not.toContain("not on the Monday before");
    expect(r.onMonday).not.toMatch(NOINDEX);
    // Nothing listed: says so and stays out of Google. London has no such page.
    expect(r.none).toContain("aren't listed yet");
    expect(r.none).toMatch(NOINDEX);
    expect(r.london).toBeNull();
  });

  test("in the sitemap and linked from the New York pages, only in season", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { sitemapXml, renderCity, renderMatinees, renderMondays, renderWeekend, renderTwoShows, renderMonthPage } from "./lib/site-pages.js";
      const week = start => ({ start, end: start, refreshedAt: start + "T03:00:00Z", shows: [], schedule: {} });
      const pages = (city, day) => { const now = new Date(day + "T12:00:00Z"), y = Number(day.slice(0, 4)); return {
        city: renderCity(city, { now }), matinees: renderMatinees(city, week(day), { now }), monday: renderMondays(city, [null], { now }),
        weekend: renderWeekend(city, null, { now }), twoShows: renderTwoShows(city, week(day), { now }),
        ...(day.slice(5, 7) === "12" ? { january: renderMonthPage(city, "january-" + (y + 1), { now }) } : {}) }; };
      const has = o => Object.fromEntries(Object.entries(o).map(([k, h]) => [k, String(h).includes('href="/new-york/mlk-weekend/"')]));
      console.log(JSON.stringify({ ny: has(pages("new-york", "2026-12-23")), london: has(pages("london", "2026-12-23")), after: has(pages("new-york", "2027-01-20")),
        inMap: ["2026-10-01", "2026-12-23", "2027-01-18", "2027-01-20"].map(d => sitemapXml(d).includes("<loc>https://musicaltripplanner.com/new-york/mlk-weekend/</loc>")) }));`);
    expect(r.ny).toEqual({ city: true, matinees: true, monday: true, weekend: true, twoShows: true, january: true });
    expect(Object.values(r.london)).not.toContain(true);
    expect(Object.values(r.after)).not.toContain(true);
    expect(r.inMap).toEqual([false, true, true, false]);
  });

  test("a Ticketmaster link asked for by the page is tagged mlk, and named in the sales report", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { buttonName } from "./lib/daily-report.js";
      import handler from "./api/tm-link.js";
      import { guide } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const show = guide("new-york").find(g => g.id === "wicked") || guide("new-york")[0];
      const event = { name: show.title, url: "https://www.ticketmaster.com/x/event/1", dates: { start: { localDate: "2027-01-18", localTime: "14:00:00", dateTime: "2027-01-18T19:00:00Z" }, status: { code: "onsale" } },
        _embedded: { venues: [{ name: show.venue, city: { name: "New York" } }] } };
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events: [event] } }) });
      const ask = async src => { let body = ""; const res = { status() { return res; }, setHeader() {}, end(b) { body = b; } };
        await handler({ method: "GET", query: { city: "broadway", name: show.title, date: "2027-01-18", time: "14:00", src }, tmOptions: { fetchImpl, sleep: async () => {} } }, res); return JSON.parse(body).url; };
      console.log(JSON.stringify({ id: show.id, mlk: await ask("mlk"), other: await ask("made-up"), button: buttonName("mlk-wicked") }));`);
    expect(r.mlk).toContain(`subId1=mlk-${r.id}`);
    expect(r.other).toContain(`subId1=planner-${r.id}`); // an unknown word is never passed on
    expect(r.button).toBe("Martin Luther King weekend page");
  });

  test("the page opens and fits the screen", async ({ page }) => {
    const res = await page.goto("/new-york/mlk-weekend/");
    expect(res.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Broadway shows on MLK weekend \d{4}$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://musicaltripplanner.com/new-york/mlk-weekend/");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    for (const href of await page.locator("a.chip:visible").evaluateAll(l => l.map(a => a.getAttribute("href")))) expect(href).toMatch(/^\/go\?u=/);
  });
});
