# End-to-end tests

These tests use the site the way a visitor does, in real browsers (Chrome at desktop and phone
size, and Safari's engine at iPhone size), and fail if anything on the way breaks.

## What is covered

| File | What it checks |
|---|---|
| `tests/planner.spec.js` | London and New York: choose city and dates, live schedule loads, pick a matinee and an evening, reload keeps the plan, day-by-day view (the day's slots first, then the shows of the slot pressed, "All slots" back, choosing fills the slot), finish, ticket button → Buy tickets → `/go` → seller, mark as booked, Excel / PDF / calendar exports, share link opens for someone else |
| `tests/go.spec.js` | The ticket redirect for Ticketmaster UK, Ticketmaster US, SeatPlan (London, New York) and London Theatre Direct: a person's click goes straight to the right Impact link (Chrome and Safari); a visit that is not a click gets the Continue page and its button works; crawlers never get the seller's address; the official fallback (London Box Office, Broadway.com, no commission) also goes through `/go` and on to that page unchanged; other sites are refused |
| `tests/ltd.spec.js` | London Theatre Direct (London only, first among London sellers since 9 Dec 2026): every `ltd` link in the London guide is one of its show pages, none in New York; `/go` accepts its pages and sends them through its Impact link; London show pages put it first in the ticket box, under every time and beside the planner button, and Broadway pages and London shows it doesn't sell have none (code checks, local copy only); the privacy and terms pages name it. The planner's booking list puts it first for each London show (`planner.spec.js`) |
| `tests/pages.spec.js` | About, terms, privacy, guides, city pages, show pages (times and ticket links), matinees pages and week picker, 404s, robots.txt, sitemap (and a sample of its pages), manifest, Android link file, service worker, icons, security headers, certificate |
| `tests/translate.spec.js` | Browser page translation: show titles, theatres, seller names and prices carry `translate="no"` in the planner, the booking checklist, the Buy tickets box, the city and show pages and "Help me choose", while the labels around them stay translatable |
| `tests/helper.spec.js` | "Help me choose": four questions (one or two moods, with Next), the shortlist with labelled Keep buttons and a "Choose my dates" button, on to the planner, where the answers tick the matching show types ("Big spectacle" ticks Spectaculars & concerts, "With children" ticks Family shows, Musicals always ticked, nothing unticked); the plain link into it on the opening screen; shows level on points are not ordered by alphabet (another browser gets another order, the same browser the same one); "Why it fits" says what matched and what did not; Off-Broadway musicals are suggested only when their box is ticked; each step is counted and shown in the daily email (the email part is a code check, local copy only); each suggested show links to its own page ("Times & tickets", in a new tab) and carries the lowest price seen this week, or on the trip dates when they are chosen, with its source named and nothing when no price is known; opening a show page from the shortlist is counted; `/api/pages?type=prices` answers for both cities The choices themselves (4 Dec 2026): who is coming is "Just adults / With teenagers / With children / A group celebration", five moods (comedy and dark replace "Funny and irreverent"), "Famous titles / Hidden gems"; no guide show carries the old `edgy` tag; "Dark and gripping" lists only dark shows; "With teenagers" keeps adults-only shows off the list; answers saved under the old names still open. |
| `tests/matinee-plays.spec.js` | Matinee pages: plays get their own table and quick answer, the musical counts stay musicals only (code check, local copy only) |
| `tests/show-search.spec.js` | "Find a show by name" on the opening screen and at the top of the site pages: both cities, short names, typing slips, plays and spectaculars, a name that is not in the guide, keyboard use, every show in the guide can be found, search counting. "Find a show on your dates" inside the planner: typing opens a drop-down of the matching shows on the trip (keyboard too, Escape closes it); choosing one marks every calendar slot where it plays with a coloured dot (also on the Day by day slots) and lists it under the box with an ✕, with no list of times; a tap on a slot with one dotted show puts it there (straight in, its dots go), a slot with two dotted shows opens its usual list, a slot that holds another show asks before swapping, the already-selected question, two shows get two colours, a type that is switched off, a show unticked in the filter, a show that is not on the dates or is in the other city |
| `tests/holiday-days.spec.js` | Christmas & New Year day pages (`/london/boxing-day/` etc.): every show that day in matinee and evening tables with finish times; a day with nothing on (West End Christmas Day) shows the nearest days with shows instead; SeatPlan buttons for the exact performance through `/go` tagged `holiday-<show>`, Ticketmaster buttons filled in from `/api/tm-link` and kept hidden when Ticketmaster has no performance (no dead buttons), empty days said plainly, unlisted days noindex, sitemap and links from the city and holiday-week pages (code check, local copy only); on a deployed site, all nine pages load and link each other, New York has no Boxing Day, no Ticketmaster button without a link is on screen, and a SeatPlan button reaches the seller; a day when most shows are dark (New Year's Eve 2026 on Broadway) says so in plain words and names the busiest days around it (code check, local copy only) |
| `tests/christmas-week.spec.js` | The whole Christmas-to-New-Year fortnight (`/london/christmas-week/`, `/new-york/christmas-week/`): a row per day (shows, matinees, evenings; "No shows"; "not listed yet"), the days each show is off, every performance in a folded section per day with finish times, SeatPlan through `/go` tagged `holiday-<show>` and hidden Ticketmaster buttons filled from `/api/tm-link` only for a day the visitor opens (once; tapping a day in the table opens it), quick answers, noindex when nothing is listed, sitemap and links from the day pages and the city page (code check, local copy only); on a deployed site, both pages load, fit the screen and their ticket buttons go through `/go` |
| `tests/show-ticket-box.spec.js` | The ticket box at the top of show pages: next matinee and next evening with price and its seller named, started/cancelled performances skipped, equal Ticketmaster and SeatPlan buttons for that exact performance (Ticketmaster alone when SeatPlan doesn't list the show), every button through `/go` tagged `top-<show>`, the planner as the second step (code check, local copy only); on a deployed site, a box button reaches the seller |
| `tests/gift-card.spec.js` | "Make it a gift" (London and New York): the box in "Your plan is ready" and the dialog say plainly that the tickets are bought from the ticket seller, not from us; every chosen show is on the card, each marked "✓ Booked and paid" or "Planned · we'll book it together", with a note that matches; "Book it now" (the usual Buy tickets box, through `/go`); marking a show as booked changes its label and the booking list; the card shows the trip dates, has no ticket links and says it is not a ticket; the giver's words; "Save the card as PDF" gives a real PDF file even when the print window does nothing (a phone), and the PDF says the same as the card (needs the PDF library from the CDN; noted as not tested when it can't load); the card straight from the planner's toolbar with only the dates chosen ("we'll choose the shows together"), no Finish planning needed; printing prints only the card; the promise card for undecided dates; how people find it: the Christmas banner on the opening screen (15 Nov–24 Dec, or any time from a `?gift=1` link), gift mode's reminder in the planner, the dialog opening by itself after Finish planning, the gift guide `/guides/theatre-trip-gift/`, and the gift line on city and Christmas day pages in season (code check, local copy only) |
| `tests/start-over.spec.js` | Getting back to a clean start screen: "Your plan is ready" (also when the site reopens straight into it) has a Start screen button, the planner header links to the start screen, going there stops the site reopening into the plan, and the start screen's "Start a new plan" asks first, then clears the saved plan |
| `tests/close-x.spec.js` | A way back from everything you open (10 Dec 2026): every planner window (trip dates, Finish planning, Your plan is ready, Buy tickets, Make it a gift, the "are you sure?" windows) has a ✕ in its top-right corner that stays on screen when a long window is scrolled and changes nothing (trip dates from the planner keep the trip and its shows; before a trip it goes to the start screen); Escape does the same. Site pages show "← Back" when you came from another page of the site (and it returns there), "✕ Close" in a tab opened from the site, and nothing when you arrived from outside |
| `tests/plan-reveal.spec.js` | "Your trip at a glance" (10 Dec 2026): Finish planning shows the trip as a calendar, one box per day with each chosen show in its own day and slot (time, theatre) and free afternoons/evenings said plainly, plus a count; the days come in and the shows drop in one by one, it ends by itself in a few seconds, "Skip" or a tap on the calendar ends it at once, and with "reduce motion" nothing moves; "← Change something" goes back with the plan unchanged, "Looks good: tickets & PDF" goes on to "Your plan is ready"; with no show chosen the old "Finish planning?" question stays; it fits a phone screen |
| `tests/holiday-links.spec.js` | Links to the Christmas & New Year day pages: in the planner, a trip day that is a holiday (London: Christmas Eve, Christmas Day, Boxing Day; New York: no Boxing Day) links its day page in a new tab, and ordinary days don't; each show page lists what the show has on each holiday (times with finish times, "no performance listed" only inside the listed dates) and links each day page, only while the holidays are near (show-page part is a code check, local copy only) |
| `tests/home-today.spec.js` | The opening screen's "Still to play today" block: today's remaining shows per city with time, price when known and a link to each show's own page (no ticket link built there); hidden when nothing is left; odd answers ignored; the click is counted; the `today` address answers for both cities; `todayShows()` by the city's own clock and the daily-email line Shows that start together come most-clicked first; the "Press here to see them all" button opens the rest of today's shows in place and is counted. A show with no known price says "See prices"; the two ways in (planner, helper) sit above the block. |
| `tests/pinterest-verify.spec.js` | The home page's raw HTML has Pinterest's `p:domain_verify` tag in `<head>`, which keeps the website claimed on Pinterest |
| `tests/running-times.spec.js` | Running-time pages (`/london/running-times/`, `/new-york/running-times/`): every current show with a published running time, shortest first, with its interval / intermission, linked to its show page; quick answers (under 2 hours, no interval) as FAQ data; linked from the city pages and in the sitemap (code check, local copy only); on any site, both pages open (with and without the trailing slash) and their show links work |
| `tests/ticketmaster-limit.spec.js` | Ticketmaster's request limit ("too many requests", HTTP 429): a refused lookup is tried again after a short wait (three tries, then it gives up and says why); an answer from the last day is used when Ticketmaster still refuses; callers that ask for the same show together share one lookup; lookups from one server are spaced at most five a second; `/api/tm-link` does not cache a refusal and tells the page to ask once more, while real answers are cached as before (code checks, local copy only); a Christmas day page asks for three links at a time and asks again once for a refused one, and drops its queue when the visitor leaves the page (rendered from the code, local copy only); on any site, the planner asks once more for a refused link and then stops (made-up answers, nothing is asked of Ticketmaster) |
| `tests/sitemap-dates.spec.js` | The page list for Google (`/sitemap.xml`): each show page carries its own last-changed date (the later of `changed` and the date in `review`), each guide its `updated` date, daily pages the build day, pages with no real date none, and never a date after the build day (code check, local copy only); the list of the site being tested does not give every show page the same date |
| `tests/show-titles.spec.js` | Show-page titles and descriptions: matinee, finish and running time when the running time is known (code check, local copy only) |

Every test also fails on a script error, a Content-Security-Policy violation, or a server error
from the site.

## What the tests never do

- **No affiliate clicks.** The browsers go through a small proxy that hands Ticketmaster, SeatPlan
  and Impact addresses to a stub page. The site's own redirects are real; only the last hop is not.
- **No visits or ticket clicks in the stats.** Every test browser is opted out (same as `?notrack=1`).
- The share test stores one small plan per run against a deployed site (not in local runs).

## When they run

Automatically (`.github/workflows/e2e.yml`):

- every pull request — a local copy with a sample schedule. The pull request's Vercel preview
  (live schedule) is tested too once the repository secret `VERCEL_AUTOMATION_BYPASS_SECRET` is
  set; until then Vercel's protection keeps the tests out and that part is skipped with a warning;
- every merge to `main` — the live site, after Vercel has deployed it.

By hand: GitHub → Actions → "End-to-end tests" → Run workflow.

When a run fails, its page on GitHub has a `playwright-report-…` artifact with a screenshot and a
step-by-step trace of each failed test.

## Running them yourself

```sh
npm ci                      # in the repo root (the local copy runs the real api/ code)
cd e2e && npm ci
npx playwright install chromium webkit

npm run test:local          # local copy, sample schedule: about a minute, needs no network
npm test                    # the live site
E2E_BASE_URL=https://<preview>.vercel.app npm test
```

Useful: `npx playwright test --project=desktop-chrome`, `-g "SeatPlan"`, `--headed`, `--ui`.
`E2E_CHROME=/usr/bin/google-chrome E2E_SKIP_WEBKIT=1` uses an installed Chrome and skips Safari.

The local copy (`local-server.mjs`) builds the site in a temporary folder and serves it with the
rewrites and headers from `vercel.json`. It has no database and no access to the ticket sites, so
with `E2E_LOCAL=1` the tests use a sample schedule and skip show pages, matinees pages and sharing.

## Adding a test

Import `test` and `expect` from `./fixtures.js` (not from `@playwright/test`), so the new test gets
the stub sellers, the opt-out and the error checks. Add a test whenever a bug reaches the live site:
first make it fail, then fix the bug.
