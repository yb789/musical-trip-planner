// Browser page translation (Chrome / Safari / Edge "Translate this page") must leave proper names
// alone: show titles, theatre names, seller names and prices carry translate="no", while the
// labels around them stay translatable. A real translation can't be run in a test, so these check
// the mark the browsers obey. The planner's marks come from patch-translate-no.mjs.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";

const CITIES = [
  { key: "london", slug: "london", startButton: "London · West End", area: "West End" },
  { key: "broadway", slug: "new-york", startButton: "New York · Broadway", area: "Broadway" },
];
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

// Same steps as planner.spec.js: start screen -> planner with a 3-day trip and the schedule loaded.
async function openPlanner(page, city) {
  await page.goto("/");
  await page.getByRole("button", { name: city.startButton, exact: true }).click();
  await page.locator("button.mh-card:not(.mh-feature)").click();
  await expect(page.locator("#continueBtn")).toContainText(city.area);
  const { start, end } = tripDates();
  if (start.getMonth() !== new Date().getMonth()) await page.locator("#pickerNext").click();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  await page.locator("#continueBtn").click();
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}

// True when the browser will not translate this element's text.
const kept = locator => locator.evaluate(el => el.translate === false);
// True when the browser will translate it.
const translated = locator => locator.evaluate(el => el.translate === true);

for (const city of CITIES) {
  test(`${city.area} planner: names stay as written, labels can be translated`, async ({ page }) => {
    await openPlanner(page, city);

    // Choose a matinee from the list of shows.
    await page.locator("button.pc-slot.empty").filter({ hasText: "Matinee" }).filter({ hasText: /Choose/ }).first().click();
    await expect(page.locator("#pcModalTitle")).toBeVisible();
    const title = page.locator(".show-title [translate=no]").first();
    await expect(title).toBeVisible();
    expect(await kept(title), "show title in the list").toBe(true);
    const venue = page.locator(".show-venue [translate=no]").first();
    await expect(venue).toBeVisible();
    expect(await kept(venue), "theatre name in the list").toBe(true);
    // The button next to it is interface text and must still translate.
    // A show SeatPlan sells, so the checklist below has a seller button without a Ticketmaster
    // lookup (7 Dec 2026: the first West End show was one only its own site sells, and the
    // Ticketmaster lookups were refused with "429").
    const chooses = page.locator("button.pick:not([disabled])").filter({ hasText: "Choose" });
    const names = await chooses.evaluateAll(bs => bs.map(b => b.dataset.name));
    const sold = await page.evaluate(list => list.map(n => {
      try { return typeof ticketLinkFor === "function" && !!ticketLinkFor({ name: n }); } catch (e) { return false; }
    }), names);
    const pick = chooses.nth(Math.max(0, sold.indexOf(true)));
    expect(await translated(pick), "the Choose button").toBe(true);
    const name = await pick.getAttribute("data-name");
    await pick.click();
    await expect(page.locator("#pcModalTitle")).toBeHidden();

    // Calendar: the filled slot shows the name, protected; its "Matinee" label is not.
    const slot = page.locator("button.pc-slot.filled").first();
    await expect(slot).toBeVisible();
    expect(await kept(slot.locator(".pc-slot-show")), "show name in the calendar slot").toBe(true);
    expect(await translated(slot), "the slot itself").toBe(true);
    expect(name).toBeTruthy();

    // Finish: the booking checklist.
    await page.locator("#finishBtn").click();
    await page.locator("#finishYes").click();
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
    const row = page.locator("li.book-row").first();
    expect(await kept(row.locator(".book-show [translate=no]").first()), "show name in the checklist").toBe(true);
    expect(await translated(row.locator(".book-when")), "date and session in the checklist").toBe(true);
    // Seller buttons: SeatPlan / Ticketmaster are names.
    const seller = row.locator("button.book-seller").filter({ hasText: /SeatPlan|Ticketmaster/ }).first();
    await expect(seller).toBeVisible();
    await expect(seller.locator("[translate=no]")).toHaveText(/^(SeatPlan|Ticketmaster)$/);
    // London Theatre Direct (London, first since 9 Dec 2026) is a name too.
    const ltd = row.locator("button.book-seller[data-seller=ltd]");
    if (await ltd.count()) await expect(ltd.locator("[translate=no]")).toHaveText("London Theatre Direct");

    // "Buy tickets" box: show name kept, "Continue to" translatable, and the link is still a /go link.
    await seller.click();
    await expect(page.locator("#leaveTitle")).toBeVisible();
    expect(await kept(page.locator("#leaveShow b").first()), "show name in the Buy tickets box").toBe(true);
    const link = page.locator("a.ticket-link").filter({ hasText: /^Continue to / }).first();
    await expect(link).toHaveText(/^Continue to (SeatPlan|Ticketmaster) ↗$/);
    await expect(link.locator("[translate=no]")).toHaveText(/^(SeatPlan|Ticketmaster)$/);
    expect(await translated(link), "the Continue to link").toBe(true);
    expect(new URL(await link.getAttribute("href"), page.url()).pathname).toBe("/go");
  });

  test(`${city.area} pages: show names and theatres are marked`, async ({ page }) => {
    await page.goto(`/${city.slug}/`);
    const cards = page.locator(".card h3[translate=no]");
    expect(await cards.count()).toBeGreaterThan(5);
    expect(await kept(cards.first().locator("a")), "show name on the city page").toBe(true);
    expect(await kept(page.locator(".card .muted [translate=no]").first()), "theatre on the city page").toBe(true);
    // Headings and descriptions are ordinary text.
    expect(await translated(page.locator("h1")), "the city page heading").toBe(true);
    expect(await translated(page.locator(".card p").first()), "a show description").toBe(true);
  });

  test(`${city.area} show page: the title, theatre and seller name are marked`, async ({ page }) => {
    test.skip(LOCAL, "show pages read Ticketmaster live");
    await page.goto(`/${city.slug}/`);
    await page.goto(await page.locator(".card h3[translate=no] a").first().getAttribute("href"));
    expect(await kept(page.locator("h1")), "show page heading").toBe(true);
    expect(await translated(page.locator("h2").first()), "show page section heading").toBe(true);
    const sp = page.locator("a.btn.sp").filter({ hasText: "SeatPlan" });
    if (await sp.count()) await expect(sp.first().locator("[translate=no]")).toHaveText("SeatPlan");
  });
}

test("Help me choose: suggested shows are marked", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "London · West End", exact: true }).click();
  await page.locator("button.mh-card.mh-feature").click();
  for (const question of ["Who’s coming?", "What kind of night out?", "Famous titles, or hidden gems?", "How many shows are you planning to see?"]) {
    await expect(page.locator("#mhTitle")).toHaveText(question);
    await page.locator("button.mh-option").first().click();
    // Since 3 Dec 2026 the mood question takes one or two answers and moves on with Next.
    if (question === "What kind of night out?") await page.getByRole("button", { name: "Next →" }).click();
  }
  await expect(page.locator("#mhTitle")).toContainText("Your shortlist for London");
  await expect(page.locator(".mh-show-title").first()).toBeVisible();
  expect(await kept(page.locator(".mh-show-title").first()), "suggested show title").toBe(true);
  expect(await kept(page.locator(".mh-show-venue").first()), "suggested show theatre").toBe(true);
  expect(await translated(page.locator(".mh-blurb").first()), "suggested show description").toBe(true);
});

// "On today" on the opening screen (added 4 Dec 2026): the show's name stays as written, the
// words around it translate.
test("On today: show names are marked, the labels translate", async ({ page }) => {
  await page.route("**/api/pages?type=today**", route => route.fulfill({ json: { city: "london", date: "2026-12-05", total: 1,
    shows: [{ id: "wicked", title: "Wicked", time: "14:30", from: "£25" }] } }));
  await page.goto("/");
  const row = page.locator("#mhToday .mh-today-list a").first();
  await expect(row).toBeVisible();
  expect(await kept(row.locator(".mh-today-title")), "show name in On today").toBe(true);
  expect(await translated(row.locator(".mh-today-go")), "Times & tickets label").toBe(true);
  expect(await translated(page.locator("#mhToday h2")), "On today heading").toBe(true);
});

// Pages added after the first version of this change (15 Nov 2026): the Christmas & New Year day
// pages, the running-time pages and the gift card. Readers of the German, Spanish and French
// group posts (1 Dec 2026) are told to use browser translation, so these must keep names too.
test("Christmas day pages: show names and seller buttons are marked", async ({ page }) => {
  test.skip(!LOCAL, CODE_ONLY);
  const html = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
    const now = new Date("2026-11-27T10:00:00Z");
    const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-11-27T03:00:00Z",
      shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }],
      schedule: { "2026-12-26": [["Wicked", "19:30"], ["Wicked", "14:30"], ["A Show Not In The Guide", "14:30"]] } };
    const spShows = [{ name: "Wicked", href: "https://seatplan.com/london/wicked-tickets/" }];
    console.log(JSON.stringify(renderHolidayDay("london", "boxing-day", data, { now, spShows })));`);
  await page.route("**/api/tm-link**", r => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "" }) }));
  await page.route("**/translate-holiday-test", r => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html.html || html }));
  await page.goto("/translate-holiday-test");
  const wicked = page.locator("table a", { hasText: "Wicked" }).first();
  expect(await kept(wicked), "a show name that links to its page").toBe(true);
  expect(await kept(page.getByText("A Show Not In The Guide", { exact: true }).first()), "a show name with no page of its own").toBe(true);
  const seatplan = page.locator("a.chip.sp").first();
  await expect(seatplan).toHaveText("SeatPlan");
  expect(await kept(seatplan), "the SeatPlan button").toBe(true);
  expect(await kept(page.locator("a.chip.tm").first()), "the Ticketmaster button").toBe(true);
  // The ticket link itself is unchanged: still a /go link.
  expect(await seatplan.getAttribute("href")).toMatch(/^\/go\?/);
  expect(await translated(page.locator("h1")), "the page heading").toBe(true);
  expect(await translated(page.locator("th").first()), "a table heading").toBe(true);
});

test("running-time pages: show names are marked, the rest translates", async ({ page }) => {
  test.skip(!LOCAL, CODE_ONLY);
  const html = inSite(`import { renderRunningTimes } from "./lib/site-pages.js";
    console.log(JSON.stringify(renderRunningTimes("london", { now: Date.parse("2026-12-01T12:00:00Z") })));`);
  await page.route("**/translate-running-test", r => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html.html || html }));
  await page.goto("/translate-running-test");
  const names = page.locator("table a[translate=no]");
  expect(await names.count()).toBeGreaterThan(5);
  expect(await kept(names.first()), "a show name in the running-time table").toBe(true);
  expect(await translated(page.locator("h1")), "the page heading").toBe(true);
});

test("gift card: the show and the theatre printed on the card are marked", async ({ page }) => {
  // The card is drawn from the planner's own script, so check the script the page serves.
  const res = await page.request.get("/");
  expect(res.ok()).toBe(true);
  const src = await res.text();
  expect(src, "show name on the gift card").toContain('<div class="gc-show"><span translate="no">');
  expect(src, "theatre on the gift card").toMatch(/<div class="gc-detail">\$\{i\.venue\?`<span translate="no">/);
});
