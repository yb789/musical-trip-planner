// "Make it a gift" (Christmas 2026): a giver can save or print a card for the trip.
// The site sells no tickets, so the flow must say that plainly: the tickets come from the ticket
// seller. Each show on the card says whether it is booked and paid or only planned, to book
// together (5 Dec 2026). The card has no ticket links and says it is not a ticket. It is saved as a
// real PDF file, because the print window does nothing on many phones (5 Dec 2026). It can be made
// from the planner as soon as the dates are chosen (5 Dec 2026). A promise ("IOU") card is offered
// for givers who haven't picked dates.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, tripDates, planFromStart, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));

const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;
test.describe.configure({ timeout: LOCAL ? 60_000 : 360_000 });

const CITIES = [
  { startButton: "London · West End", area: "West End", going: "You're going to the West End!", promise: "A theatre trip to the West End" },
  { startButton: "New York · Broadway", area: "Broadway", going: "You're going to Broadway!", promise: "A theatre trip to Broadway" },
];

async function openPlanner(page, city, { from = "/", viaBanner = false } = {}) {
  await page.goto(from);
  await page.getByRole("button", { name: city.startButton, exact: true }).click();
  if (viaBanner) {
    // "Plan a gift trip" leads to the start screen's own calendar (start screen "D", 15 Dec 2026).
    await page.locator(".gift-banner .gb-start").click();
    await expect(page.locator("#mhTabDates")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#mhCal button.mh-day:not([disabled])").first()).toBeFocused();
  }
  await planFromStart(page);
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: SCHEDULE_WAIT });
}

// Saves the card with the PDF button the way a phone without a working print window does it:
// window.print() does nothing and there is no share sheet, so the file must still come out.
// Returns the PDF's text (jsPDF writes it uncompressed), or null when the PDF library (CDN) can't load.
async function saveGiftPdf(page, nameRe) {
  const ok = await page.evaluate(() => window.mhPdfKit.load().then(() => true, () => false));
  if (!ok) { test.info().annotations.push({ type: "not tested", description: "gift card PDF: the PDF library (CDN) could not be loaded" }); return null; }
  await page.evaluate(() => {
    window.print = () => { window.__printCalled = true; };
    try { Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true }); } catch {}
  });
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.locator("#giftPdf").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(nameRe);
  const text = fs.readFileSync(await file.path(), "latin1");
  expect(text.startsWith("%PDF"), "the gift card download is not a PDF").toBe(true);
  expect(await page.evaluate(() => !!window.__printCalled), "the PDF button fell back to the print window").toBe(false);
  return text;
}
const pdfString = t => t.replace(/[\\()]/g, c => "\\" + c); // how jsPDF writes a string in the file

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
    await expect(entry).toContainText("planned, to book together later");
    await page.locator("#giftBtn").click();

    // How it works, in order: choose (shows or just dates), buy from the seller and mark as booked, save.
    const dialog = page.locator(".gift-modal");
    await expect(page.locator("#giftTitle")).toHaveText("Give this trip as a gift");
    const how = dialog.locator(".gift-how li");
    await expect(how).toHaveCount(3);
    await expect(how.nth(0)).toContainText("booked and paid");
    await expect(how.nth(0)).toContainText("planned");
    await expect(how.nth(1)).toContainText("Buy the tickets from the ticket seller");
    await expect(how.nth(1)).toContainText("doesn't sell tickets");
    await expect(how.nth(1)).toContainText("mark each show as booked");
    await expect(how.nth(2)).toContainText("Save the card as a PDF");
    await expect(how.nth(2)).toContainText("It is not a ticket");

    // Nothing booked yet: both shows are on the card, each saying it is planned, to book together
    // (5 Dec 2026, Yuval: the card must say whether a show is only planned or booked and paid).
    const card = page.locator("#giftPreview .gift-card");
    await expect(dialog.locator('input[name="giftMode"][value="trip"]')).toBeChecked();
    await expect(dialog.locator(".gift-none")).toContainText("None of these shows is marked as booked yet");
    await expect(dialog.locator(".gift-none")).toContainText("Planned · we'll book it together");
    await expect(dialog.locator(".gift-shows li")).toHaveCount(2);
    await expect(dialog.locator(".gift-status.no")).toHaveCount(2);
    await expect(dialog.locator(".gift-status.no").first()).toHaveText("Planned, not booked");
    await expect(dialog.locator(".gift-shows input[type=checkbox]:checked")).toHaveCount(2);
    await expect(card.locator(".gc-dates")).toContainText(String(tripDates().end.getFullYear()));
    await expect(card.locator(".gc-shows li")).toHaveCount(2);
    await expect(card.locator(".gc-status.planned")).toHaveCount(2);
    await expect(card.locator(".gc-status.planned").first()).toHaveText("Planned · we'll book it together");
    await expect(card.locator(".gc-status.booked")).toHaveCount(0);
    await expect(card.locator(".gc-note")).toContainText("a promise, not a ticket");
    await expect(card.locator(".gc-note")).toContainText("book the tickets together");
    await expect(page.locator("#giftWarn")).toContainText("on the card as planned, not booked");
    await expect(page.locator("#giftWarn")).not.toHaveClass(/stop/);
    await expect(page.locator("#giftPdf")).toBeEnabled();
    await expect(page.locator("#giftPrint")).toBeEnabled();

    // "Book it now" opens the usual Buy tickets box, on top of this dialog; the giver can come back.
    await dialog.locator(".gift-book").first().click();
    await expect(page.locator("#leaveTitle")).toBeVisible();
    // Every seller link goes through /go, the official site too when neither seller has the show.
    const links = dialog.page().locator("#leaveSellers a");
    expect(await links.count()).toBeGreaterThan(0);
    for (const a of await links.all()) expect(new URL(await a.getAttribute("href"), page.url()).pathname).toBe("/go");
    await page.locator("#leaveStay").click();
    await expect(page.locator("#leaveTitle")).toBeHidden();
    await expect(page.locator("#giftTitle")).toBeVisible();

    // Mark the first show as booked from here: the card says so, and the booking list agrees.
    const first = dialog.locator(".gift-shows li").first();
    const firstName = (await first.locator("b").textContent()).trim();
    await first.locator(".gift-mark").click();
    await expect(dialog.locator(".gift-shows li").first().locator(".gift-status.ok")).toHaveText("✓ Booked");
    await expect(dialog.locator(".gift-shows li").first().locator("input[type=checkbox]")).toBeChecked();
    await expect(dialog.locator(".gift-none")).toHaveCount(0);
    await expect(page.locator("#bookList .book-badge").first()).toContainText("Booked");
    await expect(card.locator(".gc-shows li").first().locator(".gc-status")).toHaveText("✓ Booked and paid");
    await expect(card.locator(".gc-shows li").nth(1).locator(".gc-status")).toHaveText("Planned · we'll book it together");
    await expect(card.locator(".gc-note")).toContainText("For the booked shows the tickets come from the ticket seller");
    await expect(card.locator(".gc-note")).toContainText("The planned shows we'll book together");

    // Untick the planned show: a card of booked shows only.
    await dialog.locator(".gift-shows li").nth(1).locator("input[type=checkbox]").uncheck();
    await expect(card.locator(".gc-head")).toHaveText(city.going);
    await expect(card.locator(".gc-shows li")).toHaveCount(1);
    await expect(card.locator(".gc-show")).toContainText(firstName);
    await expect(card.locator(".gc-status")).toHaveText("✓ Booked and paid");
    await expect(card.locator(".gc-when")).toContainText(/\d{1,2}:\d{2}/);
    await expect(card.locator(".gc-note")).toContainText("This card is not a ticket");
    await expect(card.locator(".gc-note")).toContainText("from the ticket seller");
    await expect(card.locator("a")).toHaveCount(0); // no buy links on a present
    await expect(page.locator("#giftWarn")).toBeHidden();
    await expect(page.locator("#giftPrint")).toBeEnabled();

    // Ticking the unbooked show again puts it back as planned, with a note to the giver.
    await dialog.locator(".gift-shows li").nth(1).locator("input[type=checkbox]").check();
    await expect(card.locator(".gc-shows li")).toHaveCount(2);
    await expect(card.locator(".gc-status.planned")).toHaveCount(1);
    await expect(page.locator("#giftWarn")).toContainText("planned, not booked");
    await expect(page.locator("#giftWarn")).toContainText("I've booked it");
    await dialog.locator(".gift-shows li").nth(1).locator("input[type=checkbox]").uncheck();
    await expect(page.locator("#giftWarn")).toBeHidden();

    // The giver's words appear on the card.
    await page.locator("#giftTo").fill("Mum");
    await page.locator("#giftFrom").fill("Dan");
    // The example text fits any time of year (26 Dec 2026: it still said "Happy Christmas!").
    await expect(page.locator("#giftMsg")).toHaveAttribute("placeholder", "Two shows, one weekend, just us.");
    await page.locator("#giftMsg").fill("Happy Christmas!");
    await expect(card.locator(".gc-to")).toHaveText("For Mum");
    await expect(card.locator(".gc-from")).toHaveText("With love from Dan");
    await expect(card.locator(".gc-msg")).toHaveText("Happy Christmas!");

    // Saving the card gives a real PDF file even where the print window does nothing (Yuval's
    // phone, 5 Dec 2026: no PDF came out). It says the same as the card.
    const pdf = await saveGiftPdf(page, new RegExp(`^theatre-gift-card-${city.area === "West End" ? "west-end" : "broadway"}-for-mum\\.pdf$`));
    if (pdf) {
      for (const t of ["For Mum", city.going, "Happy Christmas!", "BOOKED AND PAID", "With love from Dan", "This card is not a ticket.", "Planned with musicaltripplanner.com"])
        expect(pdf, `the PDF should say "${t}"`).toContain(pdfString(t));
      expect(pdf).not.toContain("PLANNED - WE'LL BOOK IT TOGETHER");
      expect(pdf).not.toMatch(/\/URI|\/go\?/); // no links on a present
    }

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
    // Print and PDF use solid colours only: iPhone Safari's PDF turned the see-through curtain
    // stripes into black and white bars (28 Nov 2026).
    const printStyle = await page.locator("#giftPrintArea .gc-top").evaluate(el => {
      const cs = getComputedStyle(el), before = getComputedStyle(el, "::before"), head = getComputedStyle(el.querySelector(".gc-head"));
      return { image: cs.backgroundImage, color: cs.backgroundColor, before: before.display, shadow: head.textShadow };
    });
    expect(printStyle).toEqual({ image: "none", color: "rgb(142, 27, 31)", before: "none", shadow: "none" });
    expect(await page.locator("#finishOverlay").evaluate(el => getComputedStyle(el).visibility)).toBe("hidden");
    await page.evaluate(() => document.body.classList.remove("printing-gift"));
    await page.emulateMedia({ media: "screen" });

    // A promise card for a giver who hasn't chosen dates.
    await dialog.locator('label:has(input[value="iou"])').click();
    await expect(page.locator("#giftTrip")).toBeHidden();
    await expect(card.locator(".gc-head")).toHaveText(city.promise);
    await expect(card.locator(".gc-iou")).toContainText("we'll pick the dates together");
    await expect(card.locator(".gc-note")).toContainText("a promise, not a ticket");
    await page.locator("#giftWhen").fill("spring 2027");
    await expect(card.locator(".gc-iou-when")).toHaveText("When Spring 2027"); // labelled, first letter capitalised
    await expect(card.locator(".gc-iou-when .gc-label")).toHaveText("When");
    // "With love from …" has a line of its own, not squeezed beside the site's name (phone, 28 Nov 2026).
    const fromBox = await card.locator(".gc-from").boundingBox(), brandBox = await card.locator(".gc-brand").boundingBox();
    expect(brandBox.y).toBeGreaterThanOrEqual(fromBox.y + fromBox.height - 1);
    await expect(card.locator(".gc-to")).toHaveText("For Mum");
    await expect(page.locator("#giftPrint")).toBeEnabled();

    await page.locator("#giftClose").click();
    await expect(page.locator("#giftTitle")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  });
}

// 5 Dec 2026, Yuval: with only the dates chosen, "Make it a gift" offered "Dates not chosen yet",
// and the only way in was through Finish planning. Now the planner's own toolbar has the button,
// and with dates chosen the card is the trip card: the dates, and "we'll choose the shows together".
for (const city of CITIES) {
  test(`${city.area}: a gift card straight from the planner, with only the dates chosen`, async ({ page }) => {
    await openPlanner(page, city);
    const btn = page.locator("#giftTripBtn");
    await expect(btn).toBeVisible();
    await expect(btn).toHaveText("🎁 Make it a gift");
    await btn.click();
    await expect(page.locator("#giftTitle")).toBeVisible();
    const dialog = page.locator(".gift-modal");
    await expect(dialog.locator('input[name="giftMode"][value="trip"]')).toBeChecked();
    await expect(dialog.locator('label:has(input[value="trip"])')).toContainText("This trip");
    await expect(dialog.locator('label:has(input[value="iou"])')).toContainText("No dates yet");
    await expect(dialog.locator(".gift-noshows")).toContainText("The card will show your dates");
    const card = page.locator("#giftPreview .gift-card");
    await expect(card.locator(".gc-head")).toHaveText(city.going);
    const { start, end } = tripDates();
    const month = d => d.toLocaleDateString("en-GB", { month: "long" });
    await expect(card.locator(".gc-dates")).toContainText(String(end.getDate()));
    await expect(card.locator(".gc-dates")).toContainText(month(end));
    await expect(card.locator(".gc-dates")).toContainText(month(start));
    await expect(card.locator(".gc-tbc")).toHaveText("The shows: we'll choose them together.");
    await expect(card.locator(".gc-shows")).toHaveCount(0);
    await expect(card.locator(".gc-note")).toContainText("a promise, not a ticket");
    await expect(page.locator("#giftWarn")).toBeHidden();
    await expect(page.locator("#giftPdf")).toBeEnabled();
    const pdf = await saveGiftPdf(page, /^theatre-gift-card-(west-end|broadway)\.pdf$/);
    if (pdf) {
      expect(pdf).toContain(pdfString("The shows: we'll choose them together."));
      expect(pdf).toContain(pdfString(city.going));
    }
    await page.locator("#giftClose").click();

    // A show chosen but not booked goes on the card as planned; no Finish planning needed.
    const show = await chooseShow(page, "evening");
    await btn.click();
    await expect(card.locator(".gc-shows li")).toHaveCount(1);
    await expect(card.locator(".gc-status")).toHaveText("Planned · we'll book it together");
    await expect(card.locator(".gc-tbc")).toHaveCount(0);
    const pdf2 = await saveGiftPdf(page, /^theatre-gift-card-(west-end|broadway)\.pdf$/);
    if (pdf2) expect(pdf2).toContain("PLANNED - WE'LL BOOK IT TOGETHER");
    expect(show).toBeTruthy();
    await page.locator("#giftClose").click();
    await expect(page.locator("#giftTitle")).toBeHidden();
  });
}

test("people find it: Christmas banner on the opening screen, gift mode, and the dialog opens at the end", async ({ page }) => {
  // The banner shows from 15 Nov to 24 Dec.
  await page.goto("/");
  const season = await page.evaluate(() => ({
    now: window.mhGiftSeason(new Date()),
    nov14: window.mhGiftSeason(new Date(2026, 10, 14)), nov15: window.mhGiftSeason(new Date(2026, 10, 15)),
    dec24: window.mhGiftSeason(new Date(2026, 11, 24)), dec25: window.mhGiftSeason(new Date(2026, 11, 25)), jul: window.mhGiftSeason(new Date(2027, 6, 1)),
  }));
  expect(season).toMatchObject({ nov14: false, nov15: true, dec24: true, dec25: false, jul: false });
  await expect(page.locator(".gift-banner")).toHaveCount(season.now ? 1 : 0);

  // A gift link (?gift=1, used by the guide and the posts) shows the banner in any season, in gift mode.
  await page.goto("/?gift=1");
  const banner = page.locator(".gift-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(season.now ? "Giving a theatre trip for Christmas?" : "Giving a theatre trip as a gift?");
  await expect(banner).toHaveClass(/\bon\b/);
  await expect(banner.locator(".gb-on")).toContainText("You're planning a gift");
  await expect(banner.locator("a.gb-how")).toHaveAttribute("href", "/guides/theatre-trip-gift/");
  // Choosing a city redraws the opening screen; the banner stays.
  await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
  await expect(page.locator(".gift-banner")).toHaveCount(1);

  // "Plan a gift trip" goes on to the planner, which reminds them it's a gift and walks them
  // through the steps in order. Since 5 Dec 2026 the card can be made at every step once the dates
  // are chosen (Yuval: with only dates chosen there was no way to wrap it), because the card now
  // carries the dates and says which shows are only planned (it replaced the 28 Nov rule of no card
  // before a show was booked, when the card could only list booked shows).
  await openPlanner(page, CITIES[0], { from: "/?gift=1", viaBanner: true });
  const ribbon = page.locator("#giftRibbon");
  await expect(ribbon).toBeVisible();
  await expect(ribbon).toContainText("Planning a gift.");
  await expect(ribbon).toContainText("Step 1 of 3");
  await expect(ribbon).toContainText("choose the shows");
  await expect(ribbon).toContainText("or make the card now for these dates");
  await expect(ribbon.locator(".gr-card")).toHaveText("Make the gift card");
  const matinee = await chooseShow(page, "matinee");
  await expect(ribbon).toContainText("Step 2 of 3");
  await expect(ribbon).toContainText("book the tickets from the ticket seller");
  await expect(ribbon).toContainText("say you'll book them together");
  await expect(ribbon.locator(".gr-card")).toHaveText("Make the gift card");
  await chooseShow(page, "evening", [matinee]);

  // Finishing opens the gift dialog by itself, over "Your plan is ready".
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.locator("#giftTitle")).toBeVisible();
  await expect(page.locator(".gift-how")).toContainText("doesn't sell tickets");
  await page.locator(".gift-mark").first().click(); // "I've booked it"
  await page.locator("#giftClose").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();

  // With a show booked, the reminder offers the card; "Not a gift" ends gift mode.
  await page.locator("#returnBtn").click();
  await expect(ribbon).toContainText("Step 3 of 3");
  await expect(ribbon.locator(".gr-card")).toHaveText("Make the gift card");
  await ribbon.locator(".gr-card").click();
  await expect(page.locator("#giftTitle")).toBeVisible();
  await page.locator("#giftClose").click();
  await page.locator("#giftRibbon .gr-off").click();
  await expect(page.locator("#giftRibbon")).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("mtpGiftMode"))).toBeNull();
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
  await expect(page.locator("#giftTitle")).toBeHidden();
});

// 28 Dec 2026: a birthday pin links to the gift guide, and its button opens the start screen in gift
// mode at any time of year, so the banner may name Christmas only in the Christmas weeks.
test("the start screen's gift banner names Christmas only from 15 Nov to 24 Dec", async ({ page }) => {
  for (const [day, words, label] of [
    ["2027-01-04T10:00:00Z", "Giving a theatre trip as a gift?", "Theatre trip gift"],
    ["2027-12-01T10:00:00Z", "Giving a theatre trip for Christmas?", "Christmas gift"],
  ]) {
    await page.clock.setFixedTime(new Date(day));
    await page.goto("/?gift=1");
    const banner = page.locator(".gift-banner");
    await expect(banner.locator(".gb-text b"), day).toContainText(words);
    await expect(banner, day).toHaveAttribute("aria-label", label);
  }
});

test("the gift guide explains it, shows both cards and starts gift mode", async ({ page }) => {
  await page.goto("/guides/theatre-trip-gift/");
  await expect(page.locator("h1")).toHaveText("Give a theatre trip as a gift");
  // It fits any time of year (28 Dec 2026): no Christmas in the title or on the example cards.
  await expect(page).toHaveTitle("Give a theatre trip as a gift | Musical Trip Planner");
  await expect(page.locator("main")).toContainText("your birthday weekend");
  await expect(page.locator(".gift-examples")).not.toContainText("Christmas");
  await expect(page.locator(".gift-steps li")).toHaveCount(4);
  await expect(page.locator(".gift-steps li").nth(1)).toContainText("Musical Trip Planner doesn't sell tickets");
  await expect(page.locator(".gift-examples .gift-card")).toHaveCount(2);
  await expect(page.locator(".gift-examples .gift-card").first()).toContainText("This card is not a ticket");
  await expect(page.locator(".gift-examples .gift-card").nth(1)).toContainText("a promise, not a ticket");
  await expect(page.locator("main")).toContainText("Can I buy a theatre gift voucher on Musical Trip Planner?");
  await expect(page.locator('main a.btn.primary[href="/?gift=1"]')).toHaveCount(2);
  const start = page.locator("main .cta a.btn.primary");
  await expect(start).toHaveText("Start planning the gift");
  await expect(start).toHaveAttribute("href", "/?gift=1");
  await start.click();
  await expect(page.locator(".gift-banner.on")).toBeVisible();

  await page.goto("/guides/");
  await expect(page.locator('main a[href="/guides/theatre-trip-gift/"]')).toHaveCount(1);
});

test("city and Christmas day pages point to the gift guide from 15 Nov to 24 Dec", () => {
  test.skip(!LOCAL, "checks the site's code; runs with the local copy, where the site's packages are installed");
  const r = inSite(`import { renderCity, renderHolidayDay, giftSeason, sitemapXml } from "./lib/site-pages.js";
    const dec = new Date("2026-12-01T10:00:00Z"), jul = new Date("2027-07-01T10:00:00Z");
    const data = { start: "2026-12-21", end: "2026-12-27", refreshedAt: "2026-11-27T03:00:00Z", shows: [{ name: "Wicked", venue: "Apollo Victoria Theatre" }], schedule: { "2026-12-26": [["Wicked", "19:30"]] } };
    console.log(JSON.stringify({ cityDec: renderCity("london", { now: dec }), cityJul: renderCity("new-york", { now: jul }),
      day: renderHolidayDay("london", "boxing-day", data, { now: dec }),
      season: [giftSeason(new Date("2026-11-14T12:00:00Z")), giftSeason(new Date("2026-11-15T12:00:00Z")), giftSeason(new Date("2026-12-24T12:00:00Z")), giftSeason(new Date("2026-12-25T12:00:00Z"))],
      sitemap: sitemapXml("2026-11-28") }));`);
  const line = /<p class="giftline">.*Giving a theatre trip for Christmas\?.*href="\/guides\/theatre-trip-gift\/"/;
  expect(r.cityDec).toMatch(line);
  expect(r.cityJul).not.toMatch(line);
  expect(r.day).toMatch(line);
  expect(r.season).toEqual([false, true, true, false]);
  expect(r.sitemap).toContain("https://musicaltripplanner.com/guides/theatre-trip-gift/");
});
