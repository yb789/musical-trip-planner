// The main journey, as a visitor does it: choose a city and dates, see the live schedule, pick a
// matinee and an evening, finish, go to the ticket seller, export, share — in London and in New York.
import fs from "node:fs";
import { test, expect, reachSeller, tripDates, pickStartDates, START_TITLE, LOCAL } from "./fixtures.js";

const CITIES = [
  { key: "london", startButton: "London · West End", area: "West End", sellerPath: /londontheatredirect\.com\/|seatplan\.com\/london\/|ticketmaster\.co\.uk/ },
  { key: "broadway", startButton: "New York · Broadway", area: "Broadway", sellerPath: /seatplan\.com\/new-york\/|ticketmaster\.com/ },
];
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

// Start screen -> planner with a 3-day trip and the schedule loaded.
async function openPlanner(page, city) {
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  // Start screen "D" (15 Dec 2026): the city cards and the month calendar are on the first screen,
  // and "Plan …" opens the planner straight away (the separate dates window is gone from this path).
  await page.getByRole("button", { name: city.startButton, exact: true }).click();
  await expect(page.getByRole("button", { name: city.startButton, exact: true })).toHaveAttribute("aria-pressed", "true");
  const { start } = await pickStartDates(page);
  await expect(page.locator("#mhCal button.mh-day.start")).toHaveCount(1);
  await expect(page.locator("#mhCal button.mh-day.in")).toHaveCount(1);
  await expect(page.locator("#mhPlanBtn")).toContainText(String(start.getDate()));
  await page.locator("#mhPlanBtn").click();

  // Planner: the schedule has arrived when a slot offers shows to choose from.
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  const trip = JSON.parse(await page.evaluate(() => localStorage.getItem("musicalPlannerTrip")));
  expect(trip.city).toBe(city.key);
  return trip;
}

// Opens an empty slot of that kind and takes a show nobody picked yet. Returns the show's name.
// slot: the slot's key ("matinee", "evening"). Matching the label text also matched "Early evening"
// slots, which on 25 Nov 2026 offered only the show already chosen as the matinee.
async function chooseShow(page, slot, avoid = []) {
  const slotBtn = page.locator(`button.pc-slot.empty[data-slot="${slot}"]`).filter({ hasText: /Choose/ }).first();
  await slotBtn.click(); // scrolls to it and waits out the calendar redrawing itself
  await expect(page.locator("#pcModalTitle")).toBeVisible();
  // Only the buttons a visitor can press in this pop-up. The planner's other view keeps its own
  // (hidden) Choose buttons for every session in the page, and a page-wide locator picked one of
  // those on 25 Nov 2026 (a hidden 14:00 Cabaret button while choosing an evening), so the click
  // waited for six minutes. Shows with several start times have time buttons instead of "Choose".
  const picks = page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true });
  await expect(picks.first()).toBeVisible();
  const names = await picks.evaluateAll(bs => bs.map(b => b.dataset.name));
  // Prefer a show SeatPlan sells (its link comes from the schedule, no lookup needed). On 7 Dec 2026
  // the first West End shows were ones only their own sites sell (Pinocchio at the Globe) while the
  // Ticketmaster lookups were refused ("429"), so no seller button appeared and the test waited 6 min.
  const sold = await page.evaluate(list => list.map(n => {
    try { return typeof ticketLinkFor === "function" && !!ticketLinkFor({ name: n }); } catch (e) { return false; }
  }), names);
  let index = names.findIndex((n, i) => sold[i] && !avoid.includes(n));
  if (index < 0) index = names.findIndex(n => !avoid.includes(n));
  if (index < 0) index = 0;
  await picks.nth(index).click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  return names[index];
}

for (const city of CITIES) {
  test.describe(`${city.area} trip`, () => {
    test("plan a matinee and an evening, finish, and reach the ticket seller", async ({ page, context }) => {
      await openPlanner(page, city);

      const matinee = await chooseShow(page, "matinee");
      const evening = await chooseShow(page, "evening", [matinee]);
      await expect(page.locator("button.pc-slot.filled")).toHaveCount(2);
      await expect(page.locator("button.pc-slot.filled").filter({ hasText: matinee }).first()).toBeVisible();
      await expect(page.locator("button.pc-slot.filled").filter({ hasText: evening }).first()).toBeVisible();

      // The plan survives a reload (it is kept in the browser).
      await page.reload();
      await page.getByRole("button", { name: /^Resume my trip/ }).click();
      await expect(page.locator("button.pc-slot.filled")).toHaveCount(2, { timeout: SCHEDULE_WAIT });

      // The other view shows the same choices. Day by day shows the day's slots first (10 Dec 2026);
      // the chosen show's button is in the list of its slot.
      await page.locator("#scheduleTab").click();
      await expect(page.locator("#activeDateTitle")).toBeVisible();
      const filled = page.locator("#dbd button.pc-slot.filled").first();
      await expect(filled).toBeVisible();
      await filled.click();
      await expect(page.locator("#dbdList button.pick.selected").first()).toBeVisible();
      // 30 Dec 2026: a small "Stairs and step-free seats" link on the chosen show, when its theatre has a card on that page.
      const covered = await page.evaluate(names => names.map(n => { const g = guideFor(n); return !!(g && window.mhSeatInfo(state.city, g.venue)); }), [matinee, evening]);
      if (covered[0]) await expect(page.locator("#dbdList .card-links a.sit-link").first()).toBeVisible();
      await page.locator("#dbdBack").click();
      await page.locator("#planCalTab").click();

      // Finish.
      await page.locator("#finishBtn").click();
      await page.locator("#finishYes").click();
      await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
      const sit = page.locator("#bookList a.sit-link");
      await expect(sit).toHaveCount(covered.filter(Boolean).length);
      for (const href of await sit.evaluateAll(as => as.map(a => a.getAttribute("href")))) expect(href).toMatch(new RegExp(`^/${city.key === "london" ? "london" : "new-york"}/step-free-seats/#[a-z0-9-]+$`));
      const sellers = page.locator("button.book-seller");
      expect(await sellers.count()).toBeGreaterThanOrEqual(2);

      // Ticket button -> "Buy tickets" dialog -> link through /go -> the seller. A SeatPlan or
      // Ticketmaster button: a show neither sells (1 Dec 2026: the pantomime Peter Pan, first West End
      // matinee on 11 Dec) only has its official site, which the seller stub can't stand in for here.
      // London Theatre Direct (London only, Yuval 9 Dec 2026) is each show's first seller when the guide
      // has its page for the show; the sample schedule's London shows all have one. Never in New York.
      const rows = await sellers.evaluateAll(bs => [...new Set(bs.map(b => b.parentElement))].map(p => [...p.querySelectorAll("button.book-seller")].map(b => b.dataset.seller)));
      if (city.key === "london" && LOCAL) expect(rows.map(r => r[0])).toEqual(rows.map(() => "ltd"));
      if (city.key !== "london") expect(rows.flat()).not.toContain("ltd");
      for (const r of rows) expect(r.indexOf("ltd"), `London Theatre Direct is not first: ${r}`).toBeLessThanOrEqual(0);
      await page.locator("button.book-seller[data-seller=ltd], button.book-seller[data-seller=seatplan], button.book-seller[data-seller=ticketmaster]").first().click();
      await expect(page.locator("#leaveTitle")).toBeVisible();
      // The box names what was chosen and reminds the buyer to check it on the seller's page.
      await expect(page.locator("#leaveShow")).toContainText(/\d{1,2}:\d{2}/);
      await expect(page.locator("#leaveCheck")).toContainText("check that the ticket site shows this show, date and time");
      const link = page.locator("a.ticket-link").filter({ hasText: /^Continue to / }).first();
      const go = new URL(await link.getAttribute("href"), page.url());
      expect(go.pathname).toBe("/go");
      expect(go.searchParams.get("u")).toMatch(/^https:\/\//);
      expect(go.searchParams.get("u")).toMatch(city.sellerPath);
      expect(go.searchParams.get("subId1")).toMatch(/^[a-z0-9-]+$/);
      const popup = context.waitForEvent("page", { timeout: 15_000 }).catch(() => null);
      await link.click();
      const dest = (await popup) || page;
      const { viaContinuePage } = await reachSeller(dest);
      expect(viaContinuePage, "the ticket link was answered with the Continue page (an extra tap) instead of going straight to the seller").toBe(false);
      if (dest !== page) await dest.close();
    });

    test("mark as booked, and export to Excel, PDF and calendar", async ({ page }) => {
      await openPlanner(page, city);
      await chooseShow(page, "matinee");
      await page.locator("#finishBtn").click();
      await page.locator("#finishYes").click();
      await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

      const mark = page.locator("button.book-mark").first();
      await expect(mark).toHaveText("Mark as booked");
      await mark.click();
      await expect(page.locator(".book-badge").first()).toContainText("Booked");
      await page.locator("button.book-undo").first().click();
      await expect(page.locator("button.book-mark").first()).toBeVisible();

      const saved = async (press, ext, what) => {
        const download = page.waitForEvent("download", { timeout: 90_000 });
        await press();
        const file = await download;
        expect(file.suggestedFilename(), what).toMatch(ext);
        expect(fs.statSync(await file.path()).size, `${what}: the file is empty`).toBeGreaterThan(200);
      };
      await saved(() => page.locator("#icsBtn").click(), /\.ics$/, "Add to calendar");
      if (LOCAL) return; // Excel and PDF load their libraries from a CDN, which a local run may not reach
      await saved(() => page.locator("#excelBtn").click(), /\.xlsx?$/, "Export to Excel");
      // PDF: a preview first, then the file. On a phone the button opens the share sheet when the
      // browser has one; a test can't press that, so take the download path every browser falls back to.
      await page.evaluate(() => { try { Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); } catch {} });
      await page.locator("#pdfBtn").click();
      await expect(page.locator("#pdfPreviewOverlay")).toBeVisible({ timeout: 60_000 });
      await saved(() => page.locator("#pdfPreviewSave").click(), /\.pdf$/, "Export to PDF");
      await page.locator("#pdfPreviewClose").click();
      await expect(page.locator("#pdfPreviewOverlay")).toBeHidden();
    });
  });
}

// Day by day (Yuval, 10 Dec 2026): like one day of the calendar. The day's slots come first; pressing
// a slot shows only that slot's shows, "All slots" goes back, and choosing a show fills the slot.
test("day by day shows the day's slots first, then the shows of the slot pressed", async ({ page }) => {
  await openPlanner(page, CITIES[0]);
  await page.locator("#scheduleTab").click();
  await expect(page.locator("#activeDateTitle")).toBeVisible();
  await expect(page.locator('#dbd .pc-slot[data-slot="matinee"]')).toBeVisible();
  await expect(page.locator('#dbd .pc-slot[data-slot="evening"]')).toBeVisible();
  // No list of shows until a slot is pressed.
  await expect(page.locator("#scheduleView .show-card").filter({ visible: true })).toHaveCount(0);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(await fits(), "the day-by-day slots are wider than the screen").toBe(true);

  // A slot: only its own shows, with a way back.
  const evening = page.locator('#dbd button.pc-slot.empty[data-slot="evening"]');
  await expect(evening).toContainText(/Choose · \d+ show/);
  await evening.click();
  await expect(page.locator("#dbdTitle")).toContainText("Evening");
  await expect(page.locator("#dbd .pc-slot")).toHaveCount(0);
  const cards = page.locator("#dbdList .show-card");
  await expect(cards.first()).toBeVisible();
  const times = await page.locator("#dbdList button.pick").evaluateAll(bs => bs.map(b => b.dataset.time));
  for (const t of times) {
    const [h, m] = t.split(":").map(Number);
    expect(h * 60 + m, `${t} is not an evening time`).toBeGreaterThanOrEqual(18 * 60 + 30);
    expect(h * 60 + m, `${t} is not an evening time`).toBeLessThan(21 * 60 + 30);
  }
  expect(await fits(), "the slot's list is wider than the screen").toBe(true);
  await page.locator("#dbdBack").click();
  await expect(page.locator("#dbdList")).toHaveCount(0);
  await expect(page.locator('#dbd .pc-slot[data-slot="evening"]')).toBeVisible();

  // Choosing a show fills the slot and goes back to the slots; the calendar shows it too.
  await page.locator('#dbd button.pc-slot.empty[data-slot="evening"]').click();
  const pick = page.locator("#dbdList button.pick:not([disabled]):not(.selected)").first();
  const name = await pick.getAttribute("data-name");
  await pick.click();
  const tight = page.locator("#tightYes");
  if (await tight.isVisible()) await tight.click();
  await expect(page.locator("#dbdList")).toHaveCount(0);
  await expect(page.locator('#dbd button.pc-slot.filled[data-slot="evening"]')).toBeVisible();
  await page.locator("#planCalTab").click();
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(1);
  expect(name).toBeTruthy();
  await page.locator("#scheduleTab").click();
  await expect(page.locator('#dbd button.pc-slot.filled[data-slot="evening"]')).toBeVisible();
});

test("changing city on the choose-dates screen changes the planner", async ({ page }) => {
  // The dates window opens from the planner ("Change dates") and from the helper; a link to /#/plan
  // opens the opening screen's calendar since 25 Dec 2026.
  await openPlanner(page, CITIES[0]);
  await page.locator("#changeDatesBtn").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  await page.locator("button.city-card").filter({ hasText: "New York" }).click();
  await expect(page.locator("#continueBtn")).toContainText("Broadway");
  await page.locator("button.city-card").filter({ hasText: "London" }).click();
  await expect(page.locator("#continueBtn")).toContainText("West End");
});

test("share a plan: the link opens the same plan for someone else", async ({ page, browser, baseURL }, testInfo) => {
  test.skip(LOCAL, "shared plans are stored in the database");
  // One shared plan per run is enough; it is a real row in the plans table.
  test.skip(testInfo.project.name !== "desktop-chrome", "run once, on desktop");
  await openPlanner(page, CITIES[0]);
  const show = await chooseShow(page, "evening");
  const created = page.waitForResponse(r => new URL(r.url()).pathname === "/api/plan" && r.request().method() === "POST");
  // Share plan sits in the trip bar's "⋯" menu since 14 Dec 2026 (UX review, batch B).
  await page.locator("#ptMoreBtn").click();
  await page.locator("#shareBtn").click();
  const res = await created;
  expect([200, 201]).toContain(res.status());
  const body = await res.json();
  const code = body.code || (body.url || "").split("/").pop();
  expect(code).toMatch(/^[a-z0-9]{6}$/);

  // Someone else, in a fresh browser, opens the link.
  const other = await browser.newContext({ baseURL, serviceWorkers: "block" });
  await other.addInitScript(() => { try { localStorage.setItem("mtpNoTrack", "1"); } catch {} });
  const visitor = await other.newPage();
  const opened = await visitor.goto(`/plan/${code}`);
  expect(opened.status()).toBe(200);
  await expect(visitor.getByText(show).first()).toBeVisible();
  const ics = await visitor.request.get(`/plan/${code}/calendar.ics`);
  expect(ics.status()).toBe(200);
  expect(await ics.text()).toContain("BEGIN:VCALENDAR");
  await other.close();
});
