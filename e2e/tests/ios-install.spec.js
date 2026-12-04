// "Add to Home Screen" tip for iPhone and iPad (static/ios-install.js): shown at the top of the
// planner and of the site pages on iPhone/iPad only, never when the site already runs from the home
// screen, and hidden for 30 days after "Not now".
import { test, expect } from "./fixtures.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

const tip = page => page.locator("#mtpIosInstall");

test.describe("on an iPhone", () => {
  test.use({ userAgent: IPHONE });

  test("a site page shows the tip; Not now hides it, also after a reload", async ({ page }) => {
    await page.goto("/london/");
    await expect(tip(page)).toBeVisible();
    await expect(tip(page)).toContainText("Add to Home Screen");
    await expect(tip(page)).toContainText("Share");
    // It sits at the top of the page and fits the screen.
    expect(await page.evaluate(() => document.body.firstElementChild.id)).toBe("mtpIosInstall");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    await tip(page).getByRole("button", { name: "Not now" }).click();
    await expect(tip(page)).toHaveCount(0);
    await page.reload();
    await expect(page.locator("h1")).toBeVisible();
    await expect(tip(page)).toHaveCount(0);
  });

  test("the planner shows the tip too", async ({ page }) => {
    await page.goto("/#/start");
    await expect(page.locator("#mhTitle")).toBeVisible();
    await expect(tip(page)).toBeVisible();
  });

  test("no tip when the site already runs from the home screen", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
    await page.goto("/london/");
    await expect(page.locator("h1")).toBeVisible();
    await expect(tip(page)).toHaveCount(0);
  });
});

test.describe("on an iPad", () => {
  // iPadOS Safari says "Macintosh"; a touch screen tells it apart from a Mac.
  test.use({ userAgent: IPAD, hasTouch: true });

  test("the tip is shown", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 }));
    await page.goto("/london/");
    await expect(tip(page)).toBeVisible();
  });
});

test.describe("on Android", () => {
  test.use({ userAgent: ANDROID });

  test("no tip (Android has the Google Play app)", async ({ page }) => {
    await page.goto("/london/");
    await expect(page.locator("h1")).toBeVisible();
    await page.waitForLoadState("load");
    await expect(tip(page)).toHaveCount(0);
  });
});
