import { test, expect } from "./fixtures.js";

// New York's pages are blue and London's warm, like the two sides of the opening screen (Yuval, 1 Jan 2027).
const BLUE = "rgb(234, 243, 255)", WARM = "rgb(245, 241, 232)";
const LOCAL = !!process.env.E2E_LOCAL;
const LIVE = ["/new-york/matinees/", "/new-york/this-weekend/"]; // need the live schedule, which a local copy can't read
const now = new Date(), MONTH = `${now.toLocaleString("en-GB", { month: "long", timeZone: "UTC" }).toLowerCase()}-${now.getUTCFullYear()}`;
const PAGES = [
  [`/new-york/${MONTH}/`, BLUE], [`/london/${MONTH}/`, WARM],
  ["/new-york/", BLUE], ["/new-york/wicked/", BLUE], ["/new-york/matinees/", BLUE], ["/new-york/this-weekend/", BLUE],
  ["/new-york/this-week/", BLUE], ["/new-york/shows-for-kids/", BLUE], ["/guides/broadway-theatre-trip/", BLUE],
  ["/london/", WARM], ["/london/wicked/", WARM], ["/london/this-week/", WARM], ["/guides/", WARM],
];

test.describe("the colour of each city's pages", () => {
  for (const [path, colour] of PAGES) {
    test(`${path} is ${colour === BLUE ? "blue" : "warm"}`, async ({ page }) => {
      test.skip(LOCAL && LIVE.includes(path), "needs the live schedule");
      expect((await page.goto(path)).status()).toBe(200);
      await expect(page.locator("body")).toHaveCSS("background-color", colour);
    });
  }

  test("on a New York show page each seller keeps its own button colour", async ({ page }) => {
    await page.goto("/new-york/wicked/");
    const colours = await page.evaluate(() => ["btn sp", "btn tix", "chip sp", "btn tix tm", "chip tm"].map(c => {
      const a = document.body.appendChild(Object.assign(document.createElement("a"), { className: c }));
      return getComputedStyle(a).backgroundColor;
    }));
    const RUST = "rgb(124, 45, 18)", TM = "rgb(2, 77, 223)";
    expect(colours).toEqual([RUST, RUST, RUST, TM, TM]);
  });
});

// A button is a flex box, which drops the space beside a nested element: "Tickets onSeatPlan" (1 Jan 2027).
for (const path of ["/new-york/hamilton/", "/new-york/wicked/", "/london/wicked/", "/london/", "/london/this-week/"]) {
  test(`${path}: no button loses the space inside its words`, async ({ page }) => {
    await page.goto(path);
    const buttons = page.locator("a.btn, button.btn");
    expect(await buttons.count()).toBeGreaterThan(0);
    expect(await buttons.evaluateAll(l => l.filter(b => getComputedStyle(b).display.includes("flex") && b.children.length && [...b.childNodes].some(n => n.nodeType === 3 && n.data.trim())).map(b => b.textContent))).toEqual([]);
  });
}
