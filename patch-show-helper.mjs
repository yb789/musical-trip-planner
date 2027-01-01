import fs from 'node:fs';
import { holidayDayUrls } from './lib/site-pages.js';

// Inlines the opening screen + "Help me choose" helper, with the show guide data for both cities.
const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
const css = fs.readFileSync('show-helper.css', 'utf8');
// home-sky.js: the drawn skyline at the top of the opening screen.
// show-taste.js + show-art.js: the matching and the drawings of "Help me choose" (1 Jan 2027).
const js = ['home-sky.js', 'show-taste.js', 'show-art.js', 'show-helper.js'].map(f => fs.readFileSync(f, 'utf8')).join('\n');
const tastes = JSON.parse(fs.readFileSync('data/show-tastes.json', 'utf8'));
const guide = {
  london: JSON.parse(fs.readFileSync('data/shows-london.json', 'utf8')),
  broadway: JSON.parse(fs.readFileSync('data/shows-broadway.json', 'utf8'))
};
// Keep only what the page needs, and make the JSON safe inside a <script> tag. ltd = the show's London
// Theatre Direct page (9 Dec 2026), which the planner's Buy tickets box offers first in London.
const slim = Object.fromEntries(Object.entries(guide).map(([city, d]) => [city, {
  shows: d.shows.map(({ id, title, match, venue, status, dates, bookingUntil, limitedRun, vibes, audience, familiar, runtime, blurb, listen, kind, offBroadway, offWestEnd, tickets, parts, partsNote, venueBox, closed, ltd }) =>
    ({ id, title, match, venue, status, dates, bookingUntil, limitedRun, vibes, audience, familiar, runtime, blurb, listen, ...(kind ? { kind } : {}), ...(offBroadway ? { offBroadway: true } : {}), ...(offWestEnd ? { offWestEnd: true } : {}), ...(tickets ? { tickets } : {}), ...(parts ? { parts, partsNote } : {}), ...(venueBox ? { venueBox } : {}), ...(closed ? { closed: true } : {}), ...(ltd ? { ltd } : {}) }))
}]));
const safe = o => JSON.stringify(o).replace(/</g, '\\u003c');
const data = safe(slim);
const tasteData = safe({ london: tastes.london, broadway: tastes.broadway, nouns: tastes.nouns });

s = s.replace(/\s*<style id=["']show-helper-style["'][\s\S]*?<\/style>\s*/gi, '\n');
s = s.replace(/\s*<script id=["']show-helper-flag["'][\s\S]*?<\/script>\s*/gi, '\n');
s = s.replace(/\s*<script id=["']show-helper-script["'][\s\S]*?<\/script>\s*/gi, '\n');
// Crawlable links from the planner's intro to the show pages and guides.
s = s.replace(/\s*<p id="mh-browse"[\s\S]*?<\/p>/, '');
// 10 Dec 2026 (Yuval's choice): while New Year's Eve / New Year's Day are listed (on the build day),
// the line also links those day pages, so the site's strongest page points Google at them.
// 30 Dec 2026 (Yuval's yes): when they are over, "ending soon" and "coming soon" take their place. The page
// is only built when something is merged, so both sets are written here and show-helper.js (soonLinks) shows
// the right one by the date in each city. A page built after the holidays has only the second set.
const SOON_CITIES = [
  { key: 'london', slug: 'london', tz: 'Europe/London', eve: "New Year's Eve in London", day: "New Year's Day in London", ending: 'West End shows ending soon', coming: 'West End shows coming soon' },
  { key: 'broadway', slug: 'new-york', tz: 'America/New_York', eve: "New Year's Eve on Broadway", day: "New Year's Day on Broadway", ending: 'Broadway shows ending soon', coming: 'Broadway shows coming soon' }
];
const cityLinks = SOON_CITIES.map(c => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: c.tz }).format(new Date());
  const days = holidayDayUrls(new Date(today + 'T12:00:00Z')).filter(d => d.citySlug === c.slug && (d.slug === 'new-years-eve' || d.slug === 'new-years-day'));
  const link = (attrs, url, text) => `<span data-city="${c.key}" ${attrs}> · <a href="${url}">${text}</a></span>`;
  return days.map(d => link(`data-until="${d.date}"`, d.url, d.slug === 'new-years-eve' ? c.eve : c.day)).join('')
    + link(`data-soon${days.length ? ' hidden' : ''}`, `/${c.slug}/closing-soon/`, c.ending)
    + link(`data-soon${days.length ? ' hidden' : ''}`, `/${c.slug}/coming-soon/`, c.coming);
}).join('');
s = s.replace(/(<section class="intro panel">[\s\S]*?)(<\/section>)/, (m, a, b) => `${a}<p id="mh-browse" class="small">Browse: <a href="/london/">West End musicals</a> · <a href="/new-york/">Broadway musicals</a>${cityLinks} · <a href="/guides/">Theatre trip guides</a></p>${b}`);
// The "Find a show by name" box on the opening screen (static/show-search.js, shared with the site pages).
s = s.replace(/\s*<script id=["']show-search-script["'][^>]*><\/script>/gi, '');
s = s.replace(/\s*<link id=["']mh-font["'][^>]*>/gi, '');
s = s.replace('</head>', `<link id="mh-font" rel="preload" href="/fonts/fraunces-700-latin.woff2" as="font" type="font/woff2" crossorigin>\n<script id="show-search-script" defer src="/show-search.js?v=2"></script>\n<script id="show-helper-flag">window.MH_SHARED_PLAN=/[?&]plan=/.test(location.search)</script>\n<style id="show-helper-style">\n${css}\n</style>\n</head>`);
s = s.replace('</body>', `<script id="show-helper-script">\nwindow.SHOW_GUIDE=${data};\nwindow.SHOW_TASTES=${tasteData};\n${js}\n</script>\n</body>`);

fs.writeFileSync(file, s);
console.log(`Show helper inlined (${guide.london.shows.length} London, ${guide.broadway.shows.length} Broadway shows).`);
