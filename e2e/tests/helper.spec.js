// "Help me choose": three questions (four until 14 Dec 2026), then a shortlist that carries into the planner.
// 3 Dec 2026: the mood question takes one or two answers (with a Next button), the heart is a
// labelled Keep button, the last button says where it goes, shows level on points are no longer
// ordered by alphabet, Off-Broadway musicals follow their tick box, and each step is counted.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const guide = city => JSON.parse(fs.readFileSync(path.join(ROOT, "data", `shows-${city}.json`), "utf8")).shows;

// 14 Dec 2026: "How many shows are you planning to see?" is gone; it only set the length of the list.
const QUESTIONS = ["Who’s coming?", "What kind of night out?", "Famous titles, or hidden gems?"];
const MOODS = "What kind of night out?";
const title = page => page.locator("#mhTitle");
const option = page => page.locator("button.mh-option");
const titles = page => page.locator(".mh-show-title").allTextContents();

// Answers every question with its first option. The mood question needs Next.
async function answerAll(page) {
  for (const question of QUESTIONS) {
    await expect(title(page)).toHaveText(question);
    await option(page).first().click();
    if (question === MOODS) await page.getByRole("button", { name: "Next →" }).click();
  }
}
// Opens the shortlist directly, as a browser that answered the quiz before.
async function openResults(page, saved) {
  await page.addInitScript(s => { try { localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)); } catch {} }, saved);
  await page.goto("/#/helper/results");
  await expect(title(page)).toContainText("Your shortlist for");
}

for (const [button, area] of [["London · West End", "London"], ["New York · Broadway", "New York"]]) {
  test(`helper gives a shortlist for ${area}`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: button, exact: true }).click();
    await page.locator("button.mh-card.mh-feature").click();
    await answerAll(page);
    await expect(title(page)).toContainText(`Your shortlist for ${area}`);
    const hearts = page.locator("button.mh-heart");
    expect(await hearts.count()).toBeGreaterThanOrEqual(3);
    // The heart says what it does, and the footer says what happens to the shows.
    await expect(hearts.first()).toHaveText("Keep");
    await expect(page.locator(".mh-footer")).toContainText("None picked yet");
    await expect(page.locator(".mh-footer")).toContainText("will be marked ♥ in the planner");
    await hearts.first().click();
    await expect(hearts.first()).toHaveText("Keeping");
    await expect(page.locator(".mh-footer")).toContainText("Keeping 1 of");
    await expect(page.getByText("The helper suggests musicals only")).toBeVisible();
    // On to the planner: the choose-dates screen for the same city, and the button says so.
    await expect(page.locator(".mh-footer button.mh-btn.primary")).toHaveText("Choose my dates →");
    await page.locator(".mh-footer button.mh-btn.primary").click();
    await expect(page.locator("#continueBtn")).toBeVisible();
    await expect(page.locator("#mhDateNote")).toContainText("Your shortlist:");
  });
}

test("the opening screen has a plain link into the helper, and the planner card says what it is for", async ({ page }) => {
  await page.goto("/#/start");
  await expect(page.locator('button.mh-card[data-act="know"] .mh-card-title')).toHaveText("I know what I want to see");
  await page.getByRole("button", { name: "Not sure what to see? Help me choose →" }).click();
  await expect(title(page)).toHaveText(QUESTIONS[0]);
});

test("the mood question takes one or two answers: one waits for Next, a second moves on", async ({ page }) => {
  await page.goto("/#/helper");
  await option(page).first().click();
  await expect(title(page)).toHaveText(MOODS);
  const next = page.getByRole("button", { name: "Next →" });
  const pressed = () => page.locator('button.mh-option[aria-pressed="true"] b').allTextContents();
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: /^Big spectacle/ }).click();
  await expect(title(page)).toHaveText(MOODS); // one mood stays on the question
  await expect(next).toBeEnabled();
  // Tapping a chosen mood again switches it off.
  await page.getByRole("button", { name: /^Big spectacle/ }).click();
  expect(await pressed()).toEqual([]);
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: /^Feel-good songs you know/ }).click();
  await expect(page.locator(".mh-next-bar")).toContainText("Feel-good chosen");
  // A second mood moves on by itself.
  await page.getByRole("button", { name: /^Laugh-out-loud comedy/ }).click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
  // Back keeps both moods.
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(title(page)).toHaveText(MOODS);
  expect(await pressed()).toEqual(["Feel-good songs you know", "Laugh-out-loud comedy"]);
  await next.click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
  // The last question opens the shortlist: at most six shows first.
  await option(page).last().click();
  await expect(page.locator(".mh-sub").first()).toContainText("feel-good + a comedy");
  const n = (await titles(page)).length;
  expect(n).toBeGreaterThanOrEqual(3);
  expect(n).toBeLessThanOrEqual(6);
});

// 14 Dec 2026: on a phone the Next button was below the bottom of the screen, and the first question
// moves on with a tap, so a tap on a mood seemed to do nothing (the daily email: 1 reached question 2,
// 0 reached question 3). Next must be on screen as soon as a mood is picked.
test("on a phone, Next is on screen as soon as a mood is picked", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/#/helper");
  await option(page).first().click();
  await expect(title(page)).toHaveText(MOODS);
  await page.getByRole("button", { name: /^A moving story/ }).click();
  const next = page.getByRole("button", { name: "Next →" });
  await expect(next).toBeInViewport();
  await next.click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
});

test("the opening screen says the helper has three questions", async ({ page }) => {
  await page.goto("/#/start");
  await expect(page.locator("button.mh-card.mh-feature")).toContainText("Answer 3 quick questions");
});

// 4 Dec 2026: the old mood "Funny and irreverent" (edgy) became two, comedy and dark, and "Just me" /
// "The two of us" became "Just adults". A browser that saved the old answers must still open its list.
test("a saved answer from before the changes (one mood, old names) still opens the shortlist", async ({ page }) => {
  await openResults(page, { city: "london", ans: { who: "solo", vibe: "edgy", known: "either", count: "some" } });
  expect((await titles(page)).length).toBeGreaterThanOrEqual(3);
  await expect(page.locator(".mh-sub").first()).toContainText("just adults · a comedy");
});

test("shows level on points are not ordered by alphabet: another browser gets another order", async ({ browser, baseURL }) => {
  const comedy = new Set(guide("london").filter(g => (g.vibes || []).includes("comedy")).map(g => g.title));
  const lists = new Set();
  for (const seed of [11, 222, 3333, 44444, 555555, 6666666]) {
    const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.addInitScript(() => { try { localStorage.setItem("mtpNoTrack", "1"); } catch {} });
    await openResults(page, { city: "london", ans: { who: "adults", vibe: ["comedy"], known: "either" }, seed });
    const list = await titles(page);
    expect(list.length).toBeGreaterThanOrEqual(3);
    // The points still decide who is on the list: every show is a comedy.
    for (const t of list) expect(comedy.has(t), `${t} is tagged comedy`).toBe(true);
    // The same browser gets the same list again.
    await page.reload();
    await expect(title(page)).toContainText("Your shortlist for");
    expect(await titles(page)).toEqual(list);
    lists.add(list.join(" | "));
    await context.close();
  }
  expect(lists.size).toBeGreaterThan(1);
});

test("why it fits says what matched and what did not", async ({ page }) => {
  // Teens + big spectacle + hidden gems: some shows are famous, some are not.
  await openResults(page, { city: "london", ans: { who: "teens", vibe: ["spectacle"], known: "new" }, seed: 7 });
  const why = await page.locator(".mh-why").allTextContents();
  expect(why.length).toBeGreaterThanOrEqual(3);
  expect(new Set(why).size).toBeGreaterThan(1); // not the same line on every card
  expect(why.some(w => / But /.test(w))).toBe(true);
  for (const w of why) expect(w).toMatch(/^Why it fits: .+\.$/);
});

test("Off-Broadway musicals are suggested only when their box is ticked", async ({ page }) => {
  const off = new Set(guide("broadway").filter(g => g.offBroadway && (!g.kind || g.kind === "musical")).map(g => g.title));
  expect(off.size).toBeGreaterThan(0);
  const seen = async kinds => {
    const all = new Set();
    for (const vibe of ["spectacle", "feelgood", "emotional", "comedy", "dark"]) {
      await page.evaluate(s => localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)),
        { city: "broadway", kinds, seed: 5, ans: { who: "adults", vibe: [vibe], known: "new", count: "many" } });
      await page.goto("/about/");
      await page.goto("/#/helper/results");
      await expect(title(page)).toContainText("Your shortlist for New York");
      for (const t of await titles(page)) all.add(t);
    }
    return [...all];
  };
  await page.goto("/#/start");
  const without = await seen(["musical"]);
  expect(without.length).toBeGreaterThan(5);
  expect(without.filter(t => off.has(t))).toEqual([]);
  const withBox = await seen(["musical", "offbroadway"]);
  expect(withBox.filter(t => off.has(t)).length).toBeGreaterThan(0);
});

// 4 Dec 2026 (Yuval): he chose "Big spectacle" in the helper and found Spectaculars unticked in the
// planner. The answers now tick the matching show types on the way to the planner: "Big spectacle"
// ticks Spectaculars & concerts, "With children" ticks Family shows. Musicals are always ticked,
// and nothing the visitor ticked is unticked.
const kindBox = (page, id) => page.locator(`#kindPick input[data-kind-pick="${id}"]`);
for (const [name, ans, on, off, words] of [
  ["Big spectacle ticks Spectaculars & concerts", { who: "adults", vibe: ["spectacle"] }, ["spectacular"], ["family", "play"], "Spectaculars & concerts will also be ticked"],
  ["With children ticks Family shows", { who: "family", vibe: ["feelgood"] }, ["family"], ["spectacular", "play"], "Family shows will also be ticked"],
  ["both answers tick both types", { who: "family", vibe: ["spectacle", "feelgood"] }, ["spectacular", "family"], ["play"], "Spectaculars & concerts and Family shows will also be ticked"]
]) {
  test(`helper to planner: ${name}`, async ({ page }) => {
    await openResults(page, { city: "london", kinds: [], seed: 3, ans: { ...ans, known: "either", count: "few" } });
    await expect(page.locator("#mhAutoKinds")).toContainText(words);
    await page.locator(".mh-footer button.mh-btn.primary").click();
    await expect(page.locator("#continueBtn")).toBeVisible();
    await expect(kindBox(page, "musical")).toBeChecked();
    await expect(kindBox(page, "musical")).toBeDisabled();
    for (const id of on) await expect(kindBox(page, id)).toBeChecked();
    for (const id of off) await expect(kindBox(page, id)).not.toBeChecked();
    // Remembered in this browser, as a tick made by hand is.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("musicalPlannerHelper")).kinds);
    for (const id of ["musical", ...on]) expect(saved).toContain(id);
  });
}

test("helper to planner: other answers tick nothing extra, and a type ticked by hand stays ticked", async ({ page }) => {
  await openResults(page, { city: "london", kinds: ["play"], seed: 3, ans: { who: "adults", vibe: ["emotional"], known: "either", count: "few" } });
  await expect(page.locator("#mhAutoKinds")).toHaveCount(0);
  await page.locator(".mh-footer button.mh-btn.primary").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  await expect(kindBox(page, "musical")).toBeChecked();
  await expect(kindBox(page, "play")).toBeChecked();
  await expect(kindBox(page, "spectacular")).not.toBeChecked();
  await expect(kindBox(page, "family")).not.toBeChecked();
});

test("each step of the helper is counted", async ({ page }) => {
  await page.goto("/#/start");
  // Test browsers are opted out of the counter, so listen in its place.
  await page.evaluate(() => { window.__steps = []; window.mtpTrack = (ev, extra) => window.__steps.push(`${ev}:${(extra || {}).city || ""}`); });
  await page.locator("button.mh-card.mh-feature").click();
  await answerAll(page);
  await expect(title(page)).toContainText("Your shortlist for");
  await page.locator(".mh-footer button.mh-btn.primary").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  expect(await page.evaluate(() => window.__steps)).toEqual(
    ["helper_start", "helper_q2", "helper_q3", "helper_results", "helper_plan"].map(e => `${e}:london`));
});

test("the counter accepts the helper's steps and the daily email shows them", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const names = ["helper_start", "helper_q2", "helper_q3", "helper_q4", "helper_results", "helper_plan"];
    const ok = names.map(event => normalizeEvent({ event, page: "/", city: "london" })).filter(Boolean).map(e => e.event);
    const day = "2026-12-02", ev = (event, visitors) => ({ day, event, n: visitors + 1, visitors });
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 8), ev("helper_q4", 8), ev("helper_results", 7), ev("helper_plan", 5)] } } });
    const three = yesterdayLines({ date: "2026-12-15T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 8), ev("helper_results", 7), ev("helper_plan", 5)].map(e => ({ ...e, day: "2026-12-14" })) } } });
    const quiet = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { events: [ev("pageview", 3)], referrers: [], goShows: [] } } });
    console.log(JSON.stringify({ ok, names, lines, three, quiet }));`);
  expect(r.ok).toEqual(r.names);
  expect(r.lines).toContain("Help me choose: 10 started → question 2: 9 → question 3: 8 → question 4: 8 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  // Three questions since 14 Dec 2026: no "question 4" on a day that has none.
  expect(r.three).toContain("Help me choose: 10 started → question 2: 9 → question 3: 8 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  expect(r.quiet.join(" ")).not.toMatch(/Help me choose/);
});

// ---- The choices themselves (4 Dec 2026) ----
test("the questions offer the reworked choices", async ({ page }) => {
  await page.goto("/#/helper");
  await expect(title(page)).toHaveText(QUESTIONS[0]);
  expect(await option(page).locator("b").allTextContents()).toEqual(["Just adults", "With teenagers", "With children", "A group celebration"]);
  await option(page).first().click();
  await expect(title(page)).toHaveText(MOODS);
  expect(await option(page).locator("b").allTextContents()).toEqual(["Big spectacle", "Feel-good songs you know", "A moving story", "Laugh-out-loud comedy", "Dark and gripping"]);
  await option(page).first().click();
  await page.getByRole("button", { name: "Next →" }).click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
  expect(await option(page).locator("b").allTextContents()).toEqual(["Famous titles", "Hidden gems", "Surprise me"]);
});

test("no show in the guide still carries the old 'edgy' tag, and every tag is one the helper asks about", () => {
  const known = new Set(["spectacle", "feelgood", "emotional", "comedy", "dark"]);
  for (const city of ["london", "broadway"]) for (const g of guide(city)) {
    expect((g.vibes || []).length, `${city}/${g.id} has a mood tag`).toBeGreaterThan(0);
    for (const v of g.vibes || []) expect(known.has(v), `${city}/${g.id}: ${v}`).toBe(true);
  }
});

test("'Dark and gripping' suggests dark shows, not comedies that only used to share its tag", async ({ page }) => {
  const dark = new Set(guide("broadway").filter(g => (g.vibes || []).includes("dark")).map(g => g.title));
  await openResults(page, { city: "broadway", seed: 4, ans: { who: "adults", vibe: ["dark"], known: "either" } });
  const list = await titles(page);
  expect(list.length).toBeGreaterThanOrEqual(3);
  for (const t of list) expect(dark.has(t), `${t} is tagged dark`).toBe(true);
  expect(list).not.toContain("The Book of Mormon");
});

test("'With teenagers' keeps adults-only shows off the list", async ({ page }) => {
  const adults = new Set(guide("london").filter(g => g.audience === "adults").map(g => g.title));
  expect(adults.size).toBeGreaterThan(0);
  // Comedy is where the adults-only shows are (The Book of Mormon, Avenue Q).
  await openResults(page, { city: "london", seed: 4, ans: { who: "teens", vibe: ["comedy"], known: "either" } });
  const list = await titles(page);
  expect(list.length).toBeGreaterThanOrEqual(3);
  for (const t of list) expect(adults.has(t), `${t} is for adults`).toBe(false);
});

// ---- Price and "Times & tickets" on each suggested show (3 Dec 2026) ----
// The tickets are on the show's own page, so each card links there; the price is the lowest "from"
// price the planner has seen, with its source named.
const FAMILY = { city: "london", seed: 9, ans: { who: "family", vibe: ["spectacle"], known: "classic", count: "many" } };
const pricesAnswer = (page, prices) => page.route("**/api/pages?type=prices**", route => route.fulfill({ json: { city: "london", source: "London Box Office", prices } }));

test("each suggested show links to its own page for times and tickets", async ({ page, request }) => {
  await pricesAnswer(page, {});
  await openResults(page, FAMILY);
  const ids = new Map(guide("london").map(g => [g.title, g.id]));
  const cards = page.locator("article.mh-show");
  const n = await cards.count();
  expect(n).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < n; i++) {
    const name = await cards.nth(i).locator(".mh-show-title").textContent();
    const link = cards.nth(i).locator("a.mh-tix");
    await expect(link).toHaveText("Times & tickets →");
    await expect(link).toHaveAttribute("href", `/london/${ids.get(name)}/`);
    await expect(link).toHaveAttribute("target", "_blank"); // the shortlist stays open behind it
  }
  // No price is shown when none is known.
  await expect(page.locator(".mh-price")).toHaveCount(0);
  // The page it points at exists (a deployed site; the local copy can't read the ticket sites).
  if (!LOCAL) expect((await request.get(await cards.first().locator("a.mh-tix").getAttribute("href"))).status()).toBe(200);
});

test("a suggested show carries this week's lowest price, with where it was seen", async ({ page }) => {
  const all = Object.fromEntries(guide("london").map(g => [g.id, "£25"]));
  delete all.wicked;
  all["the-lion-king"] = "<b>£1</b>"; // anything that is not a plain price is left out
  await pricesAnswer(page, all);
  await openResults(page, FAMILY);
  const card = name => page.locator("article.mh-show").filter({ has: page.locator(".mh-show-title", { hasText: new RegExp(`^${name}$`) }) });
  await expect(card("Paddington The Musical").locator(".mh-price b")).toHaveText("Tickets from £25");
  await expect(card("Paddington The Musical").locator(".mh-price small")).toHaveText("lowest price seen this week; each seller sets its own");
  await expect(card("Wicked")).toHaveCount(1);
  await expect(card("Wicked").locator(".mh-price")).toHaveCount(0);
  await expect(card("The Lion King").locator(".mh-price")).toHaveCount(0);
  await expect(card("Wicked").locator("a.mh-tix")).toBeVisible();
});

test("with trip dates chosen, the price is the lowest one on those dates", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule's known prices; the live schedule's prices change");
  await pricesAnswer(page, { wicked: "£99" });
  await page.goto("/");
  await page.locator("button.mh-card:not(.mh-feature)").click();
  const day = page.locator("button.picker-day:not(.past-date)");
  if (await day.count() < 4) await page.locator("#pickerNext").click();
  await day.nth(1).click();
  await day.nth(3).click();
  await page.locator("#continueBtn").click();
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.locator("#helperBtn").click();
  await answerAll(page);
  await expect(title(page)).toContainText("Your shortlist for London");
  const wicked = page.locator("article.mh-show").filter({ hasText: "Wicked" });
  await expect(wicked.locator(".mh-price b")).toHaveText("Tickets from £30");
  await expect(wicked.locator(".mh-price small")).toHaveText("lowest price seen on your dates; each seller sets its own");
  await expect(page.locator(".mh-footer button.mh-btn.primary")).toHaveText("See them in the planner →");
});

test("opening a show's page from the shortlist is counted", async ({ page }) => {
  await pricesAnswer(page, {});
  await openResults(page, FAMILY);
  await page.evaluate(() => {
    window.__steps = []; window.mtpTrack = (ev, extra) => window.__steps.push(`${ev}:${(extra || {}).show || ""}`);
    document.addEventListener("click", e => { if (e.target.closest("a[data-tix]")) e.preventDefault(); }, true); // count it, don't open it
  });
  const first = page.locator("article.mh-show").first();
  const name = await first.locator(".mh-show-title").textContent();
  await first.locator("a.mh-tix").click();
  expect(await page.evaluate(() => window.__steps)).toEqual([`helper_tickets:${name}`]);
});

test("the prices address answers for both cities and refuses anything else", async ({ request }) => {
  for (const [city, slug, source] of [["london", "london", "London Box Office"], ["broadway", "new-york", "Broadway.com"]]) {
    const res = await request.get(`/api/pages?type=prices&city=${city}`);
    expect(res.status()).toBe(200);
    const j = await res.json();
    expect(j.city).toBe(slug);
    expect(j.source).toBe(source);
    const ids = new Set(guide(city).map(g => g.id));
    for (const [id, price] of Object.entries(j.prices)) {
      expect(ids.has(id), `${id} is a show in the guide`).toBe(true);
      expect(price).toMatch(/^[£$]\d+(\.\d{1,2})?$/);
    }
  }
  expect((await request.get("/api/pages?type=prices&city=paris")).status()).toBe(400);
});

test("lowest price per show from a stored week, and the email line for opened show pages", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { showPrices } from "./lib/site-pages.js"; import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const prices = showPrices("london", { schedule: {
      "2026-12-05": [["Wicked", "14:30", { from: "£45" }], ["Wicked", "19:30", { from: "£29.50" }], ["Disney's The Lion King", "14:30", { from: "£38" }], ["Hamilton", "19:30", { from: "£20", soldOut: true }]],
      "2026-12-06": [["Wicked", "15:00", { from: "£60" }], ["Hamilton", "15:00", { from: "about £40" }], ["Hamilton", "19:30"], ["A Show Nobody Knows", "19:30", { from: "£5" }]] } });
    const ev = normalizeEvent({ event: "helper_tickets", page: "/", city: "london", show: "Wicked" });
    const day = "2026-12-02";
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [{ day, event: "pageview", n: 9, visitors: 4 }],
      searches: [{ day, event: "helper_tickets", show: "Wicked", n: 3 }, { day, event: "helper_tickets", show: "Hamilton", n: 1 }] } } });
    console.log(JSON.stringify({ prices, ev, lines }));`);
  expect(r.prices).toEqual({ wicked: "£29.50", "the-lion-king": "£38" });
  expect(r.ev).toMatchObject({ event: "helper_tickets", show: "Wicked" });
  expect(r.lines).toContain("Show pages opened from the helper's shortlist (Times & tickets): Wicked 3 · Hamilton 1.");
});

// Opens the shortlist for these saved answers; unlike openResults it can be used more than once in a test.
async function openAgain(page, saved) {
  await page.goto("/about/");
  await page.evaluate(s => localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)), saved);
  await page.goto("/#/helper/results");
  await expect(title(page)).toContainText("Your shortlist for");
}

// ---- Picks that fit the answers (14 Dec 2026, Yuval: the suggestions were "not always logical") ----
const tagged = (city, mood) => new Set(guide(city).filter(g => (g.vibes || []).includes(mood)).map(g => g.title));

test("two moods: the list has shows of each mood, not only one of them", async ({ page }) => {
  // Before: "dark + comedy" in London gave five comedies and no dark show.
  for (const seed of [1, 2, 3]) {
    await openAgain(page, { city: "london", seed, ans: { who: "adults", vibe: ["dark", "comedy"], known: "new" } });
    const list = await titles(page);
    expect(list.some(t => tagged("london", "dark").has(t)), `${list} has a dark show`).toBe(true);
    expect(list.some(t => tagged("london", "comedy").has(t)), `${list} has a comedy`).toBe(true);
    // Every show has at least one of the two moods.
    for (const t of list) expect(tagged("london", "dark").has(t) || tagged("london", "comedy").has(t), t).toBe(true);
  }
});

test("a show with none of the chosen moods is never presented as a match", async ({ page }) => {
  // No family musical in London is dark: the list says so plainly, then offers the closest ones.
  await openAgain(page, { city: "london", seed: 5, ans: { who: "family", vibe: ["dark"], known: "classic" } });
  await expect(page.locator("#mhNoExact")).toContainText("No musical matches all of that");
  expect((await titles(page)).length).toBe(3);
  // With matches, any filler sits under its own heading, after them.
  await openAgain(page, { city: "london", seed: 5, ans: { who: "family", vibe: ["emotional"], known: "either" } });
  await expect(page.locator(".mh-sub").first()).toContainText("a moving story");
  await expect(page.locator("#mhNoExact")).toHaveCount(0);
  const cards = page.locator("article.mh-show");
  const n = await cards.count();
  const family = new Set(guide("london").filter(g => g.audience === "family").map(g => g.title));
  let seenClose = false;
  for (let i = 0; i < n; i++) {
    const name = await cards.nth(i).locator(".mh-show-title").textContent();
    const close = await cards.nth(i).evaluate(e => e.classList.contains("mh-close"));
    if (seenClose) expect(close, `${name} comes after a close one`).toBe(true);
    seenClose ||= close;
    // With children, a match is family-friendly and a moving story.
    if (!close) expect(family.has(name) && tagged("london", "emotional").has(name), name).toBe(true);
  }
  if (seenClose) await expect(page.locator(".mh-close-h")).toHaveText("Close, but not an exact match");
});

test("with children, adults-only shows are never suggested, even as a close one", async ({ page }) => {
  const adults = new Set(guide("london").filter(g => g.audience === "adults").map(g => g.title));
  for (const vibe of ["comedy", "dark"]) {
    await openAgain(page, { city: "london", seed: 2, ans: { who: "family", vibe: [vibe], known: "either" } });
    for (const t of await titles(page)) expect(adults.has(t), `${t} is for adults`).toBe(false);
  }
});

test("more matches than fit: six first, then a button for the rest", async ({ page }) => {
  // Big spectacle or feel-good, London: far more than six shows.
  await openResults(page, { city: "london", seed: 8, ans: { who: "adults", vibe: ["spectacle", "feelgood"], known: "either" } });
  expect((await titles(page)).length).toBe(6);
  const more = page.locator('[data-act="more"]');
  await expect(more).toHaveText(/^Show \d+ more match(es)?$/);
  await more.click();
  expect((await titles(page)).length).toBeGreaterThan(6);
  await expect(more).toHaveCount(0);
});

test("a shortlisted show that is not playing on the trip can be swapped for a match that is", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule (Wicked, Hamilton and The Lion King only)");
  await page.addInitScript(s => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } } catch {} },
    { city: "london", seed: 3, short: { london: ["six", "wicked"], broadway: [] }, ans: { who: "adults", vibe: ["emotional"], known: "either" } });
  await page.goto("/");
  await page.locator("button.mh-card:not(.mh-feature)").click();
  const day = page.locator("button.picker-day:not(.past-date)");
  if (await day.count() < 4) await page.locator("#pickerNext").click();
  await day.nth(1).click();
  await day.nth(3).click();
  await page.locator("#continueBtn").click();
  const banner = page.locator("#mhBanner");
  await expect(banner).toContainText("SIX isn’t playing on your dates.", { timeout: 15_000 });
  await banner.getByRole("button", { name: "Swap for matches that are playing" }).click();
  await expect(banner.locator(".mh-chip")).toHaveText(["Wicked", "Hamilton"]);
  await expect(banner).not.toContainText("playing on your dates.");
});
