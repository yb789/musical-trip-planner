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
//  - Only the days with a show are shown (20 Dec 2026, Yuval: "when you show the final schedule
//    show only dates with shows scheduled"); days with nothing chosen are left out.
import { test, expect, tripDates, planFromStart, START_TITLE, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

async function openTrip(page) {
  await page.goto("/");
  await planFromStart(page);
  await expect(page.locator("button.pc-slot").first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}
// Chooses the first show of the first free slot of the given kind; returns what was chosen.
// With a date, chooses in that day's slot.
async function choose(page, slot, onDate) {
  const at = onDate ? `[data-date="${onDate}"]` : "";
  const b = page.locator(`button.pc-slot.empty[data-slot="${slot}"]${at}`).filter({ hasText: /Choose/ }).first();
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

  // Note that the animation started and Skip was shown at the moment it happens: on a slow machine it has
  // ended by itself before the checks below are done (GitHub's Safari run, 1 Jan 2027).
  await page.evaluate(() => {
    const el = document.getElementById("finishConfirm");
    new MutationObserver(() => {
      if (el.classList.contains("pr-playing")) window.__played = { skip: getComputedStyle(document.getElementById("prSkip")).display !== "none" };
    }).observe(el, { attributes: true, attributeFilter: ["class"] });
  });
  await page.locator("#finishBtn").click();
  const box = page.locator("#finishConfirm");
  await expect(page.getByRole("heading", { name: "Your trip at a glance" })).toBeVisible();
  await expect(page.locator("#prTrip")).toContainText(/London|New York/);
  // One box per day that has a show, and no box for a day with nothing chosen.
  const showDates = [...new Set([a.date, b.date])].sort();
  await expect(box.locator(".pr-day")).toHaveCount(showDates.length);
  expect(await box.locator(".pr-day").evaluateAll(els => els.map(e => e.dataset.date))).toEqual(showDates);
  // Each chosen show sits in its own day and slot, with its time.
  for (const c of [a, b]) {
    const card = box.locator(`.pr-day[data-date="${c.date}"] .pr-show[data-slot="${c.slot}"]`);
    await expect(card).toBeVisible();
    await expect(card).toContainText(c.time);
    await expect(card.locator(".pr-name")).toContainText(plain(c.name).split(" ")[0]);
  }
  await expect(box.locator(".pr-show")).toHaveCount(2);
  const days = new Set([a.date, b.date]).size;
  await expect(page.locator("#prSum")).toContainText(`2 shows on ${days} day${days === 1 ? "" : "s"}`);

  // It plays, then ends by itself within a few seconds.
  expect(await page.evaluate(() => window.__played)).toEqual({ skip: true });
  await expect(box).not.toHaveClass(/pr-playing/, { timeout: 6_000 });
  await expect(page.locator("#prSkip")).toBeHidden();

  // "Change something": back to the planner, nothing changed.
  await page.getByRole("button", { name: "← Change something" }).click();
  await expect(page.locator("#finishOverlay")).toBeHidden();
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(filledBefore);

  // Opening it again plays again; Skip shows it all at once. The page's timers are held from here until
  // both ways of skipping are done: on a slow machine the animation could end by itself before the click
  // landed, and the Skip button was gone (GitHub's Safari run, 23 Dec 2026). Now only the click can end it.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.locator("#finishBtn").click();
  await expect(box).toHaveClass(/pr-playing/);
  await expect(page.locator("#prSkip")).toBeVisible();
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
  await page.clock.resume();

  // "Looks good" goes on to booking and the PDF, as before.
  await page.getByRole("button", { name: /Looks good: tickets & PDF/ }).click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await expect(page.locator("#pdfBtn")).toBeVisible();
});

test("days with no show are left out of the trip at a glance", async ({ page }) => {
  await openTrip(page);
  // One show on the first trip day and one on the last; the day between stays empty. An evening show where
  // the day has one, else a matinee: which slots have shows depends on the weekday (on Monday 4 January
  // 2027 no London musical had a matinee, and the live test waited for one).
  const first = await page.locator("button.pc-slot[data-date]").first().getAttribute("data-date");
  const last = await page.locator("button.pc-slot[data-date]").last().getAttribute("data-date");
  expect(last > first).toBeTruthy();
  const slotOn = async date => {
    const open = page.locator(`button.pc-slot.empty[data-date="${date}"]`).filter({ hasText: /Choose/ });
    await expect(open.first()).toBeVisible();
    const slots = await open.evaluateAll(els => els.map(e => e.dataset.slot));
    return slots.includes("evening") ? "evening" : "matinee";
  };
  const a = await choose(page, await slotOn(first), first);
  const b = await choose(page, await slotOn(last), last);
  const all = [...new Set(await page.locator("button.pc-slot[data-date]").evaluateAll(els => els.map(e => e.dataset.date)))];
  const empty = all.filter(d => d !== first && d !== last);
  expect(empty.length).toBeGreaterThan(0);

  await page.locator("#finishBtn").click();
  const box = page.locator("#finishConfirm");
  await expect(page.getByRole("heading", { name: "Your trip at a glance" })).toBeVisible();
  expect(await box.locator(".pr-day").evaluateAll(els => els.map(e => e.dataset.date))).toEqual([first, last]);
  for (const d of empty) await expect(box.locator(`.pr-day[data-date="${d}"]`)).toHaveCount(0);
  await expect(box.locator(`.pr-day[data-date="${a.date}"] .pr-show[data-slot="${a.slot}"]`)).toBeVisible();
  await expect(box.locator(`.pr-day[data-date="${b.date}"] .pr-show[data-slot="${b.slot}"]`)).toBeVisible();
  // On a day with one show, its other slot is still said to be free.
  await expect(box.locator(`.pr-day[data-date="${first}"] .pr-free[data-slot="${a.slot === "evening" ? "matinee" : "evening"}"]`)).toBeVisible();
  await expect(page.locator("#prSum")).toContainText("2 shows on 2 days");
  // The heading still gives the whole trip, first day to last.
  await expect(page.locator("#prTrip")).toContainText(/London|New York/);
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
