// The opening screen "D" (15 Dec 2026, Yuval: "looks good", then "Build D now").
//  - "Where are you going?": two big London / New York cards (Yuval: "the london new york choise is not
//    clear enough").
//  - Two equal ways in. "By my dates" is the default (Yuval: planning by date is "the advantage of the
//    app"): the whole month as a calendar ("shouldnt I see the entire month?") and one Plan button that
//    opens the planner on those dates, without the separate dates window.
//  - "By show": find a show by name (or a popular one), see its next performances, each with a ticket
//    button through /go, without being asked for dates. "My dates" narrows the list to the trip
//    ("if you choose by show how will it know for what dates?"). Nothing pushes extra shows.
//  - A returning visitor's "Welcome back" card is at the top.
//  - The look is "City at dusk" (29 Dec 2026, Yuval: "the home page now looks very dull", then choice B).
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, reachSeller, tripDates, pickStartDates, planFromStart, START_TITLE, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const SAMPLE = "needs the sample schedule (Wicked, Hamilton and The Lion King at 14:30 and 19:30)";
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 240_000 });

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// Test browsers are opted out of the visitor counter, so listen in its place.
const listen = page => page.evaluate(() => { window.__ev = []; window.mtpTrack = (ev, extra) => window.__ev.push(`${ev}:${(extra || {}).show || ""}`); });
const heard = page => page.evaluate(() => window.__ev);

test("the opening screen: city cards, two tabs, the calendar, By my dates first", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  await expect(page.getByText("Where are you going?")).toBeVisible();
  const london = page.getByRole("button", { name: "London · West End", exact: true });
  const newYork = page.getByRole("button", { name: "New York · Broadway", exact: true });
  await expect(london).toHaveAttribute("aria-pressed", "true");
  await expect(newYork).toHaveAttribute("aria-pressed", "false");
  await newYork.click();
  await expect(newYork).toHaveAttribute("aria-pressed", "true");
  await expect(london).toHaveAttribute("aria-pressed", "false");

  // Two tabs; "By my dates" is open first.
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#mhTabShow")).toHaveAttribute("aria-selected", "false");

  // Five whole weeks from this week's Monday (29 Dec 2026; before that the current month, which was mostly
  // grey past days at its end); past days can't be picked.
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7, 12);
  await expect(page.locator("#mhCal button.mh-day")).toHaveCount(35);
  await expect(page.locator("#mhCal button.mh-day").first()).toHaveAttribute("data-date", iso(monday));
  await expect(page.locator("#mhCal button.mh-day.today")).toHaveAttribute("data-date", iso(now));
  if (now.getDay() !== 1) await expect(page.locator("#mhCal button.mh-day").first()).toBeDisabled();
  await expect(page.locator("#mhPrev")).toBeDisabled(); // nothing to plan before this month
  await page.locator("#mhNext").click();
  await expect(page.locator("#mhCal button.mh-day:not([disabled])")).toHaveCount(new Date(now.getFullYear(), now.getMonth() + 2, 0).getDate());
  await page.locator("#mhPrev").click();

  // Plan stays off until a first day is picked; one day is a trip too.
  const plan = page.locator("#mhPlanBtn");
  await expect(plan).toBeDisabled();
  const { start } = tripDates();
  await pickStartDates(page, { start, end: start });
  await expect(plan).toContainText(`Plan ${start.getDate()} `);

  // The arrow keys move between the tabs.
  await page.locator("#mhTabDates").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#mhTabShow")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("[data-show-search] input")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
});

test("Plan opens the planner on the dates and city picked, without the dates window, and is counted", async ({ page }) => {
  await page.goto("/");
  await listen(page);
  const { start, end } = await planFromStart(page, { city: "broadway" });
  await expect(page.locator("#dateOverlay")).toBeHidden();
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  const trip = JSON.parse(await page.evaluate(() => localStorage.getItem("musicalPlannerTrip")));
  expect(trip).toMatchObject({ city: "broadway", start: iso(start), end: iso(end) });
  expect(await heard(page)).toEqual(expect.arrayContaining(["home_dates:", "dates_chosen:"]));
  // Back on the start screen, the trip's days are still marked.
  await page.goto("/#/start");
  await expect(page.locator(`#mhCal button.mh-day.start[data-date="${iso(start)}"]`)).toHaveCount(1);
  await expect(page.locator("#mhPlanBtn")).toBeEnabled();
});

test("By show: a popular show's next performances, each with Tickets through /go to the seller", async ({ page, context }) => {
  test.skip(!LOCAL, SAMPLE);
  await page.goto("/");
  await listen(page);
  await page.locator("#mhTabShow").click();
  await page.locator('.mh-chips button[data-act="pick"]').filter({ hasText: /^Wicked$/ }).click();
  const card = page.locator("#mhShowCard");
  await expect(card.locator("#mhShowTitle")).toHaveText("Wicked");
  await expect(card.locator('[data-act="range"][data-range="next"]')).toHaveAttribute("aria-pressed", "true");
  // No dates asked: the next 7 days, two a day in the sample, minus any that already started.
  const perfs = card.locator("li.mh-perf");
  await expect(perfs.first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  const n = await perfs.count();
  expect(n).toBeGreaterThanOrEqual(12);
  expect(n).toBeLessThanOrEqual(14);
  // London: London Theatre Direct first (when it sells the show), SeatPlan as the second link;
  // both go through /go and say they came from this list.
  const buy = perfs.first().locator("a.mh-perf-buy");
  await expect(buy).toHaveText("Tickets ↗");
  await expect(buy).toHaveAttribute("data-seller", "ltd");
  await expect(buy).toHaveAttribute("href", /^\/go\?u=https%3A%2F%2Fwww\.londontheatredirect\.com.*&subId1=byshow-wicked$/);
  await expect(buy).toHaveAttribute("rel", /sponsored/);
  const alt = perfs.first().locator("a.mh-perf-alt");
  await expect(alt).toHaveAttribute("href", /^\/go\?u=https%3A%2F%2Fwww\.seatplan\.com.*&subId1=byshow-wicked$/);
  expect(await card.locator('a[href*="evyy.net"], a[href*="sjv.io"], a[href*="i108736.net"]').count()).toBe(0);
  await expect(card).toContainText("Check the date and time there before you pay");
  await expect(card.locator('a[href="/london/wicked/"]').last()).toBeVisible();

  // A ticket click reaches the seller. The site's click counter (static/events.js) names the show from
  // the closest [data-show], so the card carries it.
  expect(await buy.evaluate(a => a.closest("[data-show]").dataset.show)).toBe("Wicked");
  const popup = context.waitForEvent("page", { timeout: 15_000 }).catch(() => null);
  await buy.click();
  const dest = (await popup) || page;
  await reachSeller(dest);
  expect(await heard(page)).toContain("home_byshow:Wicked");
});

test("By show: a New York show sends Tickets to SeatPlan for that performance", async ({ page }) => {
  test.skip(!LOCAL, SAMPLE);
  await page.goto("/");
  await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
  await page.locator("#mhTabShow").click();
  await page.locator('.mh-chips button[data-act="pick"]').filter({ hasText: /^Hamilton$/ }).click();
  const buy = page.locator("#mhShowCard li.mh-perf a.mh-perf-buy").first();
  await expect(buy).toHaveAttribute("data-seller", "seatplan", { timeout: SCHEDULE_WAIT });
  await expect(buy).toHaveAttribute("href", /^\/go\?u=https%3A%2F%2Fwww\.seatplan\.com%2Fnew-york%2F.*&subId1=byshow-hamilton$/);
  await expect(page.locator("#mhShowCard a.mh-perf-alt")).toHaveCount(0);
});

test("By show: the search picks a show in place, and My dates narrows the list to the trip", async ({ page }) => {
  test.skip(!LOCAL, SAMPLE);
  await page.goto("/");
  await page.locator("#mhTabShow").click();
  const box = page.locator("[data-show-search] input");
  await box.fill("hamil");
  const opt = page.locator('[data-show-search] .ss-opt[href="/london/hamilton/"]');
  await expect(opt).toBeVisible();
  await opt.click();
  // The card opens here; the show's page is not opened.
  await expect(page).toHaveURL(/\/(#\/start)?$/);
  await expect(page.locator("#mhShowTitle")).toHaveText("Hamilton");

  // "My dates…" without dates: a calendar inside the card asks for them.
  await page.locator('#mhShowCard [data-act="range"][data-range="mine"]').click();
  await expect(page.locator("#mhShowCard")).toContainText("When are you in London?");
  await expect(page.locator("#mhShowDatesBtn")).toBeDisabled();
  const { start, end } = tripDates();
  for (const d of [start, end]) {
    const day = page.locator(`#mhShowCard button.mh-day[data-date="${iso(d)}"]`);
    for (let i = 0; i < 14 && !(await day.count()); i++) await page.locator("#mhShowCard #mhNext").click();
    await day.click();
  }
  await page.locator("#mhShowDatesBtn").click();
  const perfs = page.locator("#mhShowCard li.mh-perf");
  await expect(perfs).toHaveCount(6, { timeout: SCHEDULE_WAIT }); // 3 days, matinee and evening
  await expect(perfs.first().locator(".mh-perf-day b")).toHaveText(String(start.getDate()));
  await expect(page.locator('#mhShowCard [data-act="range"][data-range="mine"]')).toHaveAttribute("aria-pressed", "true");
  // The same dates are now picked for "By my dates" too.
  await page.locator("#mhTabDates").click();
  await expect(page.locator("#mhPlanBtn")).toBeEnabled();
});

test("By show: Add to a trip plan puts the show on the shortlist and opens the planner on the dates", async ({ page }) => {
  test.skip(!LOCAL, SAMPLE);
  await page.goto("/");
  // Without dates, the button leads to "By my dates".
  await page.locator("#mhTabShow").click();
  await page.locator('.mh-chips button[data-act="pick"]').filter({ hasText: /^Wicked$/ }).click();
  await page.locator('#mhShowCard [data-act="addplan"]').click();
  await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
  const short = await page.evaluate(() => JSON.parse(localStorage.getItem("musicalPlannerHelper") || "{}").short);
  expect(short.london).toContain("wicked");
  // With dates, it opens the planner, where the shortlisted show is marked ♥.
  await pickStartDates(page);
  await page.locator("#mhTabShow").click();
  await page.locator('#mhShowCard [data-act="addplan"]').click();
  await expect(page.locator("#helperOverlay")).toBeHidden();
  await expect(page.locator("button.pc-slot.empty").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  await expect(page.locator("#mhBanner")).toContainText("Wicked");
});

test("a returning visitor's Welcome back card is at the top of the opening screen", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    localStorage.setItem("musicalPlannerLive", JSON.stringify({ city: "london", excluded: { london: [], broadway: [] },
      choices: { london: { [day(3)]: { evening: { name: "Wicked", time: "19:30", booked: true } }, [day(4)]: { matinee: { name: "Hamilton", time: "14:30" } } }, broadway: {} } }));
    localStorage.setItem("musicalPlannerTrip", JSON.stringify({ city: "london", start: day(3), end: day(4), booking: false, at: 0 }));
  });
  await page.goto("/"); // same visit: the start screen, not the "You already have a plan" question
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  const card = page.locator(".mh-welcome");
  await expect(card).toContainText("Welcome back.");
  await expect(card.locator("li")).toHaveCount(2);
  await expect(card.locator("li").filter({ hasText: "Wicked" })).toContainText("✓ Booked");
  await expect(card.locator("li").filter({ hasText: "Hamilton" })).toContainText("not booked yet");
  // Since the skyline (29 Dec 2026) the title is on the picture, so the card comes right under it, before
  // the city choice.
  const top = await card.boundingBox(), cities = await page.locator(".mh-cities").boundingBox();
  expect(top.y).toBeLessThan(cities.y);
  expect(top.y).toBeLessThan(page.viewportSize().height / 2);
  await card.getByRole("button", { name: "Continue your plan" }).click();
  await expect(page.locator("#helperOverlay")).toBeHidden();
});

test("the counter accepts the opening screen's steps and the daily email shows them", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  const r = inSite(`import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const names = ["home_dates", "home_tab_show", "home_byshow"];
    const ok = names.map(event => normalizeEvent({ event, page: "/", city: "london", show: "Wicked" })).filter(Boolean).map(e => e.event);
    const day = "2026-12-15", ev = (event, visitors) => ({ day, event, n: visitors, visitors });
    const lines = yesterdayLines({ date: "2026-12-16T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40), ev("home_dates", 6), ev("home_tab_show", 4)],
      searches: [{ day, event: "home_byshow", show: "Wicked", n: 3 }, { day, event: "home_byshow", show: "Hamilton", n: 1 }] } } });
    const quiet = yesterdayLines({ date: "2026-12-16T04:00:00Z", site: { recent: { events: [ev("pageview", 3)], referrers: [], goShows: [] } } });
    console.log(JSON.stringify({ ok, names, lines, quiet }));`);
  expect(r.ok).toEqual(r.names);
  const line = r.lines.find(l => l.startsWith("Opening screen, the two ways in:"));
  expect(line).toMatch(/^Opening screen, the two ways in: 6 planned by their dates, 4 opened "By show" and looked at Wicked.*3.*Hamilton.*1/);
  expect(r.quiet.join(" ")).not.toMatch(/Opening screen, the two ways in/);
});

// 25 Dec 2026: planner links on the guide and show pages used to open the older dates window, where on a
// phone the calendar is low and Continue is below the screen. They now open this screen's calendar.
test("a planner link from a guide or show page opens the calendar with its city chosen, and Plan works", async ({ page }) => {
  await page.goto("/?city=broadway&show=wicked#/plan");
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  await expect(page.getByRole("button", { name: "New York · Broadway", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".mh-linkshow")).toContainText("Wicked is on your shortlist");
  await listen(page);
  await planFromStart(page);
  await expect(page.locator("#dateOverlay")).toBeHidden();
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  expect(await page.evaluate(() => state.city)).toBe("broadway");
  await expect(page.locator("#mhBanner")).toContainText("Wicked");
  expect((await heard(page)).filter(e => e === "dates_chosen:")).toHaveLength(1);
  // The note is about that city's show only.
  await page.goto("/#/start");
  await page.getByRole("button", { name: "London · West End", exact: true }).click();
  await expect(page.locator(".mh-linkshow")).toHaveCount(0);
});

test("Open the planner (no city in the link) opens the calendar too", async ({ page }) => {
  await page.goto("/#/plan");
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  await expect(page.locator(".mh-linkshow")).toHaveCount(0);
  await pickStartDates(page);
});

test("the dates window's Continue counts as chosen dates only when dates are chosen", async ({ page }) => {
  // A reload on the planner's address keeps the dates window (links to it open the calendar instead).
  await page.goto("/");
  await page.evaluate(() => { history.replaceState(null, "", "/#/plan"); });
  await page.reload();
  await expect(page.locator("#continueBtn")).toBeVisible();
  await listen(page);
  await page.locator("#continueBtn").click();
  await expect(page.locator("#dateError")).toContainText("choose both a start and end date");
  expect(await heard(page)).toEqual([]);
  await page.locator("#pickerNext").click();
  await page.locator("button.picker-day:not(.past-date)").nth(3).click();
  await page.locator("button.picker-day:not(.past-date)").nth(5).click();
  await page.locator("#continueBtn").click();
  await expect(page.locator("#dateOverlay")).toBeHidden();
  expect(await heard(page)).toEqual(["dates_chosen:"]);
  // The counter script itself no longer counts the button, so a press is never counted twice.
  expect(await (await page.request.get("/events.js")).text()).not.toContain("continueBtn");
});

test("the daily email measures chosen dates against the people who opened the planner", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  const r = inSite(`import { yesterdayLines } from "./lib/daily-report.js";
    const day = "2026-12-23", ev = (event, visitors, n = visitors) => ({ day, event, n, visitors });
    const events = [ev("pageview", 118, 167), ev("dates_chosen", 4, 11), ev("finished", 1), ev("go_click", 11, 29)];
    const lines = planner => yesterdayLines({ date: "2026-12-24T03:00:00Z", site: { recent: { events, referrers: [], goShows: [], ...(planner ? { planner } : {}) } } });
    console.log(JSON.stringify({ now: lines([{ day, visitors: 16 }]), none: lines([]), old: lines() }));`);
  expect(r.now).toContain("Planner: 16 of the 118 visitors opened it (14%) → 4 chose dates (25% of those who opened it) → 1 finished a plan.");
  expect(r.now).toContain("Ticket links, on all pages: 11 of the 118 visitors clicked one (9%), 29 clicks in all.");
  expect(r.none.join(" ")).not.toMatch(/NaN|Infinity/);
  expect(r.old.join(" ")).toContain("What they did: 118 visitors");
});

// 29 Dec 2026, Yuval: "the home page now looks very dull". On that day 28 of the 31 days shown were past.
test("at the end of a month the calendar runs on into the next one", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 29, 12));
  await page.goto("/");
  const days = page.locator("#mhCal button.mh-day");
  await expect(days).toHaveCount(35);
  await expect(days.first()).toHaveAttribute("data-date", "2026-12-28");
  await expect(days.last()).toHaveAttribute("data-date", "2027-01-31");
  await expect(page.locator("#mhCal button.mh-day[disabled]")).toHaveCount(1); // only Monday the 28th is past
  await expect(page.locator("#mhMonth")).toHaveText("December – January 2027");
  await expect(page.locator('#mhCal [data-date="2026-12-29"] small')).toHaveText("today");
  await expect(page.locator('#mhCal [data-date="2027-01-01"] small')).toHaveText("Jan");
  // A trip over New Year is picked without turning the page.
  await page.locator('#mhCal [data-date="2026-12-30"]').click();
  await page.locator('#mhCal [data-date="2027-01-02"]').click();
  await expect(page.locator("#mhCal button.mh-day.in")).toHaveCount(2);
  await expect(page.locator("#mhPlanBtn")).toContainText("Plan 30 Dec – 2 Jan");
  // The next month is shown whole, and back returns to this week.
  await page.locator("#mhNext").click();
  await expect(page.locator("#mhMonth")).toHaveText("January 2027");
  await expect(days).toHaveCount(31);
  await page.locator("#mhPrev").click();
  await expect(days.first()).toHaveAttribute("data-date", "2026-12-28");
});

test("the picture is the chosen city's skyline, and on a computer the calendar is beside the city choice", async ({ page }) => {
  await page.goto("/");
  const hero = page.locator(".mh-hero");
  await expect(hero).toHaveAttribute("data-sky", "london");
  await expect(hero.locator("svg:visible")).toHaveCount(1); // the tall or the wide picture, never both
  await expect(hero.locator("#mhTitle")).toBeVisible();
  await page.locator('button.mh-city[data-city="broadway"]').click();
  await expect(hero).toHaveAttribute("data-sky", "broadway");
  // The title's font comes from the site itself.
  expect(await page.evaluate(() => document.fonts.load('700 20px Fraunces').then(f => f.length))).toBe(1);
  const city = await page.locator(".mh-cities").boundingBox(), cal = await page.locator("#mhCal").boundingBox();
  if (page.viewportSize().width >= 1000) expect(cal.x).toBeGreaterThan(city.x + city.width);
  else expect(cal.y).toBeGreaterThan(city.y + city.height);
  expect(await page.locator("#mhScroll").evaluate(el => el.scrollWidth - el.clientWidth), "no sideways scrolling").toBeLessThanOrEqual(0);
  // The other screens keep the plain top bar.
  await page.locator('[data-act="help"]').click();
  await expect(page.locator(".mh-hero")).toHaveCount(0);
  await expect(page.locator(".mh-top")).toBeVisible();
});
