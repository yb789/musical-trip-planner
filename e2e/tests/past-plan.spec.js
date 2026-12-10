// A saved plan whose trip is over starts fresh (Yuval, 10 Dec 2026: "If you go to the app and there is
// a pre plan but it's for a date or dates that are already passed it needs to start fresh and not
// continue from that plan"). A trip that is still under way keeps its plan.
import { test, expect } from "./fixtures.js";

const WELCOME = "Welcome to your Musical Planner";

// Dates counted from the browser's own today, as the site counts them.
async function seedPlan(page, { choiceDays, tripStart, tripEnd }) {
  await page.goto("/");
  await page.evaluate(({ choiceDays, tripStart, tripEnd }) => {
    const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const choices = {};
    for (const n of choiceDays) choices[day(n)] = { evening: { name: "Wicked", time: "19:30" } };
    localStorage.setItem("musicalPlannerLive", JSON.stringify({ city: "london", excluded: { london: ["Hamilton"], broadway: [] }, choices: { london: choices, broadway: {} } }));
    localStorage.setItem("musicalPlannerTrip", JSON.stringify({ city: "london", start: day(tripStart), end: day(tripEnd), booking: false, at: 0 }));
  }, { choiceDays, tripStart, tripEnd });
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
}

test("a saved plan for a trip that is over is cleared: the planner starts fresh", async ({ page }) => {
  await seedPlan(page, { choiceDays: [-12, -11, -10], tripStart: -12, tripEnd: -10 });
  // No "Welcome back … Continue your plan" on the start screen.
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toHaveCount(0);
  const stored = await page.evaluate(() => ({
    live: JSON.parse(localStorage.getItem("musicalPlannerLive") || "{}"),
    trip: localStorage.getItem("musicalPlannerTrip"),
  }));
  expect(stored.trip).toBeNull();
  expect(stored.live.choices).toEqual({ london: {}, broadway: {} });
  expect(stored.live.excluded).toEqual({ london: [], broadway: [] });
  // The date dialog does not ask to keep selections from a previous visit either.
  await page.locator("button.mh-card:not(.mh-feature)").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  await expect(page.locator("#savedNotice")).toBeHidden();
  await expect(page.locator("#resumeTripBtn")).toHaveCount(0);
});

test("a trip still under way (ends today) keeps its plan", async ({ page }) => {
  await seedPlan(page, { choiceDays: [-2, -1], tripStart: -2, tripEnd: 0 });
  const note = page.locator(".mh-note").filter({ hasText: "Welcome back" });
  await expect(note).toContainText("2 chosen performances");
  await expect(note.getByRole("button", { name: "Continue your plan" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("musicalPlannerTrip"))).not.toBeNull();
});

test("a plan with a show still to come keeps its plan, even if the remembered trip dates are past", async ({ page }) => {
  await seedPlan(page, { choiceDays: [-3, 5], tripStart: -4, tripEnd: -3 });
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toContainText("2 chosen performances");
});
