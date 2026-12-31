// Search inside a slot's list of shows (Yuval, 30 Dec 2026): "when you press for example evening or any
// other opening you get a list of shows, I need there also search to make it easy". The same box is in
// the calendar's pop-up (#pc…) and in the Day by day list (#dbd…). See calendar-planner.js.
import { test, expect, planFromStart, START_TITLE, LOCAL } from "./fixtures.js";
import { sampleSchedule } from "./sample-schedule.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

async function openPlanner(page, startButton = "London · West End") {
  await page.goto("/");
  await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
  await page.getByRole("button", { name: startButton, exact: true }).click();
  await planFromStart(page);
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}
// Opens an empty slot of that kind in the calendar ("pc") or in Day by day ("dbd"): the one on `date`,
// or the first one of the trip.
async function openSlot(page, view, slot, date) {
  if (view === "dbd") {
    await page.locator("#scheduleTab").click();
    if (date) await page.locator("#dayStrip .day-btn").nth(await page.evaluate(d => days().indexOf(d), date)).click();
  }
  await page.locator(`${view === "pc" ? "#planCal" : "#dbd"} button.pc-slot.empty[data-slot="${slot}"]${date ? `[data-date="${date}"]` : ""}`).first().click();
  await expect(page.locator(`#${view}Search`)).toBeVisible();
  await expect(cards(page, view).first()).toBeVisible();
}
// The trip day with the most shows in that slot, by the calendar's own "Choose · 25 shows" (the first
// one when equal). A live trip can start on a thin day: on Sunday 10 January 2027 London had one evening
// musical, and one show leaves nothing to filter (31 Dec 2026, six failures on the live site).
async function busiestDay(page, slot) {
  const list = await page.locator(`#planCal button.pc-slot.empty[data-slot="${slot}"]`).evaluateAll(bs => bs.map(b => ({ date: b.dataset.date, n: Number((b.textContent.match(/(\d+) shows?/) || [])[1] || 0) })));
  return list.reduce((best, x) => (x.n > best.n ? x : best)).date;
}
// A slot that is still open: on `date` when there is one, otherwise on another day of the trip. A day
// can have evening shows only, so once its evening is filled nothing is left to press there (31 Dec
// 2026: New York, day by day, three failures on the live site).
async function nextSlot(page, date) {
  const open = await page.locator("#planCal button.pc-slot.empty").evaluateAll(bs => bs.map(b => ({ date: b.dataset.date, slot: b.dataset.slot })));
  expect(open.length, "no open slot left on the whole trip").toBeGreaterThan(0);
  return open.find(x => x.date === date) || open[0];
}
const cards = (page, view) => page.locator(`#${view}List .show-card`).filter({ visible: true });
const titles = (page, view) => cards(page, view).locator(".show-title").evaluateAll(l => l.map(x => x.dataset.show));
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.getElementById("pcOverlay").scrollWidth <= window.innerWidth + 1);

for (const startButton of ["London · West End", "New York · Broadway"]) for (const view of ["pc", "dbd"]) {
  test(`${startButton}, ${view === "pc" ? "calendar" : "day by day"}: typing filters the slot's list, and choosing fills the slot`, async ({ page }) => {
    // The sample schedule gets the thin days of a real trip too (see busiestDay and nextSlot). In New
    // York the day with the most evening shows has no matinee; in London it has one.
    if (LOCAL) await thinDays(page, { eveningOnly: startButton.startsWith("New York") });
    await openPlanner(page, startButton);
    const day = await busiestDay(page, "evening");
    await openSlot(page, view, "evening", day);
    const box = page.locator(`#${view}Search`), all = await titles(page, view);
    expect(all.length).toBeGreaterThan(1);

    // The last show of the list is found without scrolling to it.
    const want = all[all.length - 1], title = await page.evaluate(n => cleanShowTitle(n), want);
    await box.fill(title);
    await expect.poll(async () => (await titles(page, view)).length).toBeLessThan(all.length);
    expect(await titles(page, view)).toContain(want);
    expect(await fits(page), "wider than the screen while searching").toBe(true);

    // Clear brings the whole list back.
    await page.locator(`#${view}SearchClear`).click();
    await expect(box).toHaveValue("");
    await expect(cards(page, view)).toHaveCount(all.length);

    await box.fill(title);
    await page.locator(`#${view}List button.pick[data-name=${JSON.stringify(want)}]`).first().click();
    await expect(box).toBeHidden();
    const host = view === "pc" ? "#planCal" : "#dbd";
    await expect(page.locator(`${host} button.pc-slot.filled[data-slot="evening"]`)).toContainText(title);

    // The next slot starts with an empty box and its whole list.
    const next = await nextSlot(page, day);
    await openSlot(page, view, next.slot, next.date);
    await expect(box).toHaveValue("");
    await expect(cards(page, view)).toHaveCount(await page.locator(`#${view}List .show-card`).count());
  });
}

test("the box stays in reach on a long list, and its results stay above a phone's keyboard", async ({ page, isMobile }) => {
  test.skip(!LOCAL, "uses its own long list of shows");
  await longList(page);
  await openPlanner(page);
  for (const view of ["pc", "dbd"]) {
    await openSlot(page, view, "evening");
    const box = page.locator(`#${view}Search`);
    // On a phone the list must not open under a keyboard; with a mouse the box is ready to type in.
    if (isMobile) await expect(box).not.toBeFocused(); else await expect(box).toBeFocused();

    await cards(page, view).last().scrollIntoViewIfNeeded();
    await expect(box).toBeInViewport();
    await box.click();
    await box.pressSequentially("wicked");
    await expect(cards(page, view)).toHaveCount(1);
    // A phone's keyboard takes about the lower half of the screen.
    const half = await page.evaluate(() => window.innerHeight / 2);
    const b = await box.boundingBox(), first = await cards(page, view).first().boundingBox();
    if (isMobile) {
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height).toBeLessThan(half);
      expect(first.y + first.height).toBeLessThan(half);
    }
    await page.locator(view === "pc" ? "#pcClose" : "#dbdBack").click();
  }
});

test("a show that plays at another time of the trip is one tap away", async ({ page }) => {
  test.skip(!LOCAL, "changes the sample schedule");
  // Hamilton plays only on the first day's matinee and the last day's evening.
  await page.context().route("**/api/schedule?**", route => {
    const q = new URL(route.request().url()).searchParams, s = sampleSchedule(q.get("city"), q.get("start"), q.get("end"));
    const dates = Object.keys(s.schedule);
    dates.forEach((d, i) => { s.schedule[d] = s.schedule[d].filter(([n, t]) => n !== "Hamilton" || (i === 0 && t === "14:30") || (i === dates.length - 1 && t === "19:30")); });
    return route.fulfill({ json: s });
  });
  await openPlanner(page);
  for (const view of ["pc", "dbd"]) {
    await openSlot(page, view, "evening");
    await page.locator(`#${view}Search`).fill("hamilton");
    await expect(cards(page, view)).toHaveCount(0);
    const go = page.locator(`#${view}Msg button.sl-go`);
    await expect(page.locator(`#${view}Msg`)).toContainText("Hamilton isn't in this list, but it plays on your trip");
    await expect(go).toHaveCount(2);
    await expect(go.first()).toContainText("Same day · Matinee 14:30");
    await go.first().click();
    await expect(page.locator(view === "pc" ? "#pcModalTitle" : "#dbdTitle")).toContainText("Matinee");
    expect(await titles(page, view)).toEqual(["Hamilton"]);
    await expect(page.locator(`#${view}Msg`)).toBeHidden();
    await page.locator(view === "pc" ? "#pcClose" : "#dbdBack").click();
  }
  // The other day, from Day by day: the day changes with it.
  await openSlot(page, "dbd", "evening");
  await page.locator("#dbdSearch").fill("hamilton");
  const last = page.locator("#dbdMsg button.sl-go").last(), date = await last.getAttribute("data-date");
  await last.click();
  await expect(page.locator("#dbdTitle")).toContainText("Evening");
  expect(await page.evaluate(() => state.active)).toBe(date);
  expect(await titles(page, "dbd")).toEqual(["Hamilton"]);
});

test("a show hidden by the filter can be brought back; one that isn't playing gets a clear answer", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule, which has only four London shows");
  await openPlanner(page);
  await openSlot(page, "pc", "evening");
  const box = page.locator("#pcSearch"), msg = page.locator("#pcMsg");

  await box.fill("mousetrap");
  await expect(msg).toContainText("The Mousetrap plays then, but “Plays” is switched off");
  await msg.locator("button.sl-kind").click();
  await expect(box).toHaveValue("mousetrap");
  await expect.poll(() => titles(page, "pc")).toEqual(["The Mousetrap"]);
  await expect(msg).toBeHidden();

  await page.evaluate(() => { state.excluded[state.city].add("Wicked"); renderDay(); });
  await box.fill("wicked");
  await expect(msg).toContainText("Wicked plays then, but you unticked it in the filter");
  await msg.locator("button.sl-tick").click();
  await expect.poll(() => titles(page, "pc")).toEqual(["Wicked"]);

  await box.fill("aladdin");
  await expect(msg).toContainText("Aladdin plays in New York; this plan is for London");
  await box.fill("zzqqxx");
  await expect(msg).toContainText("No show called “zzqqxx”");
  await expect(cards(page, "pc")).toHaveCount(0);
  await box.fill("phantom");
  await expect(msg).toContainText("The Phantom of the Opera has no performances listed on your dates");
  await page.locator("#pcDates").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  await expect(page.locator("#pcOverlay")).toBeHidden();
});

test("Escape clears the search first, then closes the list; a redraw keeps what was typed", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule");
  await openPlanner(page);
  for (const view of ["pc", "dbd"]) {
    await openSlot(page, view, "evening");
    const box = page.locator(`#${view}Search`);
    await box.click();
    await box.pressSequentially("w"); // one letter already narrows the list
    await expect.poll(() => titles(page, view)).toEqual(["Wicked"]);
    await page.evaluate(() => renderDay()); // prices or ticket links arriving redraw the lists
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("w");
    expect(await titles(page, view)).toEqual(["Wicked"]);
    await page.keyboard.press("Escape");
    await expect(box).toHaveValue("");
    await expect(cards(page, view)).toHaveCount(3);
    await page.keyboard.press("Escape");
    await expect(box).toBeHidden();
  }
});

// Thirty more evening shows, so the list is longer than any screen.
async function longList(page) {
  await page.context().route("**/api/schedule?**", route => {
    const q = new URL(route.request().url()).searchParams, s = sampleSchedule(q.get("city"), q.get("start"), q.get("end"));
    for (let i = 1; i <= 30; i++) {
      s.shows.push({ name: `Sample Musical ${i}`, venue: "Sample Theatre", ticketUrl: "", sourceTicketUrl: "", infoUrl: "", kind: "musical" });
      for (const d of Object.keys(s.schedule)) s.schedule[d].push([`Sample Musical ${i}`, "19:30", {}]);
    }
    return route.fulfill({ json: s });
  });
}

// Only one musical on the first evening of the trip, as on a real Sunday; with `eveningOnly`, no matinee
// on the second day, as on a real Monday or Tuesday.
async function thinDays(page, { eveningOnly }) {
  await page.context().route("**/api/schedule?**", route => {
    const q = new URL(route.request().url()).searchParams, s = sampleSchedule(q.get("city"), q.get("start"), q.get("end"));
    const [first, second] = Object.keys(s.schedule);
    s.schedule[first] = s.schedule[first].filter(([n, t]) => t !== "19:30" || n === "Wicked");
    if (eveningOnly) s.schedule[second] = s.schedule[second].filter(([, t]) => t === "19:30");
    return route.fulfill({ json: s });
  });
}
