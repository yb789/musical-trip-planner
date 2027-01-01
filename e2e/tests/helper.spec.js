// "Help me choose" as "This or that" (1 Jan 2027, Yuval chose it from three mock-ups: "better results and a
// more fun experience"): who is coming, five picks between two pictures, then one best match, two more and
// a wildcard that is not a musical. Until then: three lists of answers and a shortlist with Keep buttons.
// The tests for those (moods with a Next button, Keep, "Why it fits", "Show more") went with them; what they
// guarded (answers decide, adults-only shows, Off-Broadway, ticks in the planner, no prices) is tested below.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, planFromStart, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8" }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const guide = city => JSON.parse(fs.readFileSync(path.join(ROOT, "data", `shows-${city}.json`), "utf8")).shows;

const QUESTIONS = ["Who’s coming?", "Which night sounds better?", "How do you want to leave?", "And the songs?", "Pick a mood.", "Last one. Which is more you?"];
const title = page => page.locator("#mhTitle");
const choices = page => page.locator("button.mh-option, button.mh-duel");
const titles = page => page.locator(".mh-show-title").allTextContents();
const best = page => page.locator("article.mh-best");
const wild = page => page.locator("#mhWild article");
const matchTitle = area => new RegExp(`^(Your best|The closest) match in ${area}$`);
const picks = s => s.split("");

// Answers every question; "0ababa" = the first answer, then a or b for each pair.
async function answerAll(page, way = "0aaaaa") {
  for (const [i, question] of QUESTIONS.entries()) {
    await expect(title(page)).toHaveText(question);
    await choices(page).nth(i ? "ab".indexOf(way[i]) : Number(way[0])).click();
  }
}
// Opens the matches directly, as a browser that answered the quiz before. Can be used more than once.
async function openResults(page, saved) {
  await page.goto("/about/");
  await page.evaluate(s => localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)), saved);
  await page.goto("/#/helper/results");
  await expect(title(page)).toHaveText(matchTitle(saved.city === "broadway" ? "New York" : "London"));
}

for (const [button, area] of [["London · West End", "London"], ["New York · Broadway", "New York"]]) {
  test(`helper gives one best match for ${area}, two more and a wildcard, and carries them to the dates`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: button, exact: true }).click();
    await page.locator('.mh-help button[data-act="help"]').click();
    await answerAll(page);
    await expect(title(page)).toHaveText(`Your best match in ${area}`);
    await expect(best(page)).toHaveCount(1);
    await expect(best(page).locator(".mh-reasons li").first()).toBeVisible();
    await expect(page.locator("article.mh-show")).toHaveCount(4);
    await expect(page.locator("#mhWildH")).toContainText("Wildcard: not a musical, but a ");
    await expect(page.locator(".mh-footer")).toContainText("3 shows on your list");
    const musicals = (await titles(page)).slice(0, 3);
    // On to the planner: the choose-dates screen for the same city, and the button says so.
    await page.locator(".mh-footer").getByRole("button", { name: "Choose my dates →" }).click();
    await expect(page.locator("#continueBtn")).toBeVisible();
    await expect(page.locator("#mhDateNote")).toContainText("Your shortlist:");
    for (const t of musicals) await expect(page.locator("#mhDateNote")).toContainText(t);
  });
}

// From 15 Dec 2026 the way in was a small text link, and two visitors used it in 16 days (32 in the 11 before).
test("the opening screen has a real button into the helper under the two ways in", async ({ page }) => {
  await page.goto("/#/start");
  await expect(page.getByRole("tab")).toContainText(["By my dates", "By show"]);
  const button = page.locator(".mh-help").getByRole("button", { name: "Help me choose" });
  await expect(button).toContainText("Six quick picks, one best match");
  const box = await button.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(60);
  expect(box.width).toBeGreaterThan(280);
  await button.click();
  await expect(title(page)).toHaveText(QUESTIONS[0]);
});

test("Back returns to the pair before with its answer still marked", async ({ page }) => {
  await page.goto("/#/helper");
  await choices(page).first().click();
  await expect(title(page)).toHaveText(QUESTIONS[1]);
  await page.getByRole("button", { name: /^Close enough to touch/ }).click();
  await expect(title(page)).toHaveText(QUESTIONS[2]);
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(title(page)).toHaveText(QUESTIONS[1]);
  await expect(page.locator('button.mh-duel[aria-pressed="true"] b')).toHaveText("Close enough to touch");
});

// 14 Dec 2026: people left at question 2 because its button was below the bottom of the phone's screen.
test("on a small phone both pictures and Back are on screen, without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/#/helper");
  await choices(page).first().click();
  for (const question of QUESTIONS.slice(1)) {
    await expect(title(page)).toHaveText(question);
    await expect(choices(page)).toHaveCount(2);
    // Both photos really loaded (1 Jan 2027: photo-like pictures in place of the drawings).
    await expect.poll(() => page.locator("button.mh-duel img").evaluateAll(l => l.map(i => i.complete && i.naturalWidth > 0))).toEqual([true, true]);
    for (const el of [choices(page).nth(0), choices(page).nth(1), page.getByRole("button", { name: "← Back" })]) await expect(el).toBeInViewport({ ratio: 1 });
    expect(await page.locator("#mhScroll").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await choices(page).first().click();
  }
  await expect(title(page)).toHaveText(matchTitle("London"));
  expect(await page.locator("#mhScroll").evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test("the curtain opens by itself, never blocks a tap, and is left out with reduced motion", async ({ page }) => {
  await page.goto("/#/helper");
  await answerAll(page);
  const curtain = page.locator(".mh-curtain");
  await expect(curtain).toBeAttached();
  expect(await curtain.evaluate(e => getComputedStyle(e).pointerEvents)).toBe("none");
  await expect(curtain).toHaveCount(0, { timeout: 5000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Change answers" }).click();
  await answerAll(page, "0bbbbb");
  await expect(best(page)).toBeVisible();
  await expect(curtain).toBeHidden();
  // Coming back to the matches later: no curtain.
  await page.reload();
  await expect(best(page)).toBeVisible();
  await expect(curtain).toHaveCount(0);
});

test("answers saved before the new questions start the quiz afresh, and the saved shortlist stays", async ({ page }) => {
  await page.goto("/about/");
  await page.evaluate(() => localStorage.setItem("musicalPlannerHelper", JSON.stringify(
    { city: "london", ans: { who: "solo", vibe: ["comedy"], known: "either" }, short: { london: ["wicked"], broadway: [] } })));
  await page.goto("/#/helper/results");
  await expect(title(page)).toHaveText(QUESTIONS[0]);
  await expect(page.locator('button.mh-option[aria-pressed="true"] b')).toHaveText("Just adults");
  await answerAll(page);
  await expect(title(page)).toHaveText(matchTitle("London"));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("musicalPlannerHelper")).short.london)).toEqual(["wicked"]);
});

test("Another one puts the next match in its place, and the ones turned down come back with new answers", async ({ page }) => {
  await openResults(page, { city: "london", seed: 3, ans: { who: "adults", picks: picks("aaaaa") } });
  await page.evaluate(() => { window.__steps = []; window.mtpTrack = (ev, extra) => window.__steps.push(`${ev}:${(extra || {}).show || ""}`); });
  const before = await titles(page);
  await best(page).getByRole("button", { name: `Another one instead of ${before[0]}` }).click();
  await expect(best(page).locator(".mh-show-title")).toHaveText(before[1]);
  const after = await titles(page);
  expect(after).not.toContain(before[0]);
  expect(after).toHaveLength(4);
  expect(await page.evaluate(() => window.__steps)).toEqual([`helper_swap:${before[0]}`]);
  await page.reload();
  await expect(best(page).locator(".mh-show-title")).toHaveText(before[1]);
  await page.getByRole("button", { name: "Change answers" }).click();
  await answerAll(page);
  await expect(best(page).locator(".mh-show-title")).toHaveText(before[0]);
});

test("turning down every match says so and can be undone", async ({ page }) => {
  const every = guide("london").map(g => g.id);
  await page.goto("/about/");
  await page.evaluate(s => localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)), { city: "london", out: every, ans: { who: "adults", picks: picks("aaaaa") } });
  await page.goto("/#/helper/results");
  await expect(title(page)).toHaveText("No match left in London");
  await expect(page.locator('.mh-footer [data-act="plan"]')).toBeDisabled();
  await page.getByRole("button", { name: "Bring them back" }).click();
  await expect(best(page)).toBeVisible();
});

test("the wildcard goes on the list only when added, and then its show type is ticked", async ({ page }) => {
  const byTitle = new Map(guide("london").map(g => [g.title, g]));
  await openResults(page, { city: "london", kinds: ["musical"], seed: 3, ans: { who: "adults", picks: picks("babbb") } });
  const name = await wild(page).locator(".mh-show-title").textContent();
  expect(byTitle.get(name).kind || "musical").not.toBe("musical");
  const list = () => page.evaluate(() => JSON.parse(localStorage.getItem("musicalPlannerHelper")));
  await wild(page).getByRole("button", { name: `Add ${name} to my list` }).click();
  await expect(page.locator(".mh-footer")).toContainText("4 shows on your list");
  await expect(page.locator("#mhAutoKinds")).toContainText("will also be ticked");
  await page.locator('.mh-footer [data-act="plan"]').click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  const saved = await list();
  expect(saved.short.london).toContain(byTitle.get(name).id);
  expect(saved.kinds.length).toBe(2);
});

// ---- The matching itself (show-taste.js), on its own for every possible set of answers ----
const ALL = Array.from({ length: 32 }, (_, n) => [16, 8, 4, 2, 1].map(b => n & b ? "b" : "a"));
function matching() {
  return inSite(`import fs from "node:fs"; await import("./show-taste.js"); const T = globalThis.mhTaste;
    const tastes = JSON.parse(fs.readFileSync("data/show-tastes.json", "utf8")), out = {};
    const ALL = ${JSON.stringify(ALL)};
    for (const city of ["london", "broadway"]) for (const who of ["adults", "teens", "family"]) out[city + "/" + who] = ALL.map(d => {
      const p = T.wishes(d);
      return JSON.parse(fs.readFileSync("data/shows-" + city + ".json", "utf8")).shows
        .filter(g => !g.closed && g.status !== "upcoming" && !g.offBroadway && (g.kind || "musical") === "musical" && T.suits(g, who))
        .map(g => { const t = T.taste(g, tastes[city][g.id]); return { id: g.id, audience: g.audience, t, score: T.score(t, p), why: T.why(t, p) }; })
        .sort((a, b) => b.score - a.score || b.t.famous - a.t.famous).slice(0, 3);
    });
    console.log(JSON.stringify(out));`);
}
test("different answers give different shows, and the best match has what was asked for", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = matching();
  for (const city of ["london", "broadway"]) {
    // Before 1 Jan 2027 "famous" and "hidden gems" often gave the same list, and one show answered "dark".
    const adults = r[`${city}/adults`];
    expect(new Set(adults.map(x => x.map(s => s.id).join())).size, `${city}: different lists for 32 sets of answers`).toBeGreaterThanOrEqual(24);
    expect(new Set(adults.map(x => x[0].id)).size, `${city}: different best matches`).toBeGreaterThanOrEqual(10);
    adults.forEach((x, i) => {
      const d = ALL[i].join(""), top = x[0];
      expect(top.score, `${city} ${d}: ${top.id}`).toBeGreaterThan(0);
      expect(top.why.length, `${city} ${d}: ${top.id} has a reason`).toBeGreaterThan(0);
      if (ALL[i][0] === "a") expect(top.t.wow, `${city} ${d}: ${top.id} after "Jaws drop"`).toBeGreaterThanOrEqual(1);
    });
    for (const x of r[`${city}/family`].flat()) expect(x.audience, x.id).toBe("family");
    for (const x of r[`${city}/teens`].flat()) expect(x.audience, x.id).not.toBe("adults");
  }
});

test("a reason is only given when the show has it", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`await import("./show-taste.js"); const T = globalThis.mhTaste;
    const p = T.wishes(["a", "a", "b", "b", "b"]);
    console.log(JSON.stringify({ middling: T.why(T.taste({}, [1, 0, 1, 1, 1, 1, 1]), p), full: T.why(T.taste({}, [3, 0, 3, 3, 0, 0, 0]), p),
      unscored: T.taste({ vibes: ["dark"], familiar: true }, undefined), unknown: T.why(T.taste({ vibes: [] }, undefined), p) }));`);
  expect(r.middling).toEqual([]);
  expect(r.full).toHaveLength(3);
  // A show the guide gains later is scored from its mood labels, and the songs are not guessed.
  expect(r.unscored).toMatchObject({ dark: 3, famous: 2, hits: 1.5 });
  expect(r.unknown).not.toContain("songs written for the show");
});

test("the scores are complete rows for shows that are in the guide, and every question's picture exists and is light", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const tastes = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "show-tastes.json"), "utf8"));
  for (const city of ["london", "broadway"]) for (const [id, row] of Object.entries(tastes[city])) {
    expect(row, `${city}/${id}`).toHaveLength(7);
    for (const n of row) expect([0, 1, 2, 3], `${city}/${id}`).toContain(n);
  }
  const pics = inSite(`await import("./show-taste.js"); console.log(JSON.stringify(mhTaste.DUELS.flatMap(d => [d.a.pic, d.b.pic])));`);
  expect(new Set(pics).size).toBe(10);
  // Under 100 KB each: a question's two pictures must not keep a phone waiting.
  for (const p of pics) expect(fs.statSync(path.join(ROOT, "static", "pictures", "choose", `${p}.webp`)).size, p).toBeLessThan(100_000);
});

test("without dates, a show about to close is not suggested", async ({ page }) => {
  // London's first suggestion used to be the show closing soonest.
  const soon = new Date(Date.now() + 13 * 864e5).toISOString().slice(0, 10);
  const closing = new Set(guide("london").filter(g => g.bookingUntil && g.bookingUntil < soon).map(g => g.title));
  for (const d of ["aabab", "bbbbb", "babab"]) {
    await openResults(page, { city: "london", seed: 5, ans: { who: "adults", picks: picks(d) } });
    for (const t of await titles(page)) expect(closing.has(t), `${t} closes before ${soon}`).toBe(false);
  }
});

test("Off-Broadway musicals are suggested only when their box is ticked", async ({ page }) => {
  const off = new Set(guide("broadway").filter(g => g.offBroadway && (!g.kind || g.kind === "musical")).map(g => g.title));
  expect(off.size).toBeGreaterThan(0);
  const seen = async kinds => {
    const all = new Set();
    for (const d of ["babbb", "bbbbb", "bbbab"]) {
      await openResults(page, { city: "broadway", kinds, seed: 5, ans: { who: "adults", picks: picks(d) } });
      for (const t of (await titles(page)).slice(0, 3)) all.add(t);
    }
    return [...all];
  };
  expect((await seen(["musical"])).filter(t => off.has(t))).toEqual([]);
  expect((await seen(["musical", "offbroadway"])).filter(t => off.has(t)).length).toBeGreaterThan(0);
});

// 4 Dec 2026 (Yuval): he chose "Big spectacle" (now "Jaws drop") in the helper and found Spectaculars unticked in the
// planner. The answers tick the matching show types on the way to the planner: "Jaws drop"
// ticks Spectaculars & concerts, "With children" ticks Family shows. Musicals are always ticked,
// and nothing the visitor ticked is unticked.
const kindBox = (page, id) => page.locator(`#kindPick input[data-kind-pick="${id}"]`);
for (const [name, ans, on, off, words] of [
  ["Jaws drop ticks Spectaculars & concerts", { who: "adults", picks: picks("aabab") }, ["spectacular"], ["family", "play"], "Spectaculars & concerts will also be ticked"],
  ["With children ticks Family shows", { who: "family", picks: picks("baaaa") }, ["family"], ["spectacular", "play"], "Family shows will also be ticked"],
  ["both answers tick both types", { who: "family", picks: picks("aaaaa") }, ["spectacular", "family"], ["play"], "Spectaculars & concerts and Family shows will also be ticked"]
]) {
  test(`helper to planner: ${name}`, async ({ page }) => {
    await openResults(page, { city: "london", kinds: [], seed: 3, ans });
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
  await openResults(page, { city: "london", kinds: ["play"], seed: 3, ans: { who: "adults", picks: picks("bbbab") } });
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
  await page.locator('.mh-help button[data-act="help"]').click();
  await answerAll(page);
  await expect(title(page)).toHaveText(matchTitle("London"));
  await page.locator(".mh-footer button.mh-btn.primary").click();
  await expect(page.locator("#continueBtn")).toBeVisible();
  expect(await page.evaluate(() => window.__steps)).toEqual(
    ["helper_start", "helper_q2", "helper_q3", "helper_q4", "helper_q5", "helper_q6", "helper_results", "helper_plan"].map(e => `${e}:london`));
});

test("the counter accepts the helper's steps and the daily email shows them", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const names = ["helper_start", "helper_q2", "helper_q3", "helper_q4", "helper_q5", "helper_q6", "helper_results", "helper_plan"];
    const ok = names.map(event => normalizeEvent({ event, page: "/", city: "london" })).filter(Boolean).map(e => e.event);
    const day = "2026-12-02", ev = (event, visitors) => ({ day, event, n: visitors + 1, visitors });
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 8), ev("helper_q4", 8), ev("helper_results", 7), ev("helper_plan", 5)] } } });
    const three = yesterdayLines({ date: "2026-12-15T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 8), ev("helper_results", 7), ev("helper_plan", 5)].map(e => ({ ...e, day: "2026-12-14" })) } } });
    const six = yesterdayLines({ date: "2027-01-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [ev("pageview", 40),
      ev("helper_start", 10), ev("helper_q2", 9), ev("helper_q3", 9), ev("helper_q4", 8), ev("helper_q5", 8), ev("helper_q6", 7), ev("helper_results", 7), ev("helper_plan", 5)].map(e => ({ ...e, day: "2027-01-02" })) } } });
    const quiet = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { events: [ev("pageview", 3)], referrers: [], goShows: [] } } });
    console.log(JSON.stringify({ ok, names, lines, three, six, quiet }));`);
  expect(r.ok).toEqual(r.names);
  expect(r.lines).toContain("Help me choose: 10 started → question 2: 9 → question 3: 8 → question 4: 8 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  expect(r.six).toContain("Help me choose: 10 started → question 2: 9 → question 3: 9 → question 4: 8 → question 5: 8 → question 6: 7 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  // Three questions from 14 Dec 2026: no "question 4" on a day that has none.
  expect(r.three).toContain("Help me choose: 10 started → question 2: 9 → question 3: 8 → 7 saw their shortlist (70%) → 5 went on to the planner (50%).");
  expect(r.quiet.join(" ")).not.toMatch(/Help me choose/);
});

// ---- The guide's mood labels: a show without scores is read from them ----
test("no show in the guide still carries the old 'edgy' tag, and every tag is one the matching knows", () => {
  const known = new Set(["spectacle", "feelgood", "emotional", "comedy", "dark"]);
  for (const city of ["london", "broadway"]) for (const g of guide(city)) {
    expect((g.vibes || []).length, `${city}/${g.id} has a mood tag`).toBeGreaterThan(0);
    for (const v of g.vibes || []) expect(known.has(v), `${city}/${g.id}: ${v}`).toBe(true);
  }
});

test("with teenagers or children, adults-only shows are never suggested, the wildcard included", async ({ page }) => {
  const adults = new Set(guide("london").filter(g => g.audience === "adults").map(g => g.title));
  expect(adults.size).toBeGreaterThan(0);
  // Small, funny and little known is where the adults-only shows are.
  for (const who of ["teens", "family"]) for (const d of ["babba", "aabba"]) {
    await openResults(page, { city: "london", seed: 4, ans: { who, picks: picks(d) } });
    for (const t of await titles(page)) expect(adults.has(t), `${t} is for adults`).toBe(false);
  }
});

// ---- "Times & tickets" on each suggested show (3 Dec 2026) ----
// The tickets are on the show's own page, so each card links there. No prices since 1 Jan 2027 (Yuval:
// "we don't trust these numbers"): they came from sites that have no button.
const FAMILY = { city: "london", seed: 9, ans: { who: "family", picks: picks("aaaaa") } };
test("each suggested show links to its own page for times and tickets", async ({ page, request }) => {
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
  await expect(page.locator("#helperOverlay")).not.toContainText(/[£$]\d/);
  // The page it points at exists (a deployed site; the local copy can't read the ticket sites).
  if (!LOCAL) expect((await request.get(await cards.first().locator("a.mh-tix").getAttribute("href"))).status()).toBe(200);
});

test("with trip dates chosen, the shortlist still shows no price", async ({ page }) => {
  // The sample schedule has a price for Wicked on these dates; until 1 Jan 2027 it was shown here.
  const asked = [];
  page.on("request", r => { if (/type=prices/.test(r.url())) asked.push(r.url()); });
  await page.goto("/");
  await planFromStart(page);
  await expect(page.locator("button.pc-slot.empty").filter({ hasText: /Choose/ }).first()).toBeVisible({ timeout: 15_000 });
  await page.locator("#helperBtn").click();
  await answerAll(page);
  await expect(title(page)).toHaveText(matchTitle("London"));
  await expect(page.locator("article.mh-show a.mh-tix").first()).toBeVisible();
  await expect(page.locator("article.mh-show").filter({ hasText: /[£$]\d/ })).toHaveCount(0);
  await expect(page.locator(".mh-footer button.mh-btn.primary")).toHaveText("See them in the planner →");
  expect(asked).toEqual([]);
});

test("opening a show's page from the shortlist is counted", async ({ page }) => {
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

test("the email line for show pages opened from the shortlist", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { normalizeEvent } from "./lib/events.js"; import { yesterdayLines } from "./lib/daily-report.js";
    const ev = normalizeEvent({ event: "helper_tickets", page: "/", city: "london", show: "Wicked" });
    const day = "2026-12-02";
    const lines = yesterdayLines({ date: "2026-12-03T04:00:00Z", site: { recent: { referrers: [], goShows: [], events: [{ day, event: "pageview", n: 9, visitors: 4 }],
      searches: [{ day, event: "helper_tickets", show: "Wicked", n: 3 }, { day, event: "helper_tickets", show: "Hamilton", n: 1 }] } } });
    console.log(JSON.stringify({ ev, lines }));`);
  expect(r.ev).toMatchObject({ event: "helper_tickets", show: "Wicked" });
  expect(r.lines).toContain("Show pages opened from the helper's shortlist (Times & tickets): Wicked 3 · Hamilton 1.");
});

test("a shortlisted show that is not playing on the trip can be swapped for a match that is", async ({ page }) => {
  test.skip(!LOCAL, "needs the sample schedule (Wicked, Hamilton and The Lion King only)");
  await page.addInitScript(s => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("musicalPlannerHelper", JSON.stringify(s)); sessionStorage.setItem("seeded", "1"); } } catch {} },
    { city: "london", seed: 3, short: { london: ["six", "wicked"], broadway: [] }, ans: { who: "adults", picks: picks("abbba") } });
  await page.goto("/");
  await planFromStart(page);
  const banner = page.locator("#mhBanner");
  await expect(banner).toContainText("SIX isn’t playing on your dates.", { timeout: 15_000 });
  await banner.getByRole("button", { name: "Swap for matches that are playing" }).click();
  await expect(banner.locator(".mh-chip")).toHaveText(["Wicked", /^(Hamilton|The Lion King)$/]);
  await expect(banner).not.toContainText("playing on your dates.");
});
