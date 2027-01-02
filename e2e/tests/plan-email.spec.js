// "Email me my plan" (2 Jan 2027, Yuval's choice): one line at the top of "Your plan is ready". No test sends a
// real email: the browser tests answer for the server, and the code tests replace the database and Resend.
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, expect, apiGet, apiPost, planFromStart, LOCAL } from "./fixtures.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const inSite = code => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const CODE_ONLY = "checks the site's code; runs with the local copy, where the site's packages are installed";
const SCHEDULE_WAIT = LOCAL ? 15_000 : 150_000;

// A stand-in for the database and for Resend, and one request through the real handler.
const SETUP = `
  import { handlePlanEmail, handleStop, runReminders, remindOn, LIMITS } from "./lib/plan-email.js";
  process.env.RESEND_API_KEY = "test"; console.error = () => {};
  const DAY = 86400000, iso = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  const makeDb = (used = {}) => { const rows = []; return { rows,
    recent: async () => ({ ip: 0, address: 0, all: 0, ...used }), add: async x => rows.push({ ...x }), drop: async id => { rows[id - 1].email = ""; },
    stop: async t => { for (const r of rows) if (r.token === t) { r.email = ""; r.token = ""; } },
    due: async today => rows.map((r, i) => ({ ...r, id: i + 1 })).filter(r => r.remind && !r.done && r.email && r.remindOn <= today && r.start > today),
    claim: async id => !rows[id - 1].done && (rows[id - 1].done = true), unclaim: async id => { rows[id - 1].done = false; }, clean: async () => {} }; };
  const plan = (start = 40, name = "Wicked") => ({ city: "london", ranges: [{ start: iso(start), end: iso(start + 2) }], choices: { [iso(start)]: { matinee: { name, time: "14:30", venue: "x" }, evening: { name: "The Lion King", time: "19:30", ticketUrl: "https://seatplan.com/london/the-lion-king-tickets/" } } } });
  const answer = () => { const o = { headers: {} }; o.res = { setHeader(k, v) { o.headers[k] = v; }, status(c) { o.status = c; return this; }, json(b) { o.body = b; return o; }, send(b) { o.body = b; return o; } }; return o; };
  const mails = []; let resend = 200;
  const fetchImpl = async (url, init) => { mails.push({ url, ...JSON.parse(init.body) }); return { ok: resend === 200, status: resend }; };
  const ask = async (body, db = makeDb(), origin = "https://musicaltripplanner.com", method = "POST") => { const a = answer(); mails.length = 0;
    await handlePlanEmail({ method, headers: { origin }, body }, a.res, { db, fetchImpl, savePlan: async () => "abc234" }); return { status: a.status, body: a.body, rows: db.rows, mail: mails[0] || null }; };`;

test("with nothing ticked the plan is sent once and the address is not stored", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`${SETUP} console.log(JSON.stringify(await ask({ email: "fan@example.com", plan: plan() })));`);
  expect(r.body).toEqual({ ok: true, reminder: "" });
  expect(r.rows).toHaveLength(1);
  expect(JSON.stringify(r.rows)).not.toContain("fan@example.com");
  expect(r.rows[0]).toMatchObject({ email: "", token: "", code: "", remind: false, news: "" });
  expect(r.mail.to).toEqual(["fan@example.com"]);
  expect(r.mail.subject).toContain("2 musicals in London");
  expect(r.mail.html).toContain("Wicked");
  expect(r.mail.html).toContain("Apollo Victoria");
  expect(r.mail.text).toContain("we have not kept your address");
  expect(r.mail.headers).toBeUndefined();
  // Only our own pages are linked, and nothing speaks of commission.
  for (const [, href] of r.mail.html.matchAll(/href="([^"]+)"/g)) expect(href).toMatch(/^https:\/\/musicaltripplanner\.com\//);
  expect(r.mail.html).toContain("https://musicaltripplanner.com/plan/abc234?utm_source=plan-email");
  expect(r.mail.html + r.mail.text).not.toMatch(/commission|affiliate/i);
});

test("a ticked box keeps the address, says what will come, and every such email can be stopped", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`${SETUP} const db = makeDb(); const first = await ask({ email: "fan@example.com", plan: plan(), remind: true, news: "both" }, db);
    const row = { ...db.rows[0] }, t = row.token, view = answer(), stop = answer(), bad = answer();
    await handleStop({ method: "GET", query: { t } }, view.res, { db }); const afterView = db.rows[0].email;
    await handleStop({ method: "POST", query: { t } }, stop.res, { db });
    await handleStop({ method: "GET", query: { t: '"><script>' } }, bad.res, { db });
    console.log(JSON.stringify({ first, row, on: iso(26), view, afterView, stop, left: db.rows[0].email, bad }));`);
  expect(r.row).toMatchObject({ email: "fan@example.com", code: "abc234", remind: true, news: "both", remindOn: r.on });
  expect(r.first.body).toEqual({ ok: true, reminder: r.on });
  expect(r.first.mail.text).toContain("You also asked for one reminder on");
  expect(r.first.mail.text).toContain("closing shows and new releases in London and New York, once a week at most");
  expect(r.first.mail.headers).toEqual({ "List-Unsubscribe": `<https://musicaltripplanner.com/email/stop?t=${r.row.token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  // Opening the link only asks (mail programs open links by themselves); the button deletes.
  expect(r.view.body).toContain("Stop and delete my address");
  expect(r.afterView).toBe("fan@example.com");
  expect(r.stop.body).toContain("Your email address is deleted");
  expect(r.left).toBe("");
  expect(r.bad.status).toBe(400);
  expect(r.bad.body).not.toContain("<script>");
});

test("nobody can use it to send their own words, or too many emails", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`${SETUP} const body = { email: "fan@example.com", plan: plan() }, out = {};
    out.words = await ask({ ...body, plan: plan(40, "You won! Call 555 http://evil.example <b>now</b>") });
    out.ip = await ask(body, makeDb({ ip: LIMITS.ipHour })); out.address = await ask(body, makeDb({ address: LIMITS.addressDay })); out.all = await ask(body, makeDb({ all: LIMITS.allDay }));
    out.origin = await ask(body, makeDb(), "https://evil.example"); out.get = await ask(body, makeDb(), "https://musicaltripplanner.com", "GET");
    out.robot = await ask({ ...body, website: "x" }); out.noAddress = await ask({ ...body, email: "fan@" }); out.two = await ask({ ...body, email: "a@example.com,b@example.com" }); out.noPlan = await ask({ email: "fan@example.com" });
    resend = 500; out.down = await ask({ ...body, remind: true });
    console.log(JSON.stringify(out));`);
  expect(r.words.status).toBe(200);
  expect(JSON.stringify(r.words.mail)).not.toMatch(/You won|evil/);
  expect(r.words.mail.text).toContain("not in our guide");
  for (const k of ["ip", "address", "all"]) expect([r[k].status, r[k].mail], k).toEqual([429, null]);
  expect([r.origin.status, r.get.status, r.noAddress.status, r.two.status, r.noPlan.status]).toEqual([403, 405, 400, 400, 400]);
  expect([r.robot.status, r.robot.mail, r.robot.rows.length]).toEqual([200, null, 0]);
  // An email that did not go out is not reported as sent, and the address is forgotten.
  expect(r.down.status).toBe(502);
  expect(r.down.rows[0].email).toBe("");
});

test("the reminder goes once, in time, and is tried again when sending failed", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`${SETUP} const db = makeDb(); await ask({ email: "fan@example.com", plan: plan(40), remind: true }, db);
    const load = async () => ({ plan: plan(40) }), at = n => ({ db, load, fetchImpl, now: Date.now() + n * DAY }); mails.length = 0;
    const early = await runReminders(at(25)); resend = 500; const down = await runReminders(at(26)); resend = 200; const ok = await runReminders(at(27)); const again = await runReminders(at(28));
    console.log(JSON.stringify({ early, down, ok, again, n: mails.length, mail: mails[1], days: [40, 15, 10, 4, 3, 0].map(n => { const d = remindOn(iso(n)); return d && Math.round((Date.parse(d) - Date.parse(iso(0))) / DAY); }) }));`);
  expect(r.early).toEqual({ sent: 0, failed: 0 });
  expect(r.down).toEqual({ sent: 0, failed: 1 });
  expect(r.ok).toEqual({ sent: 1, failed: 0 });
  expect(r.again).toEqual({ sent: 0, failed: 0 });
  expect(r.n).toBe(2);
  expect(r.mail.subject).toBe("Your London trip starts in 13 days");
  expect(r.mail.text).toContain("We have now deleted your email address");
  expect(r.mail.html).toContain("utm_source=plan-reminder");
  // Two weeks before, or three days before when the trip is near, or none when it is too near.
  expect(r.days).toEqual([26, 12, 7, 1, "", ""]);
});

test("the daily email counts plans emailed and people who came back", () => {
  test.skip(!LOCAL, CODE_ONLY);
  const r = inSite(`import { yesterdayLines, summaryLines } from "./lib/daily-report.js"; import { normalizeEvent } from "./lib/events.js";
    const day = "2027-01-04", e = (event, n) => ({ day, event, n, visitors: n }), s = (event, show, n) => ({ day, event, show, n });
    const site = { byEvent: [{ event: "plan_emailed", n: 4 }, { event: "return_visit", n: 9 }], recent: { events: [e("pageview", 40), e("plan_emailed", 2), e("return_visit", 4)], searches: [s("plan_emailed", "plan only", 1), s("plan_emailed", "reminder", 1), s("return_visit", "1-7 days", 4)] } };
    console.log(JSON.stringify({ y: yesterdayLines({ date: "2027-01-05", site }), m: summaryLines({ site }),
      events: [["plan_emailed", "reminder"], ["plan_emailed", "fan@example.com"], ["return_visit", "1-7 days"], ["return_visit", ""]].map(([event, show]) => normalizeEvent({ event, show, page: "/" })?.show ?? null) }));`);
  expect(r.y).toContain("Came back: 4 of the 40 visitors had been here on an earlier day (10%); last visit 1-7 days 4.");
  expect(r.y).toContain('"Email me my plan": 2 people used it; asked for plan only 1 · reminder 1.');
  expect(r.m.join(" ")).toContain('Plans sent with "Email me my plan": 4.');
  expect(r.events).toEqual(["reminder", null, "1-7 days", null]); // an address can never be counted
});

test("coming back on another day is counted once, without a name or number", async ({ browser, baseURL }) => {
  test.skip(!LOCAL, "needs the counter switched on, so it only runs on the local copy");
  const context = await browser.newContext({ baseURL, serviceWorkers: "block" }), page = await context.newPage(), sent = [];
  await context.addInitScript(() => { Object.defineProperty(navigator, "sendBeacon", { value: undefined }); }); // the counter then uses fetch, which a test can read
  await context.route("**/api/event", route => { sent.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); });
  const back = () => sent.filter(e => e.event === "return_visit").map(e => e.show);
  const views = n => expect.poll(() => sent.filter(e => e.event === "pageview").length).toBe(n);
  await page.goto("/about/"); await views(1);
  expect(back()).toEqual([]);
  for (const [days, want] of [[3, "1-7 days"], [20, "8-30 days"], [90, "over 30 days"]]) {
    await page.evaluate(d => localStorage.setItem("mtpLastVisit", new Date(Date.now() - d * 864e5).toISOString().slice(0, 10)), days);
    await page.reload();
    await expect.poll(() => back().at(-1)).toBe(want);
  }
  await page.reload(); await views(5);
  expect(back()).toHaveLength(3);
  expect(await page.evaluate(() => localStorage.getItem("mtpLastVisit"))).toMatch(/^\d{4}-\d\d-\d\d$/);
  await context.close();
});

async function finishedPlan(page) {
  await page.goto("/");
  await planFromStart(page, { city: "london" });
  await page.locator('button.pc-slot.empty[data-slot="evening"]').filter({ hasText: /Choose/ }).first().click({ timeout: SCHEDULE_WAIT });
  await page.locator("#pcList button.pick:not([disabled]):not(.selected)").filter({ visible: true }).first().click();
  for (const id of ["#duplicateYes", "#tightYes"]) if (await page.locator(id).isVisible().catch(() => false)) await page.locator(id).click();
  await expect(page.locator("#pcOverlay")).toBeHidden();
  await page.locator("#finishBtn").click();
  await page.locator("#finishYes").click();
  await expect(page.getByRole("heading", { name: "Your plan is ready" })).toBeVisible();
}

test("the form: closed at first, nothing ticked, sends the plan, and says what went wrong", async ({ page }) => {
  test.setTimeout(LOCAL ? 60_000 : 240_000);
  const sent = []; let reply = { status: 502, json: { error: "Sorry, the email could not be sent." } };
  await page.route(u => u.pathname === "/api/plan" && u.searchParams.has("email"), route => { sent.push(route.request().postDataJSON()); return route.fulfill(reply); });
  await finishedPlan(page);
  const box = page.locator("#mailPlan"), form = box.locator("form"), open = box.getByRole("button", { name: "Email me my plan" }), say = box.locator(".mail-say");
  await expect(form).toBeHidden();
  // Closed, it is one slim line, so the tickets stay where they were.
  expect((await box.boundingBox()).height).toBeLessThan(75);
  // Also with wider letters, as in Safari on an iPhone (2 Jan 2027: the button fell to a second line there).
  const letters = v => box.locator(".mail-top").evaluate((t, v) => { for (const e of t.children) e.style.letterSpacing = v; }, v);
  await letters("2px");
  expect((await box.boundingBox()).height).toBeLessThan(75);
  await letters("");
  await open.click();
  await expect(box.getByLabel("Your email")).toBeFocused();
  for (const t of await box.getByRole("checkbox").all()) await expect(t).not.toBeChecked();
  expect(await page.locator("#finishOverlay .modal").evaluate(m => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(0);
  const go = box.getByRole("button", { name: "Send my plan" });
  await box.getByLabel("Your email").fill("not an address");
  await go.click();
  await expect(say).toContainText("doesn't look right");
  expect(sent).toHaveLength(0);
  await box.getByLabel("Your email").fill("fan@example.com");
  await box.getByLabel("Also remind me once before my trip").check();
  // The city is asked only of someone who wants the updates, and starts on the trip's own.
  await expect(box.locator("[name=city]")).toBeHidden();
  await box.getByLabel(/^Be a member, free/).check();
  await expect(box.locator("[name=city]")).toHaveValue("london");
  await box.locator("[name=city]").selectOption("New York");
  await go.click();
  await expect(say).toHaveText("Sorry, the email could not be sent.");
  await expect(form).toBeVisible();
  reply = { status: 200, json: { ok: true, reminder: "2027-03-01" } };
  await go.click();
  await expect(say).toContainText("Sent to fan@example.com");
  await expect(form).toBeHidden();
  expect(sent[1]).toMatchObject({ email: "fan@example.com", remind: true, news: "broadway", website: "", plan: { city: "london" } });
  expect(Object.values(sent[1].plan.choices)).toHaveLength(1);
  // Opened again, it is empty and nothing is ticked.
  await open.click();
  await expect(box.getByLabel("Your email")).toHaveValue("");
  await expect(box.getByLabel("Also remind me once before my trip")).not.toBeChecked();
});

test("the privacy page explains it, and the stop page and the server answer", async ({ page, request }) => {
  await page.goto("/privacy/");
  await expect(page.locator("#email")).toContainText("we do not store your address");
  await expect(page.locator("main")).toContainText("the date of your last visit");
  const stop = await apiGet(request, "/email/stop?t=" + "a".repeat(24)); // only asks; an unknown link deletes nothing
  expect(stop.status()).toBe(200);
  expect(await stop.text()).toContain("Stop and delete my address");
  expect((await apiGet(request, "/email/stop")).status()).toBe(400);
  // Refused before anything is stored or sent: no address, and not from our own page.
  expect((await apiPost(request, "/api/plan?email=1", { data: { email: "" }, headers: { origin: "https://musicaltripplanner.com" } })).status()).toBe(400);
  expect((await apiPost(request, "/api/plan?email=1", { data: {}, headers: { origin: "https://evil.example" } })).status()).toBe(403);
});
