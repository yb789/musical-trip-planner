// Links to the Christmas & New Year day pages (29 Nov 2026, marketing plan): the day pages
// (/london/christmas-eve/ and the rest) were only reachable from the city pages, the holiday-week
// matinee pages and posts. Now:
// - in the planner, a trip day that is one of the holidays links to that day's page;
// - each show page says what the show has on each holiday and links that day's page.
//
// The planner test runs on both the local copy and the deployed site. The show-page test renders a
// page from the site's code with a made-up Ticketmaster answer (local copy only).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, pickStartDates, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

// The next 23–26 December that can still be planned (the picker doesn't offer past days).
function christmasTrip() {
  const now = new Date();
  const year = now.getMonth() === 11 && now.getDate() > 23 ? now.getFullYear() + 1 : now.getFullYear();
  return { year, start: new Date(year, 11, 23, 12), end: new Date(year, 11, 26, 12) };
}

// The day pages show the next time the holiday comes round, so the planner links a date only when it
// is at most 364 days away (holidayLink in calendar-planner.js). From 24 to 26 December, next year's
// 24-26 December are partly further off than that, and then the right answer is no link.
// (On 23 Dec 2026 this test failed on a correct site: it expected links a year and a day ahead.)
function hasDayPage(year, day) {
  const now = new Date();
  return Math.round((new Date(year, 11, day, 12) - new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)) / 86400000) <= 364;
}
async function expectHoliday(page, year, day, href, text) {
  const link = page.locator(`.pc-day[data-date="${year}-12-${day}"] a.pc-holiday`);
  if (!hasDayPage(year, day)) return expect(link).toHaveCount(0);
  await expect(link).toHaveAttribute("href", href);
  await expect(link).toContainText(text);
  // Opens in a new tab, so the plan on screen is kept.
  await expect(link).toHaveAttribute("target", "_blank");
}

async function planChristmas(page, startButton, area) {
  await page.goto("/");
  await page.getByRole("button", { name: startButton, exact: true }).click();
  const { year, start, end } = christmasTrip();
  // Start screen "D" (15 Dec 2026): the days are picked on the start screen's own month calendar.
  await pickStartDates(page, { start, end });
  await expect(page.locator("#mhPlanBtn")).toContainText("23–26 Dec");
  await page.locator("#mhPlanBtn").click();
  await expect(page.locator("#rangeLabel")).toBeVisible();
  await expect(page.locator(".pc-day[data-date]").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  return year;
}

test.describe("links to the Christmas & New Year day pages", () => {
  test("London planner: each holiday in the trip links its day page", async ({ page }) => {
    const year = await planChristmas(page, "London · West End", "West End");
    const link = date => page.locator(`.pc-day[data-date="${date}"] a.pc-holiday`);
    await expectHoliday(page, year, 24, "/london/christmas-eve/", "Christmas Eve: every show that day");
    await expectHoliday(page, year, 25, "/london/christmas-day/", "Christmas Day: every show that day");
    await expectHoliday(page, year, 26, "/london/boxing-day/", "Boxing Day: every show that day");
    // An ordinary day has no link.
    await expect(link(`${year}-12-23`)).toHaveCount(0);
    // The link leads to the day page.
    const res = await page.request.get(`/london/christmas-eve/`);
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain("Christmas Eve");
  });

  test("Broadway planner: Christmas Eve and Christmas Day link, no Boxing Day page", async ({ page }) => {
    const year = await planChristmas(page, "New York · Broadway", "Broadway");
    const link = date => page.locator(`.pc-day[data-date="${date}"] a.pc-holiday`);
    await expectHoliday(page, year, 24, "/new-york/christmas-eve/", "Christmas Eve: every show that day");
    await expectHoliday(page, year, 25, "/new-york/christmas-day/", "Christmas Day: every show that day");
    await expect(link(`${year}-12-26`)).toHaveCount(0);
  });

  test("show page: what the show has on each holiday, with links to the day pages", () => {
    test.skip(!LOCAL, CODE_ONLY);
    const r = inSite(`import { renderShow } from "./lib/site-pages.js";
      process.env.TICKETMASTER_API_KEY = "test";
      const ev = (date, time, status = "onsale") => ({ name: "Wicked",
        url: "https://www.ticketmaster.co.uk/wicked/event/" + date + time.replace(":", ""),
        dates: { start: { localDate: date, localTime: time + ":00", dateTime: date + "T" + time + ":00Z" }, status: { code: status } },
        priceRanges: [], _embedded: { venues: [{ name: "Apollo Victoria Theatre", city: { name: "London" } }] } });
      const events = [ev("2026-12-01", "19:30"), ev("2026-12-24", "14:30"), ev("2026-12-24", "19:30"), ev("2026-12-26", "19:30"), ev("2026-12-26", "14:30", "cancelled"), ev("2026-12-29", "19:30")];
      const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ _embedded: { events } }) });
      const opts = now => ({ fetchImpl, now: Date.parse(now), seatPlanPage: null });
      const near = await renderShow("london", "wicked", opts("2026-11-29T10:00:00Z"));
      const far = await renderShow("london", "wicked", opts("2026-06-01T10:00:00Z"));
      const ny = await renderShow("new-york", "wicked", opts("2026-11-29T10:00:00Z"));
      const after = await renderShow("london", "wicked", opts("2026-12-27T10:00:00Z"));
      const sec = h => (h.match(/<h2 id="holidays">[\\s\\S]*?<\\/table>/) || [""])[0];
      console.log(JSON.stringify({ near: sec(near), far: sec(far), ny: sec(ny), after: sec(after), order: near.indexOf('id="holidays"') > near.indexOf('id="dates"') }));`);
    const rows = r.near.split("<tr>").slice(2);
    // The show name carries translate="no" (browser translation keeps names as written).
    expect(r.near).toContain('<span translate="no">Wicked</span> over Christmas &amp; New Year');
    expect(rows).toHaveLength(5);
    // Once Christmas has passed the heading says New Year only (26 Dec 2026).
    expect(r.after).toContain('<span translate="no">Wicked</span> over New Year</h2>');
    expect(r.after).not.toContain("Christmas");
    // Christmas Eve: both performances with finish times; a link to the day page.
    expect(rows[0]).toContain("Christmas Eve");
    expect(rows[0]).toContain("2:30 pm (ends about 5:15 pm) and 7:30 pm (ends about 10:15 pm)");
    expect(rows[0]).toContain('<a href="/london/christmas-eve/" title="Every West End show on Christmas Eve, with finish times">All shows →</a>');
    // Christmas Day falls inside the listed dates: "no performance listed".
    expect(rows[1]).toContain("no performance listed");
    expect(rows[1]).toContain('href="/london/christmas-day/"');
    // Boxing Day: the cancelled matinee isn't offered.
    expect(rows[2]).toContain("7:30 pm (ends about 10:15 pm)");
    expect(rows[2]).not.toContain("2:30 pm");
    // New Year: past the last listed date, so not "no performance".
    expect(rows[3]).toContain("New Year&#39;s Eve");
    expect(rows[3]).toContain("times not listed yet");
    expect(rows[4]).toContain('href="/london/new-years-day/"');
    // Under the dates table; none far from Christmas; New York links its own pages and has no Boxing Day.
    expect(r.order).toBe(true);
    expect(r.far).toBe("");
    expect(r.ny).toContain('href="/new-york/christmas-eve/"');
    expect(r.ny).not.toContain("boxing-day");
  });
});
