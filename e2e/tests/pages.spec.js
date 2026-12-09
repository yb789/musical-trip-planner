// The site's pages and files outside the planner: they load, say what they should, link to the
// planner, and their ticket links go through /go.
import { test, expect, apiGet, reachSeller, bypassHeaders, LOCAL } from "./fixtures.js";

const CITIES = [
  { slug: "london", area: "West End" },
  { slug: "new-york", area: "Broadway" },
];

test.describe("information pages", () => {
  for (const [path, title, h1] of [
    ["/about/", /About & contact \| Musical Trip Planner/, "About Musical Trip Planner"],
    ["/terms/", /Terms of use \| Musical Trip Planner/, "Terms of use"],
    ["/privacy/", /Privacy policy \| Musical Trip Planner/, "Privacy policy"],
    ["/guides/", /Theatre trip guides/, "Theatre trip guides"],
  ]) {
    test(path, async ({ page }) => {
      const res = await page.goto(path);
      expect(res.status()).toBe(200);
      await expect(page).toHaveTitle(title);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      // The floating button that always leads back to the planner.
      await expect(page.locator("#fabPlanner")).toBeVisible();
    });
  }

  test("the same pages answer without the trailing slash", async ({ request }) => {
    for (const path of ["/about", "/terms", "/privacy", "/guides", "/london", "/new-york"]) {
      expect((await apiGet(request, path)).status(), path).toBe(200);
    }
  });

  test("every guide opens", async ({ page, request }) => {
    await page.goto("/guides/");
    const links = await page.locator('main a[href^="/guides/"]').evaluateAll(as => [...new Set(as.map(a => a.getAttribute("href")))].filter(h => h !== "/guides/"));
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      const res = await apiGet(request, href);
      expect(res.status(), href).toBe(200);
      expect(await res.text(), href).toMatch(/<h1[^>]*>[^<]+/);
    }
  });

  test("an unknown address gives a 404 page, not an error", async ({ request }) => {
    for (const path of ["/guides/no-such-guide/", "/london/no-such-show-e2e/"]) {
      const res = await apiGet(request, path);
      expect(res.status(), path).toBe(404);
      expect(await res.text(), path).toContain("Musical Trip Planner");
    }
  });
});

for (const city of CITIES) {
  test.describe(`${city.area} pages`, () => {
    test("city page lists shows and leads to the planner", async ({ page }) => {
      const res = await page.goto(`/${city.slug}/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(city.area);
      const shows = page.locator(`.card h3 a[href^="/${city.slug}/"]`);
      expect(await shows.count()).toBeGreaterThan(10);
      await page.locator("a.btn.primary").first().click();
      // The planner opens on the choose-dates screen with this city already selected.
      await expect(page.locator("#continueBtn")).toBeVisible();
      await expect(page.locator("#continueBtn")).toContainText(city.area);
    });

    test("a show page has performance times whose links reach the seller", async ({ page, context }) => {
      test.skip(LOCAL, "show pages read Ticketmaster live");
      await page.goto(`/${city.slug}/`);
      const hrefs = await page.locator(`.card h3 a[href^="/${city.slug}/"]`).evaluateAll(as => as.map(a => a.getAttribute("href")));
      // Not every show has dated links on a given day, so look through a few.
      let found = null;
      for (const href of hrefs.slice(0, 12)) {
        const res = await page.goto(href);
        expect(res.status(), href).toBe(200);
        await expect(page.getByRole("heading", { level: 1 })).not.toBeEmpty();
        // A dated performance time if the page has one (what this test is about), otherwise the
        // show's seller button. Before #99 the first /go link was the SeatPlan button; the new ticket
        // button pushed it lower, where phone-size Chrome kept reporting the fixed "Go to planner" bar
        // or the button above it in the way (a real phone shows no overlap: Yuval's screenshot, 21 Nov).
        const times = page.locator('#dates a[href^="/go?"]');
        const links = (await times.count()) ? times : page.locator('a[href^="/go?"]');
        if (await links.count()) { found = { href, link: links.first() }; break; }
      }
      expect(found, `no ticket link on the first 12 ${city.area} show pages`).not.toBeNull();
      const target = new URL(await found.link.getAttribute("href"), page.url());
      const sellerPage = new URL(target.searchParams.get("u"));
      expect(sellerPage.protocol).toBe("https:");
      // London Theatre Direct first for London shows since 9 Dec 2026 (PR #155).
      expect(sellerPage.hostname).toMatch(/(^|\.)(ticketmaster\.com|ticketmaster\.co\.uk|seatplan\.com|londontheatredirect\.com)$/);
      expect(await found.link.getAttribute("rel")).toContain("nofollow");
      // Click it like a visitor: same tab or a new one, it must end on the seller (the stub).
      const popup = context.waitForEvent("page", { timeout: 15_000 }).catch(() => null);
      // Middle of the screen, clear of the fixed "Go to planner" bar at the bottom.
      await found.link.evaluate(el => el.scrollIntoView({ block: "center" }));
      await found.link.click();
      const dest = (await found.link.getAttribute("target")) === "_blank" ? await popup : page;
      expect(dest, "the ticket link opened nothing").not.toBeNull();
      const { viaContinuePage } = await reachSeller(dest);
      expect(viaContinuePage, "the ticket link was answered with the Continue page instead of going straight to the seller").toBe(false);
    });

    test("matinees page shows this week and can switch week", async ({ page }) => {
      test.skip(LOCAL, "the matinees page reads the live schedule");
      const res = await page.goto(`/${city.slug}/matinees/`);
      expect(res.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(/matinee/i);
      expect(await page.locator(`main a[href^="/${city.slug}/"]`).count()).toBeGreaterThan(3);
      const week = page.locator('a[href*="?week="]').first();
      await expect(week).toBeVisible();
      await week.click();
      await expect(page).toHaveURL(/\?week=\d{4}-\d{2}-\d{2}/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(/matinee/i);
    });
  });
}

// Since 9 October 2026 Harry Potter and the Cursed Child in London is one show of about 2h 55m
// (Tue–Sun, matinees Wed, Sat and Sun), no longer Part One and Part Two. The London page must not
// describe it as two parts or give Part One / Part Two times. Running time comes from the show data.
test.describe("Cursed Child (London) is one show", () => {
  test("its page gives one running time and no parts", async ({ page }) => {
    const res = await page.goto("/london/harry-potter-and-the-cursed-child/");
    expect(res.status()).toBe(200);
    const main = page.locator("main");
    await expect(page.locator(".faq")).toContainText("The running time of Harry Potter and the Cursed Child is about 2 hours 55 minutes");
    await expect(main).not.toContainText("Two-part play");
    await expect(main).not.toContainText("Part Two");
  });

  test("the London city page doesn't call it two parts", async ({ page }) => {
    await page.goto("/london/");
    await expect(page.locator("main")).not.toContainText("Cursed Child is two parts");
  });
});

// Show facts audit, 17 November 2026: every running show was re-checked against the Society of
// London Theatre / Broadway League listings and, where they disagreed, the theatre's or show's own
// page. These are the facts that were wrong on the site. The first two tests read the data files
// (they need no server); the last one reads the pages the facts end up on.
test.describe("show facts (audit of 17 Nov 2026)", () => {
  const readGuide = async city => JSON.parse(await (await import("node:fs/promises")).readFile(new URL(`../../data/shows-${city}.json`, import.meta.url), "utf8")).shows;
  const FIXED = {
    london: [
      ["the-lion-king", { bookingUntil: "2027-07-25" }],
      ["the-book-of-mormon", { bookingUntil: "2027-03-20" }],
      ["moulin-rouge-the-musical", { bookingUntil: "2027-07-03", runtime: "2h 45m, 1 interval" }],
      ["operation-mincemeat", { bookingUntil: "2027-05-29", runtime: "2h 35m, 1 interval" }],
      ["rent", { bookingUntil: "2027-05-29" }],
      ["come-alive", { bookingUntil: "2027-08-29" }],
      ["high-school-musical", { runtime: "2h 20m, 1 interval" }],
      // stranger-things-the-first-shadow's date was corrected again on 5 and 8 Dec 2026: see the test below.
      ["the-hunger-games-on-stage", { bookingUntil: "2027-02-14", runtime: "2h 30m, 1 interval" }],
      ["the-mousetrap", { bookingUntil: "2027-07-17", runtime: "2h 05m, 1 interval" }],
      ["the-play-that-goes-wrong", { bookingUntil: "2028-01-30" }],
      ["witness-for-the-prosecution", { bookingUntil: "2027-09-19" }],
      ["oh-mary", { bookingUntil: "2027-06-05" }],
      ["one-day", { status: "running" }],
      ["pride", { status: "running" }],
      ["kimberly-akimbo", { bookingUntil: "2026-11-14" }],
      ["harry-potter-and-the-cursed-child", { runtime: "2h 55m, 1 interval" }],
    ],
    broadway: [
      ["harry-potter-and-the-cursed-child", { runtime: "2h 55m, 1 intermission" }],
      ["just-in-time", { runtime: "2h 30m, 1 intermission" }],
      ["buena-vista-social-club", { bookingUntil: "2027-01-17" }],
      // the-rocky-horror-show was extended after this audit: see the 5 Dec 2026 test below.
      ["schmigadoon", { bookingUntil: "2027-04-04" }],
      ["paranormal-activity", { bookingUntil: "2027-02-28", runtime: "2h 10m, 1 intermission" }],
      ["a-few-good-men", { bookingUntil: "2027-01-10", runtime: "2h 35m, 1 intermission" }],
      ["the-fantasticks", { bookingUntil: "2027-02-07", runtime: "2h 05m, 1 intermission" }],
      ["stranger-things-the-first-shadow", { runtime: "2h 45m, 1 intermission" }],
      ["galileo", { status: "running" }],
    ],
  };

  for (const city of ["london", "broadway"]) {
    test(`${city}: the corrected running times, dates and statuses are in the guide data`, async () => {
      const byId = new Map((await readGuide(city)).map(s => [s.id, s]));
      for (const [id, facts] of FIXED[city]) {
        expect(byId.has(id), `${city}/${id} is in the guide`).toBe(true);
        for (const [field, value] of Object.entries(facts)) expect(byId.get(id)[field], `${city}/${id} ${field}`).toBe(value);
      }
    });

    // A date written out in "dates" ("Booking until 25 Jul 2027") and the machine date in
    // "bookingUntil" must be the same day: the page text uses one, hiding ended shows uses the other.
    test(`${city}: the written date and bookingUntil agree for every show`, async () => {
      const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      for (const s of await readGuide(city)) {
        const all = [...String(s.dates || "").matchAll(/(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{4})/g)];
        if (!all.length || !s.bookingUntil) continue;
        const [, d, m, y] = all[all.length - 1];
        const iso = `${y}-${String(MONTHS.indexOf(m) + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        expect(s.bookingUntil, `${city}/${s.id}: "${s.dates}"`).toBe(iso);
      }
    });
  }

  // Check of 5 Dec 2026 (Audience Researcher's report, confirmed in a chat the same day):
  // Broadway's The Rocky Horror Show was extended to 30 May 2027 (Broadway.com 2 Nov 2026, New York
  // Theatre Guide), not 28 Feb.
  // Stranger Things: The First Shadow in the West End: that check moved it to 27 Dec 2026, the date
  // in the June 2026 closing news. Checked again on 8 Dec 2026 against the pages that sell it: the
  // show's own UK site ("now booking until 23 December 2026"), ATG ("must end 23 December"; its
  // calendar ends with two shows on Wed 23 Dec and has none on 24-27 Dec), Official London Theatre,
  // London Box Office and London Theatre Direct all say 23 Dec. So the last performance is 23 Dec,
  // and the helper must not offer it on 24-27 Dec.
  test("closing dates checked on 5 and 8 Dec 2026 are in the guide data", async () => {
    const london = new Map((await readGuide("london")).map(s => [s.id, s]));
    const broadway = new Map((await readGuide("broadway")).map(s => [s.id, s]));
    const st = london.get("stranger-things-the-first-shadow");
    expect(st.bookingUntil, "London Stranger Things final performance").toBe("2026-12-23");
    expect(st.dates).toBe("Closes 23 Dec 2026");
    expect(st.limitedRun, "a show with an announced last date counts as closing").toBe(true);
    const rocky = broadway.get("the-rocky-horror-show");
    expect(rocky.bookingUntil, "Broadway Rocky Horror extension").toBe("2027-05-30");
    expect(rocky.dates).toBe("Booking until 30 May 2027");
  });

  test("show pages give the corrected running times", async ({ page }) => {
    test.skip(LOCAL, "show pages read Ticketmaster live");
    for (const [path, title, text] of [
      ["/new-york/harry-potter-and-the-cursed-child/", "Harry Potter and the Cursed Child", "about 2 hours 55 minutes"],
      ["/new-york/just-in-time/", "Just in Time", "about 2 hours 30 minutes"],
      ["/london/the-mousetrap/", "The Mousetrap", "about 2 hours 5 minutes"],
      ["/london/operation-mincemeat/", "Operation Mincemeat", "about 2 hours 35 minutes"],
    ]) {
      const res = await page.goto(path);
      expect(res.status(), path).toBe(200);
      await expect(page.locator(".faq"), path).toContainText(`The running time of ${title} is ${text}`);
    }
  });
});

// Six Broadway shows that were playing but missing from the guide (added 20 Nov 2026, facts from
// their Playbill production pages and Broadway.com). Each must be in the data with the checked facts,
// have its own page, and be listed in the sitemap.
test.describe("Broadway shows added 20 Nov 2026", () => {
  const ADDED = [
    ["inter-alia", "Inter Alia", { venue: "Music Box Theatre", kind: "play", runtime: "1h 45m, no intermission", bookingUntil: "2027-02-21" }],
    ["now-you-see-me-live", "Now You See Me Live", { venue: "Al Hirschfeld Theatre", kind: "spectacular", runtime: "1h 30m, no intermission", bookingUntil: "2027-01-03" }],
    ["much-ado-about-nothing", "Much Ado About Nothing", { venue: "Winter Garden Theatre", kind: "play", runtime: "2h 20m, 1 intermission", bookingUntil: "2027-01-10" }],
    ["downstate", "Downstate", { venue: "Booth Theatre", kind: "play", runtime: "2h 25m, 1 intermission", bookingUntil: "2027-02-14" }],
    ["other-desert-cities", "Other Desert Cities", { venue: "Hudson Theatre", kind: "play", runtime: "2h 15m, 1 intermission", bookingUntil: "2027-01-17" }],
    ["here-there-are-blueberries", "Here There Are Blueberries", { venue: "Ethel Barrymore Theatre", kind: "play", runtime: "1h 30m, no intermission", bookingUntil: "2027-01-10" }],
  ];
  const readGuide = async () => JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../../data/shows-broadway.json", import.meta.url), "utf8")).shows;

  test("they are in the Broadway guide with the checked facts", async () => {
    const byId = new Map((await readGuide()).map(s => [s.id, s]));
    for (const [id, title, facts] of ADDED) {
      expect(byId.has(id), `${id} is in the guide`).toBe(true);
      expect(byId.get(id).title).toBe(title);
      for (const [field, value] of Object.entries(facts)) expect(byId.get(id)[field], `${id} ${field}`).toBe(value);
    }
  });

  test("each has its own page and is in the sitemap", async ({ page, request }) => {
    const locs = await (await request.get("/sitemap.xml")).text();
    for (const [id, title] of ADDED) {
      expect(locs, `sitemap lists ${id}`).toContain(`https://musicaltripplanner.com/new-york/${id}/`);
      const res = await page.goto(`/new-york/${id}/`);
      expect(res.status(), id).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    }
  });

  test("the Cursed Child (New York) description matches its 2h 55m running time", async () => {
    const cc = (await readGuide()).find(s => s.id === "harry-potter-and-the-cursed-child");
    expect(cc.runtime).toBe("2h 55m, 1 intermission");
    expect(cc.blurb).not.toContain("three and a half hours");
  });
});

// Show pages: a ticket entry at the top leads to the dated ticket links (most ticket clicks come from
// show pages). Since 27 Nov 2026 (PR #110) that is the "Next performances" box: direct ticket buttons
// for the next matinee and evening, and "Other dates ↓" to the table. The older "Tickets from £X:
// choose a date ↓" button is only shown when the box isn't (no bookable upcoming performance with a
// start time). Nothing at the top when there are no dated ticket links.
test.describe("show page ticket button", () => {
  test("it leads to the dated ticket links, or is absent when there are none", async ({ page }) => {
    for (const path of ["/london/wicked/", "/new-york/wicked/", "/london/the-phantom-of-the-opera/", "/new-york/hamilton/"]) {
      const res = await page.goto(path);
      expect(res.status(), path).toBe(200);
      // Never wider than the screen: on 21 Nov a "from £… · ends ~…" line that couldn't wrap made
      // the dates table wider than a phone, so Chrome zoomed the page out and taps landed one row off.
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      expect(widths[0], `${path} is wider than the screen`).toBeLessThanOrEqual(widths[1]);
      const button = page.locator('a.btn.tix[href="#dates"]');
      const box = page.locator("#nextTickets");
      const goLinks = page.locator('#dates a[href^="/go?"]');
      if (!(await goLinks.count())) {
        await expect(button, `${path}: no dated ticket links, so no ticket button`).toHaveCount(0);
        await expect(box, `${path}: no dated ticket links, so no ticket box`).toHaveCount(0);
        continue;
      }
      // Every time in the table offers Ticketmaster, and SeatPlan where SeatPlan lists the show (27 Nov 2026).
      const tmChips = page.locator('#dates a.chip.tm[href^="/go?"]'), spChips = page.locator('#dates a.chip.sp[href^="/go?"]');
      expect(await tmChips.count(), `${path}: no Ticketmaster buttons in the dates table`).toBeGreaterThan(0);
      if (await spChips.count()) {
        const sp = new URL(new URL(await spChips.first().getAttribute("href"), page.url()).searchParams.get("u"));
        expect(sp.pathname, `${path}: SeatPlan button is not a dated performance page`).toMatch(/-tickets\/tickets\/\d{1,2}-[a-z]{3}-\d{4}\/\d{1,2}-\d{2}(am|pm)\/$/);
      }
      if (await box.count()) {
        // The box replaces the old button: never both.
        await expect(button, `${path}: the box and the old button are both shown`).toHaveCount(0);
        const tix = box.locator("a.btn.tix");
        expect(await tix.count(), `${path}: the box has no ticket button`).toBeGreaterThan(0);
        for (const a of await tix.all()) {
          await expect(a).toHaveAttribute("href", /^\/go\?u=https%3A%2F%2F[^&]+&subId1=top-[a-z0-9-]+$/);
          // Since 27 Nov 2026 each slot has equal Ticketmaster and SeatPlan buttons, and since 9 Dec
          // (PR #155) London Theatre Direct first for London shows; the price is in the line above
          // them, not on a button.
          await expect(a).toHaveText(/^(Ticketmaster|SeatPlan|London Theatre Direct) ↗$/);
        }
        // A price in the box is the price of that performance, so it's in the table too.
        if (/from [£$]\d/.test(await box.textContent())) {
          await expect(box.locator(".from").first()).toHaveText(/^Tickets from [£$]\d+(\.\d\d)?/);
          await expect(page.locator("#dates")).toContainText(/from [£$]\d/);
        }
        const other = box.getByRole("link", { name: "Other dates ↓" });
        await other.click();
        await expect(page).toHaveURL(/#dates$/);
        await expect(goLinks.first()).toBeInViewport();
        continue;
      }
      await expect(button).toHaveCount(1);
      await expect(button).toHaveAttribute("href", "#dates");
      await expect(button).toHaveText(/^Tickets( from [£$]\d+(\.\d\d)?( on [A-Za-z. ]+)?)?: choose a\sdate\s↓$/);
      // A price on the button must also be shown next to at least one time in the table.
      if (/from/.test(await button.textContent())) await expect(page.locator("#dates")).toContainText(/from [£$]\d/);
      await button.click();
      await expect(page).toHaveURL(/#dates$/);
      await expect(goLinks.first()).toBeInViewport();
    }
  });
});

test.describe("files other services rely on", () => {
  test("robots.txt, sitemap, llms.txt", async ({ request }) => {
    const robots = await (await apiGet(request, "/robots.txt")).text();
    expect(robots).toContain("Sitemap: https://musicaltripplanner.com/sitemap.xml");
    expect(robots).toMatch(/Disallow:\s*\/api\//);

    const sitemap = await (await apiGet(request, "/sitemap.xml")).text();
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    expect(locs.length).toBeGreaterThan(50);
    for (const need of ["https://musicaltripplanner.com/", "https://musicaltripplanner.com/london/", "https://musicaltripplanner.com/new-york/", "https://musicaltripplanner.com/guides/"]) expect(locs).toContain(need);
    expect(locs.every(l => l.startsWith("https://musicaltripplanner.com/"))).toBe(true);
    expect(locs.some(l => l.includes("/go"))).toBe(false);

    const llms = await apiGet(request, "/llms.txt");
    expect(llms.status()).toBe(200);
    expect(await llms.text()).toContain("Musical Trip Planner");
  });

  test("a sample of sitemap pages opens", async ({ request }) => {
    test.skip(LOCAL, "show pages read Ticketmaster live");
    const sitemap = await (await apiGet(request, "/sitemap.xml")).text();
    const paths = [...sitemap.matchAll(/<loc>https:\/\/musicaltripplanner\.com([^<]*)<\/loc>/g)].map(m => m[1] || "/");
    // Every 10th address: a different mix of city, show and guide pages, without loading all of them.
    const sample = paths.filter((_, i) => i % 10 === 0);
    for (const path of sample) expect((await apiGet(request, path)).status(), path).toBe(200);
  });

  test("app files: manifest, Android link file, service worker, icons", async ({ request }) => {
    const manifest = await (await apiGet(request, "/site.webmanifest")).json();
    expect(manifest.name).toContain("Musical Trip Planner");
    expect(manifest.icons.length).toBeGreaterThan(0);

    const links = await apiGet(request, "/.well-known/assetlinks.json");
    expect(links.headers()["content-type"]).toContain("application/json");
    expect(JSON.stringify(await links.json())).toContain("com.musicaltripplanner.app");

    const sw = await apiGet(request, "/sw.js");
    expect(sw.status()).toBe(200);
    expect(sw.headers()["cache-control"]).toContain("no-cache");

    if (!LOCAL) for (const icon of manifest.icons) {
      const res = await apiGet(request, new URL(icon.src, "https://x/").pathname);
      expect(res.status(), icon.src).toBe(200);
      expect(res.headers()["content-type"], icon.src).toContain("image/png");
    }
  });

  test("the site's own certificate is valid", async ({ playwright, baseURL }) => {
    test.skip(LOCAL, "the local copy is plain http");
    // The browsers in these tests accept any certificate (needed for the seller stub), so check here.
    const strict = await playwright.request.newContext({ ignoreHTTPSErrors: false });
    expect((await strict.get(baseURL + "/robots.txt", { headers: bypassHeaders })).status()).toBe(200);
    await strict.dispose();
  });

  test("security headers are sent", async ({ request }) => {
    for (const path of ["/", "/about/", "/go?u=https%3A%2F%2Fwww.seatplan.com%2Flondon%2Fwicked-tickets%2F&nt=1"]) {
      const h = (await apiGet(request, path)).headers();
      expect(h["content-security-policy"], path).toContain("default-src 'self'");
      expect(h["x-content-type-options"], path).toBe("nosniff");
      expect(h["x-frame-options"], path).toBe("DENY");
    }
  });
});

// My Neighbour Totoro is a play with live music, not a musical (3 Dec 2026: Yuval asked to check; its
// own listings call it a stage play). As a play it shows in the planner with the Plays box ticked,
// sits under Plays on the West End page and is left out of the musical-only lists.
test.describe("My Neighbour Totoro is a play", () => {
  test("the London guide lists it as a play", async () => {
    const shows = JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../../data/shows-london.json", import.meta.url), "utf8")).shows;
    expect(shows.find(s => s.id === "my-neighbour-totoro").kind).toBe("play");
  });
  test("the West End page has it under Plays, and its own page still opens", async ({ page }) => {
    const res = await page.goto("/london/");
    expect(res.status()).toBe(200);
    const html = await page.content();
    const plays = html.indexOf(">Plays</h2>");
    expect(plays, "the page has a Plays heading").toBeGreaterThan(-1);
    expect(html.indexOf("/london/my-neighbour-totoro/", plays), "Totoro is listed after the Plays heading").toBeGreaterThan(plays);
    expect(html.slice(0, plays)).not.toContain('href="/london/my-neighbour-totoro/"');
    if (!LOCAL) {
      const show = await page.goto("/london/my-neighbour-totoro/");
      expect(show.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Neighbour Totoro");
    }
  });
});
