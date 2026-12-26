// "You already have a plan" before the start screen (Yuval, 11 Dec 2026: "if you have a plan, when you come in
// the app it will ask you before you get to the main screen ... you have an already made plan, do you want that
// plan or a new one"). Asked once per visit (a new tab or a reopened app), not on a reload in the same tab, and
// only when the site opens on its start screen.
import { test, expect, START_TITLE } from "./fixtures.js";

const WELCOME = START_TITLE;
const ASK = "You already have a plan";

// Saves a London plan in this browser, then opens the site as a new visit (the tab's visit marker removed,
// as in a new tab or a reopened app).
async function seedAndOpen(page, { choiceDays = [1, 2], trip = [1, 2], booking = false, url = "/" } = {}) {
  await page.goto("/");
  await page.evaluate(({ choiceDays, trip, booking }) => {
    const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const choices = {};
    for (const n of choiceDays) choices[day(n)] = { evening: { name: "Wicked", time: "19:30", venue: "Apollo Victoria Theatre" } };
    localStorage.setItem("musicalPlannerLive", JSON.stringify({ city: "london", excluded: { london: [], broadway: [] }, choices: { london: choices, broadway: {} } }));
    if (trip) localStorage.setItem("musicalPlannerTrip", JSON.stringify({ city: "london", start: day(trip[0]), end: day(trip[1]), booking, at: booking ? Date.now() : 0 }));
    sessionStorage.removeItem("mtpVisitStarted");
  }, { choiceDays, trip, booking });
  await page.goto(url);
}

test("a new visit with a saved plan asks first; Continue opens the trip in the planner", async ({ page }) => {
  await seedAndOpen(page);
  await expect(page.locator("#mhTitle")).toHaveText(ASK);
  await expect(page.getByText("This browser saved 2 chosen performances from your last visit")).toBeVisible();
  const plan = page.locator(".mh-resume-city");
  await expect(plan).toHaveCount(1);
  await expect(plan).toContainText("London · West End");
  await expect(plan.locator("li")).toHaveCount(2);
  await expect(plan.locator("li").first()).toContainText("19:30");
  await expect(plan.locator("li").first()).toContainText("Wicked");
  // The start screen is not shown underneath yet.
  await expect(page.locator("#mhPlanBtn")).toHaveCount(0);

  await page.getByRole("button", { name: "Continue my plan" }).click();
  await expect(page.locator("#mhTitle")).toBeHidden();
  // Straight into the planner with the trip: the dates are not asked again.
  await expect(page.getByRole("link", { name: /Start screen/ })).toBeVisible();
  await expect(page.locator("#dateOverlay")).toBeHidden();
  const trip = await page.evaluate(() => JSON.parse(localStorage.getItem("musicalPlannerTrip")));
  expect(trip.city).toBe("london");
});

test("a reload in the same visit does not ask again", async ({ page }) => {
  await seedAndOpen(page);
  await expect(page.locator("#mhTitle")).toHaveText(ASK);
  await page.reload();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toContainText("2 chosen performances");
});

test("Start a new plan asks first, then clears the plan and shows a clean start screen", async ({ page }) => {
  await seedAndOpen(page);
  await page.getByRole("button", { name: "Start a new plan" }).click();
  await expect(page.getByText("your tickets are not affected")).toBeVisible();
  await page.getByRole("button", { name: "Keep my plan" }).click();
  await expect(page.locator("#mhTitle")).toHaveText(ASK);
  await expect(page.getByRole("button", { name: "Continue my plan" })).toBeVisible();

  await page.getByRole("button", { name: "Start a new plan" }).click();
  await page.getByRole("button", { name: "Yes, start over" }).click();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toHaveCount(0);
  const s = await page.evaluate(() => ({ live: JSON.parse(localStorage.getItem("musicalPlannerLive") || "{}"), trip: localStorage.getItem("musicalPlannerTrip") }));
  expect(s.trip).toBeNull();
  expect(s.live.choices || { london: {}, broadway: {} }).toEqual({ london: {}, broadway: {} });

  // Nothing is left to ask about on the next visit.
  await page.evaluate(() => sessionStorage.removeItem("mtpVisitStarted"));
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
});

test("a visit soon after leaving for the ticket sites asks first, then Continue opens 'Your plan is ready'", async ({ page }) => {
  await seedAndOpen(page, { booking: true });
  await expect(page.locator("#mhTitle")).toHaveText(ASK);
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeHidden();
  await page.getByRole("button", { name: "Continue my plan" }).click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
});

test("no question when nothing is saved, when only past shows were saved, or from a show page's planner link", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);

  // Only past shows: they are erased on the way in, so there is no plan to ask about.
  await seedAndOpen(page, { choiceDays: [-3, -2], trip: [-3, -2] });
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await expect(page.getByText(ASK)).toHaveCount(0);

  // A show page's "plan it" link opens the calendar for that show (25 Dec 2026), with the saved plan on top.
  await seedAndOpen(page, { url: "/?city=london&show=wicked#/plan" });
  await expect(page.getByText(ASK)).toHaveCount(0);
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await page.locator(".mh-welcome").getByRole("button", { name: "Continue your plan" }).click();
  await expect(page.locator("#mhTitle")).toBeHidden();
  await expect(page.locator("#dateOverlay")).toBeHidden();
  await expect(page.getByRole("link", { name: /Start screen/ })).toBeVisible();
});

test("back from a ticket site on the planner's address: 'Your plan is ready' reopens by itself; a show page's link wins over it", async ({ page }) => {
  await seedAndOpen(page, { booking: true, url: "/?city=london&show=wicked#/plan" });
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
  await page.waitForTimeout(1000);
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeHidden();
  await page.goto("about:blank");
  await seedAndOpen(page, { booking: true, url: "about:blank" });
  await page.goto("/#/plan");
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await expect(page.locator("#mhTitle")).toBeHidden();
});
