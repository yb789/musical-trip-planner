import { CITIES, RUNNING_TIMES_SLUG, renderRunningTimes, NO_BREAK_SLUGS, renderNoBreak, TWO_SHOWS_SLUG, renderTwoShows, CLOSING_SOON_SLUG, renderClosingSoon, COMING_SOON_SLUG, renderComingSoon, MONDAY_SLUG, MONDAY_CITIES, nextMondays, renderMondays, SUNDAY_EVENING_SLUG, SUNDAY_EVENING_CITIES, nextSundays, renderSundayEvenings, SUNDAY_SLUG, SUNDAY_CITIES, renderSundays, KIDS_SLUG, renderKidsShows, STEP_FREE_SLUG, renderStepFree, renderMonthPage, pastMonthTarget, HOLIDAY_DAYS, holidayDate, mondayOf, renderHolidayDay, CHRISTMAS_WEEK_SLUG, christmasWeekRange, renderChristmasWeek, WEEK_SLUG, WEEKEND_SLUG, renderWeekend, MLK_CITIES, holidayWeekendKey, holidayWeekend, renderHolidayWeekend, renderShow, showPrices, todayShows, clickCounts, PRICE_SOURCE, renderCity, renderMatinees, matineeWeekOptions, renderGuide, renderGuidesIndex, renderAbout, renderPrivacy, renderTerms, notFound } from "../lib/site-pages.js";
import { renderWeek, ticketmasterExtras } from "../lib/week-page.js";
import { cachedSchedule, storedSchedule, storedLaterWeeks } from "../lib/schedule-cache.js";
import { handleGo } from "../lib/go.js";
import { goClicksByShow } from "../lib/events.js";
import { loadSeatPlanShows, seatPlanListReady } from "../lib/seatplan.js";

// Indexable pages, reached through vercel.json rewrites:
//   /london/  /new-york/            -> ?type=city&city=…
//   /london/matinees/ /new-york/matinees/ -> ?type=matinees&city=…  (&week=<Monday> for a later week)
//   /london/:slug/  /new-york/:slug/ -> ?type=show&city=…&slug=…  (a holiday slug such as
//                                       christmas-eve or boxing-day is a Christmas & New Year day page)
//   /london/running-times/ /new-york/running-times/ -> ?type=show&slug=running-times (every show's running time)
//   /london/closing-soon/ /new-york/closing-soon/ -> ?type=show&slug=closing-soon (last performances soon)
//   /london/coming-soon/ /new-york/coming-soon/ -> ?type=show&slug=coming-soon (new shows not opened yet)
//   /new-york/monday/ /london/monday/ -> ?type=show&slug=monday (shows on the next four Mondays)
//   /london/sunday/ -> ?type=show&slug=sunday (West End shows on the next four Sundays)
//   /london/shows-for-kids/ /new-york/shows-for-kids/ -> ?type=show&slug=shows-for-kids (family shows)
//   /london/january-2027/ /new-york/january-2027/ … -> ?type=show&slug=<month>-<year> (this month and the next two)
//   /<city>/step-free-seats/ -> ?type=show&slug=step-free-seats (steps, lifts and step-free seats by theatre)
//   /london/this-weekend/ /new-york/this-weekend/ -> ?type=show&slug=this-weekend (the coming Saturday and Sunday)
//   /london/this-week/ /new-york/this-week/ -> ?type=show&slug=this-week (the week's timetable; &week=<Monday> for a later week)
//   /new-york/mlk-weekend/ -> ?type=show&slug=mlk-weekend (Martin Luther King weekend, Saturday to Monday)
//   /new-york/presidents-day-weekend/ -> ?type=show&slug=presidents-day-weekend (Valentine's and Presidents' Day weekend)
//   /new-york/no-intermission/ /london/no-interval/ -> ?type=show&slug=… (shows with no break)
//   /london/two-shows-one-day/ /new-york/two-shows-one-day/ -> ?type=show&slug=two-shows-one-day
//   /guides/  /guides/:slug/         -> ?type=guide&slug=…
//   /about/                          -> ?type=about
//   /go?u=…&subId1=…                 -> ?type=go  (ticket redirect, lib/go.js)
export default async function handler(req, res) {
  const q = req.query || {};
  const type = String(q.type || "");
  if (type === "go") return handleGo(req, res);
  const city = String(q.city || "");
  const slug = String(q.slug || "").toLowerCase().replace(/\/+$/, "");
  // /api/pages?type=prices&city=london|broadway: JSON for the "Help me choose" shortlist, the lowest
  // "from" price per show in this week's stored schedule (the same copy the show pages read; never a
  // live read). An empty list when there is no stored copy: the shortlist then shows no prices.
  if (type === "prices") {
    const citySlug = city === "broadway" ? "new-york" : city;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex");
    if (!CITIES[citySlug]) { res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600"); return res.status(400).send(JSON.stringify({ error: "unknown city" })); }
    let prices = {};
    try { const data = await storedSchedule(citySlug, new Date()); if (data) prices = showPrices(citySlug, data); }
    catch (err) { console.error("helper prices failed", citySlug, err?.message || err); }
    res.setHeader("Cache-Control", Object.keys(prices).length ? "public, max-age=600, s-maxage=21600, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600");
    return res.status(200).send(JSON.stringify({ city: citySlug, source: PRICE_SOURCE[citySlug] || "", prices }));
  }
  // /api/pages?type=today&city=london|broadway: JSON for "On today" on the opening screen, the shows
  // still to start today in that city, from the stored schedule (never a live read). An empty list
  // when there is no stored copy or nothing is left today: the opening screen then shows no block.
  // Shows starting at the same time come most-clicked first (ticket clicks of the last 30 days; if
  // those can't be read, by name). &all=1 answers with every show left today, for the block's
  // "show all" button, instead of the first four.
  if (type === "today") {
    const citySlug = city === "broadway" ? "new-york" : city;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex");
    if (!CITIES[citySlug]) { res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600"); return res.status(400).send(JSON.stringify({ error: "unknown city" })); }
    let today = { date: "", total: 0, shows: [] };
    let clicks = {};
    try { clicks = clickCounts(citySlug, await goClicksByShow()); }
    catch (err) { console.error("on today: click counts not read", err?.message || err); }
    try { const data = await storedSchedule(citySlug, new Date()); if (data) today = todayShows(citySlug, data, Date.now(), q.all === "1" ? 80 : 4, clicks); }
    catch (err) { console.error("on today failed", citySlug, err?.message || err); }
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600, stale-while-revalidate=600");
    return res.status(200).send(JSON.stringify({ city: citySlug, ...today }));
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  try {
    let html = null;
    let cache = "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800";
    if (type === "city" && CITIES[city]) html = renderCity(city);
    else if (type === "matinees" && CITIES[city]) {
      // Planner schedule for 7 days, from the stored copy that the nightly job keeps fresh
      // (lib/schedule-cache.js), or read live when there is none. Also cached for 12 hours at the edge.
      // ?week=YYYY-MM-DD shows a later week: only the next 8 Mondays are accepted, so the parameter
      // can't be used to trigger unlimited scrapes. Anything else (an old shared link) goes to the main page.
      const now = new Date();
      const weeks = matineeWeekOptions(now);
      const week = String(q.week || "");
      if (week && !weeks.includes(week)) {
        res.statusCode = 302;
        res.setHeader("Location", `/${city}/matinees/`);
        res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
        return res.end();
      }
      try {
        html = renderMatinees(city, await cachedSchedule(city, week ? new Date(week + "T12:00:00Z") : now), { week, weeks });
        cache = "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800";
      } catch (err) {
        console.error("matinees page failed", city, err?.message || err);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Retry-After", "600");
        return res.status(503).send('<!doctype html><meta charset=utf-8><title>Temporarily unavailable</title><p style="font-family:sans-serif;padding:24px">The live schedule could not be read right now. Please try again in a few minutes, or <a href="/#/plan">open the planner</a>.</p>');
      }
    }
    // /london/running-times/ and /new-york/running-times/: every show's running time, from the show guide.
    // Since 7 Dec 2026 the table also has each show's start times, from this week's stored schedule
    // (Phrase Scout: "what time do Broadway shows start"); if it can't be read the page has no start column.
    else if (type === "show" && CITIES[city] && slug === RUNNING_TIMES_SLUG) {
      let week = null;
      try { week = await cachedSchedule(city, new Date()); } catch (err) { console.error("running times schedule failed", city, err?.message || err); }
      html = renderRunningTimes(city, { week });
      cache = week ? "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800" : "public, max-age=60, s-maxage=600";
    }
    // /new-york/no-intermission/ and /london/no-interval/ (10 Dec 2026): every show with no break,
    // from the show guide, with this week's start times when the stored schedule can be read.
    else if (type === "show" && CITIES[city] && slug === NO_BREAK_SLUGS[city]) {
      let week = null;
      try { week = await cachedSchedule(city, new Date()); } catch (err) { console.error("no-break schedule failed", city, err?.message || err); }
      html = renderNoBreak(city, { week });
      cache = week ? "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800" : "public, max-age=60, s-maxage=600";
    }
    // /london/january-2027/ and the like (18 Dec 2026): this month and the next two, from the guide's dates.
    else if (type === "show" && CITIES[city] && /^[a-z]+-\d{4}$/.test(slug) && (html = renderMonthPage(city, slug))) {
      cache = "public, max-age=600, s-maxage=43200, stale-while-revalidate=86400";
    }
    // A month that has passed: on to this month's page, with the link's own ?utm_… kept so the visit is
    // still counted for the post it came from. Temporary (302), because where it leads changes every month.
    else if (type === "show" && pastMonthTarget(city, slug)) {
      const params = new URLSearchParams(Object.entries(q).filter(([k, v]) => k.startsWith("utm_") && typeof v === "string")).toString();
      res.statusCode = 302;
      res.setHeader("Location", pastMonthTarget(city, slug) + (params ? "?" + params : ""));
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
      return res.end();
    }
    // /london/shows-for-kids/ and /new-york/shows-for-kids/ (18 Dec 2026): the guide's family shows,
    // with this week's matinees when the stored schedule can be read.
    else if (type === "show" && CITIES[city] && slug === KIDS_SLUG) {
      let week = null;
      try { week = await cachedSchedule(city, new Date()); } catch (err) { console.error("kids schedule failed", city, err?.message || err); }
      html = renderKidsShows(city, { week });
      cache = week ? "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800" : "public, max-age=60, s-maxage=600";
    }
    // /london/step-free-seats/ and /new-york/step-free-seats/ (30 Dec 2026): from lib/theatre-access*.js and the show guide, no live data.
    // The pages' first address, live for a few hours on 30 Dec 2026: send it to the new one for good.
    else if (type === "show" && CITIES[city] && slug === "where-to-sit") {
      res.statusCode = 301;
      res.setHeader("Location", `/${city}/${STEP_FREE_SLUG}/`);
      res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
      return res.end();
    }
    else if (type === "show" && CITIES[city] && slug === STEP_FREE_SLUG) {
      html = renderStepFree(city);
      cache = "public, max-age=600, s-maxage=43200, stale-while-revalidate=86400";
    }
    // /london/two-shows-one-day/ and /new-york/two-shows-one-day/ (10 Dec 2026): this week's matinees
    // with their finish times and the evening shows still in reach, from the stored schedule.
    else if (type === "show" && CITIES[city] && slug === TWO_SHOWS_SLUG) {
      let week = null;
      try { week = await cachedSchedule(city, new Date()); } catch (err) { console.error("two-shows schedule failed", city, err?.message || err); }
      html = renderTwoShows(city, week);
      cache = week ? "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800" : "public, max-age=60, s-maxage=600";
    }
    // /london/closing-soon/ and /new-york/closing-soon/: shows with an announced last performance soon.
    else if (type === "show" && CITIES[city] && slug === CLOSING_SOON_SLUG) html = renderClosingSoon(city);
    // /london/coming-soon/ and /new-york/coming-soon/ (21 Dec 2026): new shows that have not opened yet.
    else if (type === "show" && CITIES[city] && slug === COMING_SOON_SLUG) html = renderComingSoon(city);
    // /new-york/monday/: the Broadway shows that play on the next four Mondays, from the stored
    // weekly schedules (each week only while it is within 8 weeks).
    else if (type === "show" && MONDAY_CITIES.includes(city) && slug === MONDAY_SLUG) {
      const now = new Date();
      const weeks = await Promise.all(nextMondays(now).map(async m => {
        if ((Date.parse(m + "T12:00:00Z") - now.getTime()) / 86400000 > 56) return null;
        try { return await cachedSchedule(city, new Date(m + "T12:00:00Z")); }
        catch (err) { console.error("monday schedule failed", city, m, err?.message || err); return null; }
      }));
      html = renderMondays(city, weeks, { now });
      cache = weeks.some(Boolean) ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    // /new-york/sunday-evening/: the Broadway shows that play on the next four Sunday evenings. A
    // Sunday is the last day of its stored week, so each is read from the week that starts the Monday before.
    else if (type === "show" && SUNDAY_EVENING_CITIES.includes(city) && slug === SUNDAY_EVENING_SLUG) {
      const now = new Date();
      const weeks = await Promise.all(nextSundays(now).map(async s => {
        const start = mondayOf(s);
        if ((Date.parse(start + "T12:00:00Z") - now.getTime()) / 86400000 > 56) return null;
        try { return await cachedSchedule(city, new Date(start + "T12:00:00Z")); }
        catch (err) { console.error("sunday schedule failed", city, s, err?.message || err); return null; }
      }));
      html = renderSundayEvenings(city, weeks, { now });
      cache = weeks.some(Boolean) ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    // /london/sunday/ (18 Dec 2026): the West End shows on the next four Sundays, matinees included,
    // read like the Sunday-evening page (each Sunday from the week that starts the Monday before).
    else if (type === "show" && SUNDAY_CITIES.includes(city) && slug === SUNDAY_SLUG) {
      const now = new Date();
      const weeks = await Promise.all(nextSundays(now).map(async s => {
        const start = mondayOf(s);
        if ((Date.parse(start + "T12:00:00Z") - now.getTime()) / 86400000 > 56) return null;
        try { return await cachedSchedule(city, new Date(start + "T12:00:00Z")); }
        catch (err) { console.error("sunday schedule failed", city, s, err?.message || err); return null; }
      }));
      html = renderSundays(city, weeks, { now });
      cache = weeks.some(Boolean) ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    // /london/this-weekend/ and /new-york/this-weekend/ (15 Dec 2026): every show on the coming
    // Saturday and Sunday, from the rolling 7-day stored schedule (it always holds the coming weekend).
    // A shorter edge cache than the other pages, so the page moves on to the next weekend soon after
    // the last one ends.
    else if (type === "show" && CITIES[city] && slug === WEEKEND_SLUG) {
      const now = new Date();
      let week = null;
      try { week = await cachedSchedule(city, now); } catch (err) { console.error("weekend schedule failed", city, err?.message || err); }
      let spShows = [];
      try { spShows = await Promise.race([loadSeatPlanShows(CITIES[city].data), new Promise(r => setTimeout(() => r([]), 4000))]); } catch { spShows = []; }
      html = renderWeekend(city, week, { now, spShows });
      cache = week ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=10800" : "public, max-age=60, s-maxage=600";
    }
    // /london/this-week/ and /new-york/this-week/ (1 Jan 2027): the week's timetable, a tap on a time
    // opens its ticket buttons. Same weeks and stored copies as the matinee page. A week that isn't
    // offered (an old shared link) goes to the next seven days, keeping the link's tracking name.
    else if (type === "show" && CITIES[city] && slug === WEEK_SLUG) {
      const now = new Date(), weeks = matineeWeekOptions(now), week = String(q.week || "");
      if (week && !weeks.includes(week)) {
        const utm = /^[\w-]{1,60}$/.test(String(q.utm_source || "")) ? `?utm_source=${q.utm_source}` : "";
        res.statusCode = 302;
        res.setHeader("Location", `/${city}/${WEEK_SLUG}/${utm}`);
        res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
        return res.end();
      }
      let data = null;
      try { data = await cachedSchedule(city, week ? new Date(week + "T12:00:00Z") : now); } catch (err) { console.error("week schedule failed", city, err?.message || err); }
      const [spShows, tm] = await Promise.all([
        Promise.race([loadSeatPlanShows(CITIES[city].data), new Promise(r => setTimeout(() => r([]), 4000))]).catch(() => []),
        data ? ticketmasterExtras(city, [data.start, data.end]) : { performances: [], complete: false }
      ]);
      html = renderWeek(city, data, { now, week, weeks, spShows, extras: tm.performances });
      cache = data && tm.complete ? "public, max-age=300, s-maxage=3600, stale-while-revalidate=10800" : "public, max-age=60, s-maxage=600, stale-while-revalidate=3600";
    }
    // /new-york/mlk-weekend/ (23 Dec 2026) and /new-york/presidents-day-weekend/ (28 Dec 2026): the Saturday and Sunday are the end of one stored week and
    // the holiday Monday starts the next; each week is read only while it is within 8 weeks. The first
    // also holds the Monday before, which shows which performances are holiday extras.
    else if (type === "show" && MLK_CITIES.includes(city) && holidayWeekendKey(slug)) {
      const now = new Date();
      const which = holidayWeekendKey(slug);
      const [saturday, , monday] = holidayWeekend(which, now).dates;
      const weeks = await Promise.all([mondayOf(saturday), monday].map(async m => {
        if ((Date.parse(m + "T12:00:00Z") - now.getTime()) / 86400000 > 56) return null;
        try { return await cachedSchedule(city, new Date(m + "T12:00:00Z")); }
        catch (err) { console.error("holiday weekend schedule failed", which, city, m, err?.message || err); return null; }
      }));
      let spShows = [];
      try { spShows = await Promise.race([loadSeatPlanShows(CITIES[city].data), new Promise(r => setTimeout(() => r([]), 4000))]); } catch { spShows = []; }
      html = renderHolidayWeekend(which, city, weeks, { now, spShows });
      cache = weeks.every(Boolean) ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    else if (type === "show" && CITIES[city] && slug === CHRISTMAS_WEEK_SLUG) {
      // The whole Christmas-to-New-Year fortnight: the stored schedules of its two weeks, each only
      // while it is within 8 weeks (as the day pages).
      const now = new Date();
      const range = christmasWeekRange(now);
      const weeks = await Promise.all(range.mondays.map(async m => {
        if ((Date.parse(m + "T12:00:00Z") - now.getTime()) / 86400000 > 56) return null;
        try { return await cachedSchedule(city, new Date(m + "T12:00:00Z")); }
        catch (err) { console.error("christmas week schedule failed", city, m, err?.message || err); return null; }
      }));
      let spShows = [];
      try { spShows = await Promise.race([loadSeatPlanShows(CITIES[city].data), new Promise(r => setTimeout(() => r([]), 4000))]); } catch { spShows = []; }
      html = renderChristmasWeek(city, weeks, { now, spShows });
      cache = weeks.some(Boolean) ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    else if (type === "show" && CITIES[city] && HOLIDAY_DAYS[slug]) {
      // Christmas & New Year day pages: the planner schedule for the week the day falls in (the same
      // stored copy as the holiday-week matinee page), only while the day is within 8 weeks.
      const now = new Date();
      const date = holidayDate(slug, now);
      let data = null;
      if ((Date.parse(date + "T12:00:00Z") - now.getTime()) / 86400000 <= 56) {
        try { data = await cachedSchedule(city, new Date(mondayOf(date) + "T12:00:00Z")); }
        catch (err) { console.error("holiday page schedule failed", city, slug, err?.message || err); }
      }
      let spShows = [];
      try { spShows = await Promise.race([loadSeatPlanShows(CITIES[city].data), new Promise(r => setTimeout(() => r([]), 4000))]); } catch { spShows = []; }
      html = renderHolidayDay(city, slug, data, { now, spShows });
      cache = data ? "public, max-age=300, s-maxage=43200, stale-while-revalidate=86400" : "public, max-age=60, s-maxage=600";
    }
    else if (type === "show" && CITIES[city] && /^[a-z0-9-]{1,80}$/.test(slug)) {
      const meta = {};
      const check = q.check === "1";
      // Starting prices come from the planner's stored schedule (London Box Office / Broadway.com).
      const schedule = await storedSchedule(city, new Date());
      // The same stored copies give the times of a show Ticketmaster doesn't list (29 Dec 2026).
      html = await renderShow(city, slug, { meta, check, schedule, laterWeeks: () => storedLaterWeeks(city) });
      // Cache pages with live times for 6 hours; retry sooner if Ticketmaster was unavailable,
      // or if the page has no times and the stored schedule could not be read either.
      // ?check=1 shows Ticketmaster diagnostics and is never cached or indexed.
      // A page without a SeatPlan button because SeatPlan's list could not be read whole is kept half an
      // hour, not six: SeatPlan is the only ticket button some shows have.
      const spOk = meta.seatplan || seatPlanListReady(CITIES[city].data);
      cache = check ? "no-store" : meta.tmOk && (meta.hasTimes || schedule) ? (spOk ? "public, max-age=300, s-maxage=21600, stale-while-revalidate=86400" : "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600") : "public, max-age=60, s-maxage=600";
      if (check) res.setHeader("X-Robots-Tag", "noindex");
    }
    else if (type === "about") html = renderAbout();
    else if (type === "privacy") html = renderPrivacy();
    else if (type === "terms") html = renderTerms();
    else if (type === "guide" && !slug) html = renderGuidesIndex();
    else if (type === "guide" && /^[a-z0-9-]{1,80}$/.test(slug)) html = renderGuide(slug);
    if (!html) {
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
      return res.status(404).send(notFound());
    }
    res.setHeader("Cache-Control", cache);
    res.status(200).send(html);
  } catch (err) {
    console.error("page render failed", type, city, slug, err);
    res.setHeader("Cache-Control", "no-store");
    res.status(500).send('<!doctype html><meta charset=utf-8><title>Temporarily unavailable</title><p style="font-family:sans-serif;padding:24px">This page is temporarily unavailable. <a href="/">Open the planner</a></p>');
  }
}
