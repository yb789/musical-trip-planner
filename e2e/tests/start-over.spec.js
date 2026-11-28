// Getting back to a clean start screen (bug found 28 Nov 2026: in the middle of a plan there was no
// way back). Reopening the site soon after finishing jumps straight into "Your plan is ready", whose
// only exit was "Return to planner"; the planner had no link to the start screen; and the start
// screen offered only "Continue your plan", never a fresh start.
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });
const WELCOME = "Welcome to your Musical Planner";

async function planOneShowAndFinish(page) {
  await page.goto("/");
  await page.locator("button.mh-card:not(.mh-feature)").click();
  const { start, end } = tripDates();
  if (start.getMonth() !== new Date().getMonth()) await page.locator("#pickerNext").click();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  await page.locator("#continueBtn").click();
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
  await page.locator('.mh-note button[data-act="know"]').click();
  await page.getByRole("button", { name: /^Resume my trip/ }).click();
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
