// The planner on a phone (14 Dec 2026, Yuval: "do 1 and 2", batch B of the UX review of 10 Dec 2026):
//  - the trip calendar is on the first screen: its first slot is visible without scrolling, above the
//    "Finish planning" bar (it used to start about 1,200 px down on a phone);
//  - one short trip bar: "🇬🇧 London · 14–17 Jan 2027", the schedule line, "Change", "Help me choose",
//    "Make it a gift" and "⋯", whose menu holds "Share plan" and "Start over" (named "Clear all selections" until 17 Dec 2026); the second
//    London / New York switch and the second trip line with "Change dates" are gone;
//  - a chosen show: "Buy tickets" is a solid button and the remove button a quiet grey "✕ Remove";
//  - the dates window keeps "Continue" on screen once both dates are chosen, and says "Tap" on a
//    touch screen.
// Every check runs at desktop and phone size.
import { test, expect, planFromStart, pickStartDates, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 240_000 });

async function openPlanner(page) {
  await page.goto("/");
  const dates = await planFromStart(page, { city: "london" });
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
  return dates;
}
// The dates window is now opened from the planner ("Change dates"): the start screen has its own
// calendar since 15 Dec 2026. Picks the same trip again in it.
async function pickDates(page) {
  const { start, end } = await openPlanner(page);
  await page.locator("#changeDatesBtn").click();
  await expect(page.locator("#dateOverlay")).toBeVisible();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  return { start, end };
}
// Where an element is on the screen right now (no scrolling).
const box = loc => loc.evaluate(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height, vh: window.innerHeight }; });

test("the trip calendar is on the first screen, above the Finish planning bar", async ({ page }) => {
  await openPlanner(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const slot = await box(page.locator("button.pc-slot").first());
  const finish = await box(page.locator(".finish-bar"));
  expect(slot.top, "first calendar slot starts on the first screen").toBeGreaterThan(0);
  expect(slot.top, "first calendar slot starts above the Finish planning bar").toBeLessThan(Math.min(slot.vh, finish.top) - 20);
});

test("one short trip bar: Change, Help me choose, gift, and ⋯ with Share and Clear all", async ({ page }) => {
  const { start, end } = await openPlanner(page);
  const mon = end.toLocaleDateString("en-GB", { month: "short" });
  await expect(page.locator("#rangeLabel")).toHaveText(`🇬🇧 London · ${start.getDate()}–${end.getDate()} ${mon} ${end.getFullYear()}`);
  await expect(page.locator(".trip-bar #status")).toHaveText(/playing on your dates/);

  // Nothing said twice: no second city switch, no second trip line or "Change dates".
  await expect(page.locator("#londonBtn")).toBeHidden();
  await expect(page.locator("#broadwayBtn")).toBeHidden();
  await expect(page.locator("#pcTrip")).toBeHidden();
  await expect(page.locator("#pcDatesBtn")).toBeHidden();

  // The main actions are on the bar.
  for (const id of ["#changeDatesBtn", "#helperBtn", "#giftTripBtn", "#ptMoreBtn"]) await expect(page.locator(id), id).toBeVisible();
  await expect(page.locator("#changeDatesBtn")).toHaveText("Change");
  // On a phone they fit on the screen's width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // ⋯ holds Share plan and Start over; Escape and a tap elsewhere close it.
  const more = page.locator("#ptMoreBtn");
  await expect(page.locator("#shareBtn")).toBeHidden();
  await expect(page.locator("#clearAllBtnTop")).toBeHidden();
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#shareBtn")).toBeVisible();
  await expect(page.locator("#clearAllBtnTop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#shareBtn")).toBeHidden();
  await more.click();
  await page.locator("#rangeLabel").click();
  await expect(page.locator("#clearAllBtnTop")).toBeHidden();

  // The buttons still do what they did.
  await more.click();
  await page.locator("#clearAllBtnTop").click();
  await expect(page.locator("#clearOverlay")).toBeVisible();
  await expect(page.locator("#clearAllBtnTop")).toBeHidden(); // the menu closed behind it
  await page.locator("#clearNo").click();
  await page.locator("#changeDatesBtn").click();
  await expect(page.locator("#dateOverlay")).toBeVisible();
});

test("a chosen show: Buy tickets is the solid button, Remove is quiet and still removes", async ({ page }) => {
  await openPlanner(page);
  await page.locator('button.pc-slot.empty[data-slot="evening"]').filter({ hasText: /Choose/ }).first().click();
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  for (const id of ["#duplicateYes", "#tightYes"]) {
    const d = page.locator(id);
    if (await d.isVisible().catch(() => false)) await d.click();
  }
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  await page.locator("button.pc-slot.filled").first().click();
  const card = page.locator("#pcList .show-card").filter({ has: page.locator("button.pick.selected") });
  const buy = card.locator(".buy-link");
  const remove = card.locator("button.pick.selected");
  await expect(buy).toHaveText("Buy tickets ↗");
  await expect(remove).toHaveText("✕ Remove");
  await expect(remove).toHaveAccessibleName(/^Remove/);
  const look = loc => loc.evaluate(el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, color: s.color }; });
  const b = await look(buy), r = await look(remove);
  expect(b.bg, "Buy tickets is filled").not.toBe("rgba(0, 0, 0, 0)");
  expect(b.color).toBe("rgb(255, 255, 255)");
  expect(r.bg, "Remove has no fill").toBe("rgba(0, 0, 0, 0)");
  await remove.click();
  await expect(page.locator("#pcList button.pick.selected")).toHaveCount(0);
});

test("the dates window keeps Continue on screen once both dates are chosen", async ({ page }) => {
  await pickDates(page);
  const btn = page.locator("#continueBtn");
  await expect(btn).toBeVisible();
  const b = await box(btn);
  expect(b.top, "Continue is on the screen without scrolling").toBeGreaterThanOrEqual(0);
  expect(b.bottom).toBeLessThanOrEqual(b.vh + 1);
  // "Tap" on a touch screen, "Click" with a mouse.
  const touch = await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches);
  await expect(page.locator("#pickerHintText")).toContainText(touch ? "or tap a date to start over" : "or click a date to start over");
});

// Start screen "D" (15 Dec 2026): on a phone the city cards, the two tabs, the whole month and the
// Plan button fit on the first screen, so a visitor can plan without scrolling.
test("the start screen: cities, both tabs, the month and the Plan button are on the first screen", async ({ page }) => {
  await page.goto("/");
  const { start, end } = await pickStartDates(page, { city: "london" });
  // Picking may have turned the month; go back to the top as a visitor would see it.
  await page.locator("#mhBody").evaluate(el => { el.scrollTop = 0; (el.closest(".mh-scroll") || el).scrollTop = 0; });
  for (const sel of ['button.mh-city[data-city="broadway"]', "#mhTabShow", "#mhCal", "#mhPlanBtn"]) {
    const b = await box(page.locator(sel));
    expect(b.bottom, `${sel} is on the first screen`).toBeLessThanOrEqual(b.vh + 1);
  }
  await expect(page.locator("#mhPlanBtn")).toContainText(`${start.getDate()}–${end.getDate()}`);
});
