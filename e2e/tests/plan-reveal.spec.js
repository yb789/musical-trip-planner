// The trip as an animated calendar before tickets and PDF (10 Dec 2026, Yuval: "when you finish
// planning I want before the creation of the pdf a nice animated view of the plan as a schedule
// (diary) that shows the finished plan with the chosen shows in the correct places").
//  - "Finish planning" shows "Your trip at a glance": one box per trip day, each chosen show in
//    its own day and slot (with its time), free matinee / evening slots said plainly, a count.
//  - The days come in, then the shows drop in one by one; it ends by itself in a few seconds,
//    "Skip" or a tap on the calendar ends it at once, and with "reduce motion" nothing moves.
//  - "← Change something" goes back to the planner with the plan as it was; "Looks good" goes on
//    to "Your plan is ready" (booking, PDF, Excel) as "Yes, I'm finished" did.
//  - With no show chosen the old "Finish planning?" question stays.
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

async function openTrip(page) {
  await page.goto("/");
  await page.locator("button.mh-card:not(.mh-feature)").click();
  await expect(page.locator("#dateOverlay")).toBeVisible();
  const { start, end } = tripDates();
  if (start.getMonth() !== new Date().getMonth()) await page.locator("#pickerNext").click();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  await page.locator("#continueBtn").click();
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}
// Chooses the first show of the first free slot of the given kind; returns what was chosen.
async function choose(page, slot) {
  const b = page.locator(`button.pc-slot.empty[data-slot="${slot}"]`).filter({ hasText: /Choose/ }).first();
  const date = await b.getAttribute("data-date");
  await b.click();
  const pick = page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first();
  const name = await pick.getAttribute("data-name"), time = await pick.getAttribute("data-time");
  await pick.click();
  for (const id of ["#duplicateYes", "#tightYes"]) {
    const d = page.locator(id);
    if (await d.isVisible().catch(() => false)) await d.click();
  }
  await expect(page.locator("#pcOverlay")).toBeHidden();
  return { date, slot, name, time };
}
const plain = s => s.replace(/\s*\(.*?\)\s*/g, " ").trim();

test("Finish planning shows the trip as a calendar, each show in its day and slot", async ({ page }) => {
  await openTrip(page);
  const a = await choose(page, "matinee");
  const b = await choose(page, "evening");
  const filledBefore = await page.locator("button.pc-slot.filled").count();

  await page.locator("#finishBtn").click();
  const box = page.locator("#finishConfirm");
  await expect(page.getByRole("heading", { name: "Your trip at a glance" })).toBeVisible();
  await expect(page.locator("#prTrip")).toContainText(/London|New York/);
  // One box per trip day, in order.
  const { start, end } = tripDates();
  const n = Math.round((end - start) / 86_400_000) + 1;
  await expect(box.locator(".pr-day")).toHaveCount(n);
  // Each chosen show sits in its own day and slot, with its time.
  for (const c of [a, b]) {
    const card = box.locator(`.pr-day[data-date="${c.date}"] .pr-show[data-slot="${c.slot}"]`);
    await expect(card).toBeVisible();
    await expect(card).toContainText(c.time);
    await expect(card.locator(".pr-name")).toContainText(plain(c.name).split(" ")[0]);
  }
  await expect(box.locator(".pr-show")).toHaveCount(2);
  // A day with nothing chosen says its afternoon and evening are free.
  await expect(box.locator(".pr-free").first()).toBeVisible();
  const days = new Set([a.date, b.date]).size;
  await expect(page.locator("#prSum")).toContainText(`2 shows on ${days} day${days === 1 ? "" : "s"}`);

  // It plays, then ends by itself within a few seconds.
  await expect(box).toHaveClass(/pr-playing/);
  await expect(page.locator("#prSkip")).toBeVisible();
  await expect(box).not.toHaveClass(/pr-playing/, { timeout: 6_000 });
  await expect(page.locator("#prSkip")).toBeHidden();

  // "Change something": back to the planner, nothing changed.
  await page.getByRole("button", { name: "← Change something" }).click();
  await expect(page.locator("#finishOverlay")).toBeHidden();
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(filledBefore);

  // Opening it again plays again; Skip shows it all at once.
  await page.locator("#finishBtn").click();
  await expect(box).toHaveClass(/pr-playing/);
  await page.locator("#prSkip").click();
  await expect(box).not.toHaveClass(/pr-playing/);
  await expect(box.locator(".pr-show").first()).toHaveCSS("opacity", "1");
  await expect(box.locator(".pr-show").last()).toHaveCSS("opacity", "1");

  // A tap on the calendar does the same.
  await page.getByRole("button", { name: "← Change something" }).click();
  await page.locator("#finishBtn").click();
  await expect(box).toHaveClass(/pr-playing/);
  await box.locator(".pr-day").first().click();
  await expect(box).not.toHaveClass(/pr-playing/);

  // "Looks good" goes on to booking and the PDF, as before.
  await page.getByRole("button", { name: /Looks good: tickets & PDF/ }).click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await expect(page.locator("#pdfBtn")).toBeVisible();
});

test("with reduce motion set, the calendar does not move", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTrip(page);
  await choose(page, "matinee");
  await page.locator("#finishBtn").click();
  const box = page.locator("#finishConfirm");
  await expect(page.getByRole("heading", { name: "Your trip at a glance" })).toBeVisible();
  await expect(box.locator(".pr-show")).toHaveCount(1);
  expect(await box.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.locator("#prSkip")).toBeHidden();
  await expect(box.locator(".pr-show")).toHaveCSS("opacity", "1");
});

test("with no show chosen, Finish planning still asks the plain question", async ({ page }) => {
  await openTrip(page);
  await page.locator("#finishBtn").click();
  await expect(page.getByRole("heading", { name: "Finish planning?" })).toBeVisible();
  await expect(page.locator("#prCal")).toBeHidden();
  await expect(page.locator("#finishNo")).toHaveText("No, keep editing");
  await page.locator("#finishYes").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
});

test("the calendar fits a phone screen without sideways scrolling", async ({ page }) => {
  await openTrip(page);
  await choose(page, "matinee");
  await choose(page, "evening");
  await page.locator("#finishBtn").click();
  // End the animation with a tap on the calendar, not "Skip": on a slow runner the animation can end by
  // itself first, and Skip is then hidden (13 Dec 2026, Safari on CI). A tap works either way.
  await page.locator("#finishConfirm .pr-day").first().click();
  await expect(page.locator("#finishConfirm")).not.toHaveClass(/pr-playing/);
  const modal = page.locator("#finishOverlay .modal");
  const over = await modal.evaluate(m => m.scrollWidth - m.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
  const vw = await page.evaluate(() => document.documentElement.clientWidth);
  for (const card of await page.locator("#finishConfirm .pr-show").all()) {
    const r = await card.boundingBox();
    expect(r.x + r.width).toBeLessThanOrEqual(vw + 1);
  }
});
