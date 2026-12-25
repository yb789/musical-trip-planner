// Getting back to a clean start screen (bug found 28 Nov 2026: in the middle of a plan there was no
// way back). Reopening the site soon after finishing jumps straight into "Your plan is ready", whose
// only exit was "Return to planner"; the planner had no link to the start screen; and the start
// screen offered only "Continue your plan", never a fresh start.
import { test, expect, tripDates, planFromStart, START_TITLE, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });
const WELCOME = START_TITLE;

async function planOneShowAndFinish(page) {
  await page.goto("/");
  await planFromStart(page);
  await page.locator('button.pc-slot.empty[data-slot="matinee"]').filter({ hasText: /Choose/ }).first().click({ timeout: SCHEDULE_WAIT });
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
}

test("from 'Your plan is ready' and from the planner there is a way back to the start screen", async ({ page }) => {
  await planOneShowAndFinish(page);
  // Reopening the site lands in "Your plan is ready" again; it now has a way to the start screen.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await page.getByRole("button", { name: "Start screen" }).click();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeHidden();
  // Having gone to the start screen, reopening the site no longer jumps back into the plan.
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);

  // The planner itself links to the start screen.
  // "Continue your plan" reopens the saved trip itself since 25 Dec 2026 (it used to stop at the dates window).
  await page.locator('.mh-note button[data-act="know"]').click();
  await expect(page.locator("#dateOverlay")).toBeHidden();
  const home = page.getByRole("link", { name: /Start screen/ });
  await expect(home).toBeVisible();
  await home.click();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
});

test("the start screen can start a new plan, leaving a clean start screen", async ({ page }) => {
  await planOneShowAndFinish(page);
  await page.goto("/#/start");
  // The saved-plan note (its text changes to the question, so find it by its buttons).
  const note = page.locator(".mh-note").filter({ has: page.locator('[data-act="know"], [data-act^="startover"]') });
  await expect(note).toContainText("Welcome back");
  await note.getByRole("button", { name: "Start a new plan" }).click();
  // Asks first, and says the tickets are not affected.
  await expect(note).toContainText("your tickets are not affected");
  await note.getByRole("button", { name: "Keep my plan" }).click();
  await expect(note.getByRole("button", { name: "Continue your plan" })).toBeVisible();
  await note.getByRole("button", { name: "Start a new plan" }).click();
  await note.getByRole("button", { name: "Yes, start over" }).click();
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("musicalPlannerTrip"))).toBeNull();
  // A clean start: reopening shows the start screen with nothing saved.
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.locator(".mh-note")).toHaveCount(0);
});

// Every "start over" lands on the start screen with no dates chosen (17 Dec 2026, Yuval: "when you
// are at a place in the app that you ask to start over the user should get to the home screen with
// no dates selected"). Before this, "Start a new plan" on the "You already have a plan" screen left
// the old trip marked on the calendar, the start screen's own "Start a new plan" kept the planner's
// dates in memory (so they came back), and the planner's "Clear all selections" and the date
// window's "Start fresh" cleared the shows but stayed in the planner with the same dates.
async function expectCleanStart(page) {
  await expect(page.locator("#helperOverlay")).toBeVisible();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  expect(new URL(page.url()).hash).toBe("#/start");
  await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
  // No day marked on the calendar, and the Plan button still asks for the first day.
  await expect(page.locator('#mhCal button.mh-day[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator("#mhPlanBtn")).toBeDisabled();
  await expect(page.locator("#mhPlanBtn")).toContainText(/your first day/i);
  // Nothing left behind: no windows open over it, no shows, no trip, no planner dates.
  for (const id of ["#dateOverlay", "#clearOverlay", "#finishOverlay"]) await expect(page.locator(id)).toBeHidden();
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toHaveCount(0);
  const left = await page.evaluate(() => {
    const live = JSON.parse(localStorage.getItem("musicalPlannerLive") || "{}");
    const shows = Object.values(live.choices || {}).flatMap(c => Object.values(c || {})).flatMap(d => Object.values(d || {})).filter(v => v && v.name).length;
    return { shows, trip: localStorage.getItem("musicalPlannerTrip"), start: state.start || "", end: state.end || "" };
  });
  expect(left).toEqual({ shows: 0, trip: null, start: "", end: "" });
  // The trip does not come back on the next visit either.
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.locator('#mhCal button.mh-day[aria-pressed="true"]')).toHaveCount(0);
  await expect(page.locator("#mhPlanBtn")).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem("musicalPlannerTrip"))).toBeNull();
}

async function planOneShow(page) {
  await page.goto("/");
  await planFromStart(page);
  await page.locator('button.pc-slot.empty[data-slot="matinee"]').filter({ hasText: /Choose/ }).first().click({ timeout: SCHEDULE_WAIT });
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
}

test("start over from the start screen's welcome card: no dates left", async ({ page }) => {
  await planOneShow(page);
  await page.locator(".home-link").click();
  const note = page.locator(".mh-note").filter({ has: page.locator('[data-act="know"], [data-act^="startover"]') });
  await note.getByRole("button", { name: "Start a new plan" }).click();
  await note.getByRole("button", { name: "Yes, start over" }).click();
  await expectCleanStart(page);
});

test("start over from 'You already have a plan': no dates left", async ({ page, context }) => {
  await planOneShow(page);
  // A new visit (a new tab) asks first.
  const tab = await context.newPage();
  await tab.goto("/");
  await expect(tab.locator("#mhTitle")).toHaveText("You already have a plan");
  await tab.getByRole("button", { name: "Start a new plan" }).click();
  await tab.getByRole("button", { name: "Yes, start over" }).click();
  await expectCleanStart(tab);
});

test("start over from the planner's ⋯ menu goes to the start screen with no dates", async ({ page }) => {
  await planOneShow(page);
  await page.locator("#ptMoreBtn").click();
  const btn = page.locator("#clearAllBtnTop");
  await expect(btn).toHaveText("Start over");
  await btn.click();
  // Asks first and says what happens; "No" keeps everything.
  await expect(page.locator("#clearOverlay")).toBeVisible();
  await expect(page.locator("#clearOverlay")).toContainText("start screen");
  await expect(page.locator("#clearOverlay")).toContainText("already bought stay with the ticket seller and are not affected");
  await page.locator("#clearNo").click();
  await expect(page.locator("#clearOverlay")).toBeHidden();
  await expect(page.locator("#helperOverlay")).toBeHidden();
  expect(await page.evaluate(() => !!(state.start && state.end))).toBe(true);
  await page.locator("#ptMoreBtn").click();
  await btn.click();
  await expect(page.locator("#clearYes")).toHaveText("Yes, start over");
  await page.locator("#clearYes").click();
  await expectCleanStart(page);
});

test("'Start fresh' in the trip dates window goes to the start screen with no dates", async ({ page }) => {
  await planOneShow(page);
  // A reload in the planner opens the trip dates window with its "keep them or start fresh?" notice.
  await page.reload();
  await expect(page.locator("#dateOverlay")).toBeVisible();
  await expect(page.locator("#savedNotice")).toBeVisible();
  await page.locator("#savedClear").click();
  await expectCleanStart(page);
});
