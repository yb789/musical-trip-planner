// A saved plan whose trip is over starts fresh (Yuval, 10 Dec 2026: "If you go to the app and there is
// a pre plan but it's for a date or dates that are already passed it needs to start fresh and not
// continue from that plan"). Since 11 Dec 2026 (Yuval: "old plan or old selections that are overdue to be
// erased") a plan that is still ahead loses its past performances too: anything chosen for a day before
// today is removed when the site opens, and a trip under way starts from today. Today's shows stay.
import { test, expect, planFromStart, START_TITLE } from "./fixtures.js";

const WELCOME = START_TITLE;

// Dates counted from the browser's own today, as the site counts them.
const dayIn = (page, n) => page.evaluate(n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }, n);

// Saves the plan, then opens the site again in the same visit (so the start screen shows, not the
// "You already have a plan" question, which resume-plan.spec.js covers).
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
const stored = page => page.evaluate(() => ({
  live: JSON.parse(localStorage.getItem("musicalPlannerLive") || "{}"),
  trip: JSON.parse(localStorage.getItem("musicalPlannerTrip") || "null"),
}));

test("a saved plan for a trip that is over is cleared: the planner starts fresh", async ({ page }) => {
  await seedPlan(page, { choiceDays: [-12, -11, -10], tripStart: -12, tripEnd: -10 });
  // No "Welcome back … Continue your plan" on the start screen.
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toHaveCount(0);
  const s = await stored(page);
  expect(s.trip).toBeNull();
  expect(s.live.choices).toEqual({ london: {}, broadway: {} });
  expect(s.live.excluded).toEqual({ london: [], broadway: [] });
  // The old trip's days are not marked on the start screen's calendar, and planning a new trip
  // does not ask to keep selections from a previous visit either.
  await expect(page.locator("#mhCal button.mh-day.start")).toHaveCount(0);
  await planFromStart(page);
  await expect(page.locator("#savedNotice")).toBeHidden();
  await expect(page.locator("#resumeTripBtn")).toHaveCount(0);
});

test("a trip still under way keeps today's show; yesterday's is erased and the trip starts today", async ({ page }) => {
  // Changed 11 Dec 2026: this test used to expect yesterday's show to stay ("2 chosen performances").
  await seedPlan(page, { choiceDays: [-1, 0], tripStart: -1, tripEnd: 1 });
  const note = page.locator(".mh-note").filter({ hasText: "Welcome back" });
  await expect(note).toContainText("1 chosen performance saved");
  await expect(note.getByRole("button", { name: "Continue your plan" })).toBeVisible();
  const today = await dayIn(page, 0);
  const s = await stored(page);
  expect(Object.keys(s.live.choices.london)).toEqual([today]);
  expect(s.live.excluded.london).toEqual(["Hamilton"]); // the plan itself is kept: only past days go
  expect(s.trip.start).toBe(today);
  expect(s.trip.end).toBe(await dayIn(page, 1));
  // "Resume my trip" in the date dialog offers the trip from today, not from yesterday.
  await note.getByRole("button", { name: "Continue your plan" }).click();
  const label = await page.evaluate(() => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
  await expect(page.locator("#resumeTripBtn")).toContainText(`London, ${label} –`);
});

test("a plan with a show still to come keeps only that show; a remembered trip that ended is forgotten", async ({ page }) => {
  // Changed 11 Dec 2026: this test used to expect the past show to stay too ("2 chosen performances").
  await seedPlan(page, { choiceDays: [-3, 5], tripStart: -4, tripEnd: -3 });
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toContainText("1 chosen performance saved");
  const s = await stored(page);
  expect(Object.keys(s.live.choices.london)).toEqual([await dayIn(page, 5)]);
  expect(s.trip).toBeNull();
});

test("a plan that is all ahead is left exactly as it was", async ({ page }) => {
  await seedPlan(page, { choiceDays: [2, 3], tripStart: 2, tripEnd: 3 });
  await expect(page.locator(".mh-note").filter({ hasText: "Welcome back" })).toContainText("2 chosen performances");
  const s = await stored(page);
  expect(Object.keys(s.live.choices.london).sort()).toEqual([await dayIn(page, 2), await dayIn(page, 3)]);
  expect(s.trip.start).toBe(await dayIn(page, 2));
});
