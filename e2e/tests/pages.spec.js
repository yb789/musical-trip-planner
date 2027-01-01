// The site's pages and files outside the planner: they load, say what they should, link to the
// planner, and their ticket links go through /go.
import { test, expect, apiGet, reachSeller, bypassHeaders, LOCAL, START_TITLE } from "./fixtures.js";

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
      // Since 25 Dec 2026 it opens the opening screen's calendar, with this city already selected.
      await expect(page.locator("#mhTitle")).toHaveText(START_TITLE);
      await expect(page.locator("button.mh-city[aria-pressed='true']")).toContainText(city.area);
      await expect(page.locator("#mhCal")).toBeVisible();
      await expect(page.locator("#dateOverlay #continueBtn")).not.toBeInViewport();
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
  // Only facts that stay true are pinned here. Closing and booking dates of real shows are not (since
  // 24 Dec 2026): runs get extended or cut short, and a fixed date blocked every such correction. The
  // tests below check that each show's dates agree with each other instead.
  const FIXED = {
    london: [
      ["moulin-rouge-the-musical", { runtime: "2h 45m, 1 interval" }],
      ["operation-mincemeat", { runtime: "2h 35m, 1 interval" }],
      ["high-school-musical", { runtime: "2h 20m, 1 interval" }],
      ["the-hunger-games-on-stage", { runtime: "2h 30m, 1 interval" }],
      ["the-mousetrap", { runtime: "2h 05m, 1 interval" }],
      ["one-day", { status: "running" }],
      ["pride", { status: "running" }],
      ["harry-potter-and-the-cursed-child", { runtime: "2h 55m, 1 interval" }],
    ],
    broadway: [
      ["harry-potter-and-the-cursed-child", { runtime: "2h 55m, 1 intermission" }],
      ["just-in-time", { runtime: "2h 30m, 1 intermission" }],
      ["paranormal-activity", { runtime: "2h 10m, 1 intermission" }],
      ["a-few-good-men", { runtime: "2h 35m, 1 intermission" }],
      ["the-fantasticks", { runtime: "2h 05m, 1 intermission" }],
      ["stranger-things-the-first-shadow", { runtime: "2h 45m, 1 intermission" }],
      ["galileo", { status: "running" }],
    ],
  };

  for (const city of ["london", "broadway"]) {
    test(`${city}: the corrected running times and statuses are in the guide data`, async () => {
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

    // What the visitor reads and what hides or lists a show must tell the same story, whatever the
    // date is. "Closes" puts a show on the closing-soon page (limitedRun), "Closed" takes it off sale.
    test(`${city}: closing words, last date and the closed and limited-run marks agree for every show`, async () => {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
      for (const s of await readGuide(city)) {
        const at = `${city}/${s.id}: "${s.dates}"`;
        const text = String(s.dates || "");
        if (s.bookingUntil) expect(new Date(`${s.bookingUntil}T12:00:00Z`).toISOString().slice(0, 10), at).toBe(s.bookingUntil);
        if (/\b(closes|closed|until)\b.*\d{4}/i.test(text)) expect(s.bookingUntil, `${at} needs its date in bookingUntil`).toBeTruthy();
        if (/^Closes\b/.test(text)) expect(s.limitedRun, `${at} is an announced end`).toBe(true);
        expect(!!s.closed, `${at} and "closed" agree`).toBe(/^Closed\b/.test(text));
        if (s.closed) expect(s.bookingUntil <= today, `${at} is closed, so its last day is not ahead`).toBe(true);
      }
    });
  }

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
// their Playbill production pages and Broadway.com). Each must be in the data with the checked facts
// (not its closing date, which can move), have its own page, and be listed in the sitemap.
test.describe("Broadway shows added 20 Nov 2026", () => {
  const ADDED = [
    ["inter-alia", "Inter Alia", { venue: "Music Box Theatre", kind: "play", runtime: "1h 45m, no intermission" }],
    ["now-you-see-me-live", "Now You See Me Live", { venue: "Al Hirschfeld Theatre", kind: "spectacular", runtime: "1h 30m, no intermission" }],
    ["much-ado-about-nothing", "Much Ado About Nothing", { venue: "Winter Garden Theatre", kind: "play", runtime: "2h 20m, 1 intermission" }],
    ["downstate", "Downstate", { venue: "Booth Theatre", kind: "play", runtime: "2h 25m, 1 intermission" }],
    ["other-desert-cities", "Other Desert Cities", { venue: "Hudson Theatre", kind: "play", runtime: "2h 15m, 1 intermission" }],
    ["here-there-are-blueberries", "Here There Are Blueberries", { venue: "Ethel Barrymore Theatre", kind: "play", runtime: "1h 30m, no intermission" }],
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
// for the next matinee and evening, and "Other dates ↓" to the table. The older "Tickets:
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
          await expect(box.locator(".from").first()).toHaveText(/^Tickets from [£$]\d+(\.\d\d)?lowest price seen on (Ticketmaster|London Box Office|Broadway\.com)$/);
          // Only a seller with a button in the same box may have its price there (1 Jan 2027).
          for (const slot of await box.locator(".slot").filter({ has: page.locator(".from") }).all()) {
            const seller = (await slot.locator(".from small span").textContent()).trim();
            await expect(slot.locator("a.btn.tix").filter({ hasText: seller })).toHaveCount(1);
          }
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
      await expect(button).toHaveText(/^Tickets: choose a\sdate\s↓$/);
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
