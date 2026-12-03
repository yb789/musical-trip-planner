// "Help me choose": four questions, then a shortlist that carries into the planner.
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

const QUESTIONS = ["Who’s coming?", "What kind of night out?", "A classic, or something newer?", "How many shows are you planning to see?"];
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

test("the mood question takes one or two answers", async ({ page }) => {
  await page.goto("/#/helper");
  await option(page).first().click();
  await expect(title(page)).toHaveText(MOODS);
  const next = page.getByRole("button", { name: "Next →" });
  const pressed = () => page.locator('button.mh-option[aria-pressed="true"] b').allTextContents();
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: /^Big spectacle/ }).click();
  await expect(title(page)).toHaveText(MOODS); // stays on the question
  await expect(next).toBeEnabled();
  await page.getByRole("button", { name: /^Feel-good and singalong/ }).click();
  expect(await pressed()).toEqual(["Big spectacle", "Feel-good and singalong"]);
  // A third choice replaces the earliest one; tapping a chosen one again switches it off.
  await page.getByRole("button", { name: /^A moving story/ }).click();
  expect(await pressed()).toEqual(["Feel-good and singalong", "A moving story"]);
  await page.getByRole("button", { name: /^A moving story/ }).click();
  expect(await pressed()).toEqual(["Feel-good and singalong"]);
  await page.getByRole("button", { name: /^Funny and irreverent/ }).click();
  await next.click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
  await option(page).last().click();
  await expect(title(page)).toHaveText(QUESTIONS[3]);
  // The last question says how long the list will be.
  await expect(option(page).first()).toContainText("We’ll suggest 3 to choose from");
  await option(page).first().click();
  await expect(page.locator(".mh-sub").first()).toContainText("feel-good + funny and irreverent");
  expect((await titles(page)).length).toBe(3);
});

test("a saved answer from before the change (one mood, not a list) still opens the shortlist", async ({ page }) => {
  await openResults(page, { city: "london", ans: { who: "solo", vibe: "edgy", known: "either", count: "some" } });
  expect((await titles(page)).length).toBe(5);
  await expect(page.locator(".mh-sub").first()).toContainText("funny and irreverent");
});

test("shows level on points are not ordered by alphabet: another browser gets another order", async ({ browser, baseURL }) => {
  const edgy = new Set(guide("london").filter(g => (g.vibes || []).includes("edgy")).map(g => g.title));
  const lists = new Set();
  for (const seed of [11, 222, 3333, 44444, 555555, 6666666]) {
    const context = await browser.newContext({ baseURL, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.addInitScript(() => { try { localStorage.setItem("mtpNoTrack", "1"); } catch {} });
    await openResults(page, { city: "london", ans: { who: "solo", vibe: ["edgy"], known: "either", count: "few" }, seed });
    const list = await titles(page);
    expect(list.length).toBe(3);
    // The points still decide who is on the list: every show is a funny and irreverent one.
    for (const t of list) expect(edgy.has(t), `${t} is tagged funny and irreverent`).toBe(true);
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
  // Family + big spectacle + newer, 8 shows: the list is longer than the perfect matches.
  await openResults(page, { city: "london", ans: { who: "family", vibe: ["spectacle"], known: "new", count: "many" }, seed: 7 });
  const why = await page.locator(".mh-why").allTextContents();
  expect(why.length).toBe(8);
  expect(new Set(why).size).toBeGreaterThan(1); // not the same line on every card
  expect(why.some(w => / But /.test(w) || /though/.test(w))).toBe(true);
  for (const w of why) expect(w).toMatch(/^Why it fits: .+\.$/);
});

test("Off-Broadway musicals are suggested only when their box is ticked", async ({ page }) => {
  const off = new Set(guide("broadway").filter(g => g.offBroadway && (!g.kind || g.kind === "musical")).map(g => g.title));
  expect(off.size).toBeGreaterThan(0);
  const seen = async kinds => {
    const all = new Set();
    for (const vibe of ["spectacle", "feelgood", "emotional", "edgy"]) {
      await page.evaluate(s => localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)),
        { city: "broadway", kinds, seed: 5, ans: { who: "solo", vibe: [vibe], known: "new", count: "many" } });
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
    ["helper_start", "helper_q2", "helper_q3", "helper_q4", "helper_results", "helper_plan"].map(e => `${e}:london`));
});

test("the counter accepts the helper's steps and the daily email shows them", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const names = ["helper_start", "helper_q2", "helper_q3", "helper_q4", "helper_results", "helper_plan"];
    const ok = names.map(event => normalizeEvent({ event, page: "/", city: "london" })).filter(Boolean).map(e => e.event);
    const day = "2026-12-02", ev = (event, visitors) => ({ day, event, n: visitors + 1, visitors });
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 8), ev("helper_q4", 8), ev("helper_results", 7), ev("helper_plan", 5)] } } });
    const quiet = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { events: [ev("pageview", 3)], referrers: [], goShows: [] } } });
    console.log(JSON.stringify({ ok, names, lines, quiet }));`);
  expect(r.ok).toEqual(r.names);
  expect(r.lines).toContain("Help me choose: 10 started → question 2: 9 → question 3: 8 → question 4: 8 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  expect(r.quiet.join(" ")).not.toMatch(/Help me choose/);
});
