// "Make it a gift" (Christmas 2026): after Finish planning, a giver can print a card for the trip.
// The site sells no tickets, so the flow must say that plainly: buy from the ticket seller first,
// mark the shows as booked, then print. The card shows the booked shows, has no ticket links, and
// says it is not a ticket. A promise ("IOU") card is offered for givers who haven't picked dates.
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

const CITIES = [
  { startButton: "London · West End", area: "West End", going: "You're going to the West End!", promise: "A theatre trip to the West End" },
  { startButton: "New York · Broadway", area: "Broadway", going: "You're going to Broadway!", promise: "A theatre trip to Broadway" },
];

async function openPlanner(page, city) {
  await page.goto("/");
  await page.getByRole("button", { name: city.startButton, exact: true }).click();
  await page.locator("button.mh-card:not(.mh-feature)").click();
  await expect(page.locator("#continueBtn")).toContainText(city.area);
  const { start, end } = tripDates();
  if (start.getMonth() !== new Date().getMonth()) await page.locator("#pickerNext").click();
  const day = n => page.locator("button.picker-day:not(.past-date)").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) });
  await day(start.getDate()).click();
  await day(end.getDate()).click();
  await page.locator("#continueBtn").click();
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}

async function chooseShow(page, slot, avoid = []) {
  await page.locator(`button.pc-slot.empty[data-slot="${slot}"]`).filter({ hasText: /Choose/ }).first().click();
  await expect(page.locator("#pcModalTitle")).toBeVisible();
  const picks = page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true });
  await expect(picks.first()).toBeVisible();
  const names = await picks.evaluateAll(bs => bs.map(b => b.dataset.name));
  let index = names.findIndex(n => !avoid.includes(n));
  if (index < 0) index = 0;
  await picks.nth(index).click();
  await expect(page.locator("#pcModalTitle")).toBeHidden();
  return names[index];
}

for (const city of CITIES) {
  test(`${city.area}: make a gift card for a booked trip, and a promise card`, async ({ page }) => {
    await openPlanner(page, city);
    const matinee = await chooseShow(page, "matinee");
    await chooseShow(page, "evening", [matinee]);
    await page.locator("#finishBtn").click();
    await page.locator("#finishYes").click();
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

    // The entry point says the tickets come from the seller, not from us.
    const entry = page.locator(".gift-entry");
    await expect(entry).toContainText("Giving this trip as a gift?");
    await expect(entry).toContainText("we don't sell tickets");
    await page.locator("#giftBtn").click();

    // How it works, in order: buy from the seller, mark as booked, print.
    const dialog = page.locator(".gift-modal");
    await expect(page.locator("#giftTitle")).toHaveText("Give this trip as a gift");
    const how = dialog.locator(".gift-how li");
    await expect(how).toHaveCount(3);
    await expect(how.nth(0)).toContainText("Buy the tickets from the ticket seller");
    await expect(how.nth(0)).toContainText("doesn't sell tickets");
    await expect(how.nth(1)).toContainText("Mark each show as booked");
    await expect(how.nth(2)).toContainText("It is not a ticket");

    // Nothing booked yet: the giver is told to book first, and an empty card can't be printed.
    await expect(dialog.locator('input[name="giftMode"][value="trip"]')).toBeChecked();
    await expect(dialog.locator(".gift-none")).toContainText("None of these shows is marked as booked yet");
    await expect(dialog.locator(".gift-shows li")).toHaveCount(2);
    await expect(dialog.locator(".gift-status.no")).toHaveCount(2);
    await expect(dialog.locator(".gift-shows input[type=checkbox]:checked")).toHaveCount(0);
    await expect(page.locator("#giftWarn")).toHaveText("Tick at least one show to put it on the card.");
    await expect(page.locator("#giftPrint")).toBeDisabled();

    // "Book it first" opens the usual Buy tickets box, on top of this dialog; the giver can come back.
    await dialog.locator(".gift-book").first().click();
    await expect(page.locator("#leaveTitle")).toBeVisible();
    const go = dialog.page().locator("#leaveSellers a").first();
    expect(new URL(await go.getAttribute("href"), page.url()).pathname).toBe("/go");
    await page.locator("#leaveStay").click();
    await expect(page.locator("#leaveTitle")).toBeHidden();
    await expect(page.locator("#giftTitle")).toBeVisible();

    // Mark the first show as booked from here: it goes on the card and the booking list agrees.
    const first = dialog.locator(".gift-shows li").first();
    const firstName = (await first.locator("b").textContent()).trim();
    await first.locator(".gift-mark").click();
    await expect(dialog.locator(".gift-shows li").first().locator(".gift-status.ok")).toHaveText("✓ Booked");
    await expect(dialog.locator(".gift-shows li").first().locator("input[type=checkbox]")).toBeChecked();
    await expect(dialog.locator(".gift-none")).toHaveCount(0);
    await expect(page.locator("#bookList .book-badge").first()).toContainText("Booked");

    const card = page.locator("#giftPreview .gift-card");
    await expect(card.locator(".gc-head")).toHaveText(city.going);
    await expect(card.locator(".gc-shows li")).toHaveCount(1);
    await expect(card.locator(".gc-show")).toContainText(firstName);
    await expect(card.locator(".gc-when")).toContainText(/\d{1,2}:\d{2}/);
    await expect(card.locator(".gc-note")).toContainText("This card is not a ticket");
    await expect(card.locator(".gc-note")).toContainText("from the ticket seller");
    await expect(card.locator("a")).toHaveCount(0); // no buy links on a present
    await expect(page.locator("#giftWarn")).toBeHidden();
    await expect(page.locator("#giftPrint")).toBeEnabled();

    // Ticking a show that isn't booked warns the giver to book it before giving the card.
    await dialog.locator(".gift-shows li").nth(1).locator("input[type=checkbox]").check();
    await expect(card.locator(".gc-shows li")).toHaveCount(2);
    await expect(page.locator("#giftWarn")).toContainText("not marked as booked");
    await expect(page.locator("#giftWarn")).toContainText("before you give the card");
    await dialog.locator(".gift-shows li").nth(1).locator("input[type=checkbox]").uncheck();
    await expect(page.locator("#giftWarn")).toBeHidden();

    // The giver's words appear on the card.
    await page.locator("#giftTo").fill("Mum");
    await page.locator("#giftFrom").fill("Dan");
    await page.locator("#giftMsg").fill("Happy Christmas!");
    await expect(card.locator(".gc-to")).toHaveText("For Mum");
    await expect(card.locator(".gc-from")).toHaveText("With love from Dan");
    await expect(card.locator(".gc-msg")).toHaveText("Happy Christmas!");

    // Printing prints only the card.
    await page.evaluate(() => {
      window.print = () => {
        const area = document.getElementById("giftPrintArea");
        window.__printed = { html: area ? area.innerHTML : "", cls: document.body.classList.contains("printing-gift") };
      };
    });
    await page.locator("#giftPrint").click();
    const printed = await page.evaluate(() => window.__printed);
    expect(printed.cls).toBe(true);
    expect(printed.html).toContain(firstName.replace(/&/g, "&amp;").replace(/'/g, "&#39;"));
    expect(printed.html).toContain("This card is not a ticket");
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => document.body.classList.add("printing-gift"));
    await expect(page.locator("#giftPrintArea .gift-card")).toBeVisible();
    expect(await page.locator("#finishOverlay").evaluate(el => getComputedStyle(el).visibility)).toBe("hidden");
    await page.evaluate(() => document.body.classList.remove("printing-gift"));
    await page.emulateMedia({ media: "screen" });

    // A promise card for a giver who hasn't chosen dates.
    await dialog.locator('label:has(input[value="iou"])').click();
    await expect(page.locator("#giftTrip")).toBeHidden();
    await expect(card.locator(".gc-head")).toHaveText(city.promise);
    await expect(card.locator(".gc-iou")).toContainText("we'll pick the dates together");
    await expect(card.locator(".gc-note")).toContainText("a promise, not a ticket");
    await page.locator("#giftWhen").fill("Spring 2027");
    await expect(card.locator(".gc-iou-when")).toHaveText("Spring 2027");
    await expect(card.locator(".gc-to")).toHaveText("For Mum");
    await expect(page.locator("#giftPrint")).toBeEnabled();

    await page.locator("#giftClose").click();
    await expect(page.locator("#giftTitle")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  });
}
