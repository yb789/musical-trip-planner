// A way back from everything you open (10 Dec 2026, Yuval: "if you opened something and regret
// it, there should be an X to close it and get back to where you were").
//  - In the planner every window has the same ✕ in its top-right corner. It stays on screen while
//    a long window is scrolled (phones), and it does what the window's own No / Cancel / Close
//    does: nothing in the plan changes and you are back where you were.
//  - On the site pages (show, city, guide, about…) a "← Back" button returns to the page you came
//    from on this site; a page opened in a new tab from the planner gets "✕ Close" instead.
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });
const WELCOME = "Welcome to your Musical Planner";
const X = overlay => overlay.locator(".modal > .mx-close");

async function openDates(page) {
  await page.goto("/");
  await page.locator("button.mh-card:not(.mh-feature)").click();
  await expect(page.locator("#dateOverlay")).toBeVisible();
}
async function planOneShow(page) {
  await openDates(page);
  const { start, end } = tripDates();
  if (start.getMonth() !== new Date().getMonth()) await page.locator("#pickerNext").click();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  await page.locator("#continueBtn").click();
  await page.locator('button.pc-slot.empty[data-slot="matinee"]').filter({ hasText: /Choose/ }).first().click({ timeout: SCHEDULE_WAIT });
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(1);
}

test("the trip-dates window: ✕ goes back to the start screen before a trip exists", async ({ page }) => {
  await openDates(page);
  const x = X(page.locator("#dateOverlay"));
  await expect(x).toBeVisible();
  await expect(x).toHaveAccessibleName(/Close/);
  await x.click();
  await expect(page.locator("#dateOverlay")).toBeHidden();
  await expect(page.locator("#mhTitle")).toHaveText(WELCOME);
});

test("planner windows: ✕ closes each one and leaves the plan as it was", async ({ page }) => {
  await planOneShow(page);
  const range = await page.locator("#rangeLabel").textContent();

  // "Change dates", then pick other dates and change your mind: ✕ keeps the trip and the show.
  await page.locator("#changeDatesBtn").click();
  const dates = page.locator("#dateOverlay");
  await expect(dates).toBeVisible();
  await page.locator("button.picker-day:not(.past-date)").last().click();
  // The ✕ stays on screen when the long window is scrolled down (phones).
  await dates.evaluate(o => { o.scrollTop = o.scrollHeight; });
  await expect(X(dates)).toBeInViewport();
  await X(dates).click();
  await expect(dates).toBeHidden();
  await expect(page.locator("#rangeLabel")).toHaveText(range);
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(1);
  await expect(page.locator("#loadingOverlay")).toBeHidden();

  // "Finish planning?": ✕ = keep editing.
  await page.locator("#finishBtn").click();
  await expect(X(page.locator("#finishOverlay"))).toBeVisible();
  await X(page.locator("#finishOverlay")).click();
  await expect(page.locator("#finishOverlay")).toBeHidden();

  // "Your plan is ready": ✕ = back to the planner, from anywhere in the long window.
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  const ready = page.locator("#finishOverlay");
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await ready.evaluate(o => { o.scrollTop = o.scrollHeight; });
  await expect(X(ready)).toBeInViewport();

  // Buy tickets, opened from the plan: ✕ = stay and keep planning, nothing opens.
  await page.locator("button.book-seller").first().click();
  const leave = page.locator("#leaveOverlay");
  await expect(page.locator("#leaveTitle")).toBeVisible();
  const pages = page.context().pages().length;
  await X(leave).click();
  await expect(leave).toBeHidden();
  expect(page.context().pages().length).toBe(pages);
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

  // Make it a gift: ✕ = close the gift window, "Your plan is ready" is still there.
  await page.getByRole("button", { name: /Make it a gift/ }).first().click();
  const gift = page.locator("#giftOverlay");
  await expect(page.locator("#giftTitle")).toBeVisible();
  await X(gift).click();
  await expect(gift).toBeHidden();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

  await X(ready).click();
  await expect(ready).toBeHidden();
  await expect(page.locator("button.pc-slot.filled")).toHaveCount(1);

  // The small "are you sure?" windows have the ✕ too; it answers No.
  for (const [id, no] of [["duplicateOverlay", "duplicateNo"], ["deselectOverlay", "deselectNo"], ["clearOverlay", "clearNo"]]) {
    await expect(X(page.locator(`#${id}`)), id).toHaveCount(1);
    expect(await page.evaluate(([i, n]) => { let hit = false; const b = document.getElementById(n); const old = b.onclick; b.onclick = () => { hit = true; }; window.mhCloseX[i](); b.onclick = old; return hit; }, [id, no]), `${id} ✕ = ${no}`).toBe(true);
  }

  // Escape does the same as ✕.
  await page.locator("#changeDatesBtn").click();
  await expect(dates).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dates).toBeHidden();
  await expect(page.locator("#rangeLabel")).toHaveText(range);
});

test("site pages: ← Back returns to the page you came from on this site", async ({ page }) => {
  // Arriving from outside the site (or typing the address): no Back button.
  await page.goto("/london/");
  await expect(page.locator("#navBack")).toBeHidden();
  await page.locator("nav.sections a", { hasText: "Trip guides" }).click();
  await expect(page).toHaveURL(/\/guides\/$/);
  const back = page.locator("#navBack");
  await expect(back).toBeVisible();
  await expect(back).toHaveText("← Back");
  await back.click();
  await expect(page).toHaveURL(/\/london\/$/);
});

test("site pages: a page opened in a new tab from the planner offers ✕ Close", async ({ page: opener, baseURL }) => {
  let page = opener;
  // A new tab opened from a link on this site, as the planner and "Help me choose" open show pages.
  await page.goto("/london/");
  await page.evaluate(() => { const a = document.createElement("a"); a.href = "/guides/"; a.target = "_blank"; a.rel = "noopener"; a.id = "e2eNewTab"; a.textContent = "new tab"; document.body.prepend(a); });
  const [tab] = await Promise.all([page.waitForEvent("popup"), page.locator("#e2eNewTab").click()]);
  await tab.waitForLoadState();
  page = tab;
  const back = page.locator("#navBack");
  await expect(back).toBeVisible();
  await expect(back).toHaveText("✕ Close");
  await expect(back).toHaveAccessibleName(/Close this page/);
  // Closing a tab is up to the browser; if it stays open, the button goes back to the page that
  // opened it instead. Either way the visitor is back where they were.
  const closed = page.waitForEvent("close", { timeout: 15_000 }).then(() => "closed", () => null);
  const back2 = page.waitForURL(`${baseURL}/london/`, { timeout: 15_000 }).then(() => "back", () => null);
  // The tab may close while the click is still being reported; that is the expected result.
  await back.click().catch(err => { if (!page.isClosed()) throw err; });
  const outcome = await Promise.race([closed, back2].map(p => p.then(v => v || new Promise(() => {})))
    .concat(new Promise(ok => setTimeout(() => ok("neither"), 16_000))));
  expect(outcome).not.toBe("neither");
});
