// Wording and trust fixes (13 Dec 2026, Yuval: "do A", batch A of the UX review of 10 Dec 2026):
//  - the last button before the seller reads "Continue to London Theatre Direct ↗" with its spaces
//    (the button is a flex box, which used to drop the space: "Continue toLondon Theatre Direct↗");
//  - the plan list's seller buttons say what they do: "Buy on London Theatre Direct", "Buy on SeatPlan" (the same verb for every seller, Yuval, 1 Jan 2027);
//  - no "No rush to book everything now"; the save note and the ticket disclaimer name London Theatre
//    Direct as well as SeatPlan and Ticketmaster;
//  - saving the plan: one main "Save as PDF", Excel as a small link;
//  - "Your trip at a glance" says "Matinee free", like every other screen, not "Afternoon free";
//  - plain planner words: no "duplicate musicals require confirmation" pill, no "performance slots",
//    and the filter says "Hide shows you don't want · n of n shown";
//  - prices are not credited to London Box Office / Broadway.com, which have no button;
//  - the matinees page's week strip shows each day's date and "matinees" under the count;
//  - the New Year's Eve summary says the numbers count performances; unknown finish times say "not published".
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, tripDates, planFromStart, START_TITLE, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;

async function openTrip(page) {
  await page.goto("/");
  await planFromStart(page);
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}
async function choose(page, slot) {
  await page.locator(`button.pc-slot.empty[data-slot="${slot}"]`).filter({ hasText: /Choose/ }).first().click();
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  for (const id of ["#duplicateYes", "#tightYes"]) {
    const d = page.locator(id);
    if (await d.isVisible().catch(() => false)) await d.click();
  }
  await expect(page.locator("#pcOverlay")).toBeHidden();
}
// The text as it is laid out on screen (innerText). Where a flex box drops a space, innerText puts a
// line break between the pieces ("Continue to\nLondon Theatre Direct\n↗"), so it is compared as it is.
const shown = locator => locator.evaluate(el => el.innerText.trim());

test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

test("planner wording: plain status and filter, Matinee free, seller buttons, save note, disclaimer", async ({ page }) => {
  await openTrip(page);
  // Plain words at the top of the planner.
  await expect(page.locator("header .badge")).toHaveCount(0);
  await expect(page.locator("#status")).toHaveText(/^\d+ musicals?( and \d+ other shows?)? (is|are) playing on your dates · updated just now$/);
  await expect(page.locator("#sidebarToggleLabel")).toHaveText(/^Hide shows you don't want · \d+ of \d+ shown$/);
  await expect(page.locator("body")).not.toContainText("performance slots");
  // The ticket disclaimer names every affiliate seller.
  await expect(page.locator("body")).toContainText("Some ticket links (London Theatre Direct, SeatPlan, Ticketmaster) and the hotel links are affiliate links");

  await choose(page, "evening");
  await page.locator("#finishBtn").click();
  // A free afternoon is a "Matinee", as everywhere else.
  const free = page.locator("#finishConfirm .pr-free[data-slot=matinee]").first();
  await expect(free).toContainText("Matinee free");
  await expect(page.locator("#finishConfirm")).not.toContainText("Afternoon free");
  await page.getByRole("button", { name: /Looks good: tickets & PDF/ }).click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

  // Seller buttons say what they do, with the spaces on screen.
  const buttons = page.locator("button.book-seller");
  for (const b of await buttons.all()) {
    const id = await b.getAttribute("data-seller");
    const name = { ltd: "London Theatre Direct", seatplan: "SeatPlan", ticketmaster: "Ticketmaster" }[id];
    if (!name) continue;
    expect(await shown(b)).toBe(`Buy on ${name} ↗`);
  }
  // One line for all of them says to compare.
  await expect(page.locator("#exportPanel")).toContainText("Prices differ between ticket sites, so compare before you pay.");
  // No "no rush"; the save note names the sellers; PDF first, Excel as a small link.
  const panel = page.locator("#exportPanel");
  await expect(panel).not.toContainText("No rush");
  await expect(panel).toContainText("Book now, or save the PDF");
  await expect(panel).toContainText("London Theatre Direct, SeatPlan or Ticketmaster");
  await expect(page.locator("#pdfBtn")).toHaveText("Save as PDF");
  await expect(page.locator("#pdfBtn")).toHaveClass(/primary/);
  await expect(page.locator("#excelBtn")).toHaveText("Excel file");
  await expect(page.locator("#excelBtn")).not.toHaveClass(/primary/);
  await expect(page.locator("#icsBtn")).not.toHaveClass(/primary/);
  const order = await panel.locator(".actions button").evaluateAll(bs => bs.map(b => b.id));
  expect(order.indexOf("pdfBtn")).toBe(0);
  expect(order.indexOf("excelBtn")).toBeGreaterThan(order.indexOf("shareBtn2"));

  // "Buy tickets" box: "Continue to <seller> ↗" with both spaces on screen.
  await buttons.first().click();
  await expect(page.locator("#leaveTitle")).toBeVisible();
  const link = page.locator("#leaveSellers a.ticket-link").first();
  expect(await shown(link)).toMatch(/^Continue to (London Theatre Direct|SeatPlan|Ticketmaster|Official tickets|Theatre website) ↗$/);
});

test("prices are not credited to a seller without a button", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const src = inSite(`import fs from "node:fs";
    console.log(JSON.stringify({ helper: fs.readFileSync("show-helper.js", "utf8"), prices: fs.readFileSync("patch-ticket-prices.mjs", "utf8") }));`);
  // 1 Jan 2027: the prices are gone from the planner and "Help me choose" altogether (Yuval's choice).
  expect(src.helper).not.toMatch(/Tickets from|type=prices/);
  expect(src.prices).not.toContain("esc(m.from)");
});

test("matinees week strip shows the date and what the number counts", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const html = inSite(`import { renderMatinees } from "./lib/site-pages.js";
    const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-12-10T03:00:00Z",
      shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }],
      schedule: { "2026-12-21": [], "2026-12-22": [], "2026-12-23": [["Wicked", "14:30"], ["Hamilton", "14:30"]], "2026-12-24": [["Wicked", "14:30"]],
        "2026-12-25": [], "2026-12-26": [["Wicked", "14:30"]], "2026-12-27": [] } };
    console.log(JSON.stringify(renderMatinees("london", data, { week: "2026-12-21", weeks: ["2026-12-21"] })));`);
  const strip = html.split('<div class="daystrip">')[1].split("</div>")[0];
  expect(strip).toContain("<b>Wed</b><i>23 Dec</i><span>2</span><small>matinees</small>");
  expect(strip).toContain("<b>Thu</b><i>24 Dec</i><span>1</span><small>matinee</small>");
  expect(strip).toContain('aria-label="Wednesday 23 Dec: 2 matinees"');
});

test("holiday day summary counts performances plainly; unknown finish times say so", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const html = inSite(`import { renderHolidayDay } from "./lib/site-pages.js";
    const now = new Date("2026-12-13T10:00:00Z");
    const data = { start: "2026-12-28", end: "2027-01-03", refreshedAt: "2026-12-10T03:00:00Z", shows: [],
      schedule: { "2026-12-31": [["Wicked", "14:30"], ["Wicked", "19:30"], ["Hamilton", "14:30"], ["A Show Not In The Guide", "15:00"]] } };
    console.log(JSON.stringify(renderHolidayDay("london", "new-years-eve", data, { now })));`);
  expect(html.replace(/&#39;/g, "'")).toContain("3 West End shows play on New Year's Eve 2026 (Thursday 31 December 2026), with 3 matinee performances and 1 evening performance (one show plays twice that day).");
  expect(html).not.toContain('<span class="muted">–</span>');
  expect(html).toContain('<span class="muted">not published</span>');
});

// 29 Dec 2026 (Yuval): the finished plan said "from $101.76" for Aladdin next to a SeatPlan button, where
// the same evening cost $61. The price is Broadway.com's (London: London Box Office's), so the list shows
// it only when the one button opens that same site.
async function finishedPlan(page) {
  await choose(page, "evening");
  await page.locator("#finishBtn").click();
  await page.getByRole("button", { name: /Looks good: tickets & PDF/ }).click();
  await expect(page.locator("#bookList .book-row")).toHaveCount(1);
}
test("finished plan: no price next to a seller it doesn't come from", async ({ page }) => {
  await openTrip(page);
  await expect(page.locator("#priceNote, .from-price")).toHaveCount(0);
  await finishedPlan(page);
  await expect(page.locator("#exportPanel")).toContainText("Prices differ between ticket sites, so compare before you pay.");
  const sellers = await page.locator("button.book-seller").evaluateAll(bs => bs.map(b => b.dataset.seller));
  test.skip(!sellers.some(s => ["ltd", "seatplan", "ticketmaster"].includes(s)), "the show chosen has only its official ticket site");
  await expect(page.locator(".book-price").filter({ hasText: /^from / })).toHaveCount(0);
});
test("planner day list: no price under a time, and Sold out stays", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule");
  await page.route("**/api/schedule?**", route => {
    const q = new URL(route.request().url()).searchParams;
    const schedule = {};
    for (let d = new Date(`${q.get("start")}T12:00:00Z`); d <= new Date(`${q.get("end")}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) schedule[d.toISOString().slice(0, 10)] = [["Zebra Crossing Song", "19:30", { from: "£30" }], ["Quiet Lantern", "19:45", { soldOut: true }]];
    const shows = ["Zebra Crossing Song", "Quiet Lantern"].map(name => ({ name, venue: "Test Theatre", ticketUrl: "", sourceTicketUrl: "https://www.londonboxoffice.co.uk/search/day/x/", infoUrl: "", kind: "musical" }));
    return route.fulfill({ json: { city: q.get("city"), start: q.get("start"), end: q.get("end"), refreshedAt: new Date().toISOString(), shows, schedule, sources: ["Sample"], concerts: { shows: [], schedule: {} } } });
  });
  await openTrip(page);
  const html = await page.evaluate(() => cards(current().schedule[state.active]));
  expect(html).toContain("Zebra Crossing Song");
  expect(html).toContain(">Sold out</span>");
  expect(html).not.toMatch(/[£$]\d/);
  await expect(page.locator("body")).not.toContainText(/from £30/);
});
test("finished plan: the price stays when the only button opens the site it comes from", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule");
  await page.route("**/api/schedule?**", route => {
    const q = new URL(route.request().url()).searchParams;
    const schedule = {};
    for (let d = new Date(`${q.get("start")}T12:00:00Z`); d <= new Date(`${q.get("end")}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) schedule[d.toISOString().slice(0, 10)] = [["Zebra Crossing Song", "19:30", { from: "£30" }]];
    const show = { name: "Zebra Crossing Song", venue: "Test Theatre", ticketUrl: "", sourceTicketUrl: "https://www.londonboxoffice.co.uk/search/day/zebra/", infoUrl: "", kind: "musical" };
    return route.fulfill({ json: { city: q.get("city"), start: q.get("start"), end: q.get("end"), refreshedAt: new Date().toISOString(), shows: [show], schedule, sources: ["Sample"], concerts: { shows: [], schedule: {} } } });
  });
  await openTrip(page);
  await finishedPlan(page);
  await expect(page.locator("button.book-seller")).toHaveAttribute("data-seller", "official");
  await expect(page.locator(".book-price")).toHaveText("from £30");
});
