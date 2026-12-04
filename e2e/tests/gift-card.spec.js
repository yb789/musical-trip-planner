// "Make it a gift" (Christmas 2026): after Finish planning, a giver can print a card for the trip.
// The site sells no tickets, so the flow must say that plainly: buy from the ticket seller first,
// mark the shows as booked, then print. The card shows the booked shows, has no ticket links, and
// says it is not a ticket. A promise ("IOU") card is offered for givers who haven't picked dates.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, tripDates, LOCAL } from "./fixtures.js";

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
  if (viaBanner) await page.locator(".gift-banner .gb-start").click();
  else await page.locator("button.mh-card:not(.mh-feature)").click();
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
    // Every seller link goes through /go, the official site too when neither seller has the show.
    const links = dialog.page().locator("#leaveSellers a");
    expect(await links.count()).toBeGreaterThan(0);
    for (const a of await links.all()) expect(new URL(await a.getAttribute("href"), page.url()).pathname).toBe("/go");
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
  await expect(banner).toContainText("Giving a theatre trip for Christmas?");
  await expect(banner).toHaveClass(/\bon\b/);
  await expect(banner.locator(".gb-on")).toContainText("You're planning a gift");
  await expect(banner.locator("a.gb-how")).toHaveAttribute("href", "/guides/theatre-trip-gift/");
  // Choosing a city redraws the opening screen; the banner stays.
  await page.getByRole("button", { name: "New York · Broadway", exact: true }).click();
  await expect(page.locator(".gift-banner")).toHaveCount(1);

  // "Plan a gift trip" goes on to the planner, which reminds them it's a gift and walks them
  // through the steps in order (bug 28 Nov 2026: "Make the card now" was offered before any show
  // was chosen, which made no sense). No card button until a show is booked.
  await openPlanner(page, CITIES[0], { from: "/?gift=1", viaBanner: true });
  const ribbon = page.locator("#giftRibbon");
  await expect(ribbon).toBeVisible();
  await expect(ribbon).toContainText("Planning a gift.");
  await expect(ribbon).toContainText("Step 1 of 3");
  await expect(ribbon).toContainText("choose the shows");
  await expect(ribbon.locator(".gr-card")).toHaveCount(0);
  const matinee = await chooseShow(page, "matinee");
  await expect(ribbon).toContainText("Step 2 of 3");
  await expect(ribbon).toContainText("book the tickets from the ticket seller");
  await expect(ribbon.locator(".gr-card")).toHaveCount(0);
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

test("the gift guide explains it, shows both cards and starts gift mode", async ({ page }) => {
  await page.goto("/guides/theatre-trip-gift/");
  await expect(page.locator("h1")).toHaveText("Give a theatre trip for Christmas");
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
