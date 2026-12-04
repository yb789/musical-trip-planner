// "On today" on the opening screen (4 Dec 2026). Half of all page views land on the home page and
// few visitors went on to choose dates, so the screen shows the shows still to start today in the
// chosen city, each linking to its own page, where the times and the ticket buttons are.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));

const LONDON = { city: "london", date: "2026-12-05", total: 9, shows: [
  { id: "wicked", title: "Wicked", time: "14:30", from: "£25" },
  { id: "the-lion-king", title: "The Lion King", time: "14:30", from: "" },
  { id: "hamilton", title: "Hamilton", time: "19:00", from: "£30" }] };
const NEW_YORK = { city: "new-york", date: "2026-12-05", total: 1, shows: [{ id: "hadestown", title: "Hadestown", time: "20:00", from: "$59" }] };
// Answers the block's request: by city, or with one fixed answer.
const todayAnswer = (page, fixed) => page.route("**/api/pages?type=today**", route =>
  route.fulfill({ json: fixed || (new URL(route.request().url()).searchParams.get("city") === "broadway" ? NEW_YORK : LONDON) }));

test("the opening screen lists today's remaining shows, each linking to its own page", async ({ page }) => {
  await todayAnswer(page);
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText("Welcome to your Musical Planner");
  const box = page.locator("#mhToday");
  await expect(box).toBeVisible();
  await expect(box.locator("h2")).toHaveText("Still to play today in the West End");
  const rows = box.locator(".mh-today-list a");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute("href", "/london/wicked/");
  await expect(rows.nth(0)).toHaveAttribute("target", "_blank");
  await expect(rows.nth(0).locator(".mh-today-time")).toHaveText("2:30pm");
  await expect(rows.nth(0).locator(".mh-today-from")).toHaveText("from £25");
  await expect(rows.nth(1).locator(".mh-today-from")).toHaveCount(0); // no price known: none shown
  await expect(rows.nth(2).locator(".mh-today-time")).toHaveText("7pm");
  await expect(rows.nth(0)).toContainText("Times & tickets");
  await expect(box.locator(".mh-today-more")).toContainText("9 shows are still to start today.");
  await expect(box.locator(".mh-today-more a")).toHaveAttribute("href", "/london/");
  // No ticket link is built here: the sellers' buttons are on the show's page.
  expect(await box.locator('a[href*="/go"]').count()).toBe(0);

  // The other city gets its own list.
  await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
  await expect(box.locator("h2")).toHaveText("Still to play today on Broadway");
  await expect(box.locator(".mh-today-list a")).toHaveCount(1);
  await expect(box.locator(".mh-today-list a")).toHaveAttribute("href", "/new-york/hadestown/");
  await expect(box.locator(".mh-today-from")).toHaveText("from $59");
  await expect(box.locator(".mh-today-more")).not.toContainText("still to start");
  await expect(box.locator(".mh-today-more a")).toHaveAttribute("href", "/new-york/");
  // The rest of the screen is still there, below it.
  await expect(page.getByRole("button", { name: /I know what I want to see/ })).toBeVisible();
});

test("with nothing left today the block is not shown, and odd answers are ignored", async ({ page }) => {
  await todayAnswer(page, { city: "london", date: "2026-12-05", total: 0, shows: [] });
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toBeVisible();
  await expect(page.locator("#mhToday")).toBeHidden();
  await expect(page.getByRole("button", { name: /I know what I want to see/ })).toBeVisible();

  const other = await page.context().newPage();
  await todayAnswer(other, { city: "london", total: 3, shows: [{ id: "../x", title: "Bad id", time: "19:30" }, { id: "wicked", title: "<b>Wicked</b>", time: "19:30", from: "about £9" }, { id: "hamilton", title: "Hamilton", time: "soon" }] });
  await other.goto("/");
  const rows = other.locator("#mhToday .mh-today-list a");
  await expect(rows).toHaveCount(1);
  await expect(rows.locator(".mh-today-title")).toHaveText("<b>Wicked</b>"); // shown as text, not as markup
  await expect(rows.locator(".mh-today-from")).toHaveCount(0);
  await other.close();
});

test("opening a show's page from 'On today' is counted", async ({ page }) => {
  await todayAnswer(page);
  await page.goto("/");
  await expect(page.locator("#mhToday")).toBeVisible();
  await page.evaluate(() => {
    window.__steps = []; window.mtpTrack = (ev, extra) => window.__steps.push(`${ev}:${(extra || {}).show || ""}`);
    document.addEventListener("click", e => { if (e.target.closest("a[data-today]")) e.preventDefault(); }, true); // count it, don't open it
  });
  await page.locator("#mhToday .mh-today-list a").first().click();
  expect(await page.evaluate(() => window.__steps)).toEqual(["home_today:Wicked"]);
});

test("the 'today' address answers for both cities and refuses anything else", async ({ request }) => {
  for (const [city, slug] of [["london", "london"], ["broadway", "new-york"]]) {
    const res = await request.get(`/api/pages?type=today&city=${city}`);
    expect(res.status()).toBe(200);
    const j = await res.json();
    expect(j.city).toBe(slug);
    expect(Array.isArray(j.shows)).toBe(true);
    expect(j.shows.length).toBeLessThanOrEqual(4);
    expect(j.total).toBeGreaterThanOrEqual(j.shows.length);
    for (const s of j.shows) {
      expect(s.id).toMatch(/^[a-z0-9-]+$/);
      expect(s.time).toMatch(/^\d\d:\d\d$/);
      expect(s.title).toBeTruthy();
    }
  }
  expect((await request.get("/api/pages?type=today&city=paris")).status()).toBe(400);
});

test("today's remaining shows by the city's own clock, and the email line", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  const r = inSite(`import { todayShows, cityClock } from "./lib/site-pages.js"; import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const data = { schedule: {
      "2026-12-05": [["Wicked", "14:30", { from: "£45" }], ["Wicked", "19:30", { from: "£29.50" }], ["Disney's The Lion King", "14:30", { from: "about £38" }],
        ["Hamilton", "14:30", { from: "£20", soldOut: true }], ["Hamilton", "19:30"], ["A Show Nobody Knows", "19:30", { from: "£5" }], ["Les Misérables", "19:30", { from: "£15" }]],
      "2026-12-06": [["Wicked", "15:00", { from: "£60" }]] } };
    const noon = todayShows("london", data, Date.parse("2026-12-05T12:00:00Z"));
    const tea = todayShows("london", data, Date.parse("2026-12-05T16:00:00Z"), 2);
    const late = todayShows("london", data, Date.parse("2026-12-05T22:00:00Z"));
    const ny = cityClock("new-york", Date.parse("2026-12-06T03:30:00Z"));
    const ldnSummer = cityClock("london", Date.parse("2026-07-01T23:30:00Z"));
    const ev = normalizeEvent({ event: "home_today", page: "/", city: "london", show: "Wicked" });
    const day = "2026-12-02";
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [{ day, event: "pageview", n: 9, visitors: 4 }],
      searches: [{ day, event: "home_today", show: "Wicked", n: 4 }, { day, event: "home_today", show: "Hamilton", n: 2 }] } } });
    console.log(JSON.stringify({ noon, tea, late, ny, ldnSummer, ev, lines }));`);
  expect(r.noon.date).toBe("2026-12-05");
  expect(r.noon.total).toBe(4);
  expect(r.noon.shows).toEqual([
    { id: "the-lion-king", title: "The Lion King", time: "14:30", from: "" },
    { id: "wicked", title: "Wicked", time: "14:30", from: "£45" },
    { id: "hamilton", title: "Hamilton", time: "19:30", from: "" },
    { id: "les-mis-rables", title: "Les Misérables", time: "19:30", from: "£15" }]);
  expect(r.tea.total).toBe(3);
  expect(r.tea.shows.map(s => `${s.id} ${s.time} ${s.from}`)).toEqual(["hamilton 19:30 ", "les-mis-rables 19:30 £15"]);
  expect(r.late).toEqual({ date: "2026-12-05", total: 0, shows: [] });
  expect(r.ny).toEqual({ date: "2026-12-05", time: "22:30" });       // New York is still on the 5th
  expect(r.ldnSummer).toEqual({ date: "2026-07-02", time: "00:30" }); // British Summer Time
  expect(r.ev).toMatchObject({ event: "home_today", show: "Wicked" });
  expect(r.lines).toContain('Show pages opened from "On today" on the opening screen: Wicked 4 · Hamilton 2.');
});
