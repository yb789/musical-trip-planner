import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// Vercel build entry point. vercel.json's buildCommand is limited to 256 characters,
// so the patch chain lives here. Order matters: later patches target strings that
// earlier patches produce.
const patches = [
  'patch-index.mjs',
  'patch-share-plan.mjs',
  'patch-ticket-links-placement.mjs',
  'patch-calendar-v2.mjs',
  'patch-price-simple.mjs',
  'patch-no-past-dates.mjs',
  'patch-date-calendar.mjs',
  'patch-ticket-confirmation.mjs',
  'patch-seatplan-link.mjs',
  'patch-affiliate-links.mjs',
  'patch-show-tooltip.mjs',
  'patch-show-helper.mjs',
  'patch-pdf-export.mjs',
  'patch-about-links.mjs',
  'patch-finish-bar.mjs',
  'patch-city-theme.mjs',
  'patch-events.mjs',
  'patch-group-times.mjs',
  'patch-show-kinds.mjs',
  'patch-show-kinds-2.mjs',
  'patch-ticket-prices.mjs',
  'patch-ics.mjs',
  'patch-concerts.mjs',
  'patch-booking-checklist.mjs',
  'patch-gift-card.mjs',
  'patch-plan-email.mjs',
  'patch-next-day.mjs',
  'patch-pwa.mjs',
  'patch-calendar-planner.mjs',
  'patch-planner-find.mjs',
  'patch-translate-no.mjs',
  'patch-plan-reveal.mjs',
  'patch-close-x.mjs',
  'patch-wording.mjs',
  'patch-planner-top.mjs',
  'patch-step-free-seats.mjs'
];

for (const patch of patches) {
  console.log(`\n> node ${patch}`);
  execFileSync(process.execPath, [patch], { stdio: 'inherit' });
}

fs.mkdirSync('public', { recursive: true });
fs.copyFileSync('index.html', 'public/index.html');
// static/ is copied recursively (includes .well-known/assetlinks.json for the Android app).
fs.cpSync('static', 'public', { recursive: true });
// Replaces the static sitemap with one listing every show page and guide.
execFileSync(process.execPath, ['build-sitemap.mjs'], { stdio: 'inherit' });
// Show names for the "Find a show by name" box on the site pages (static/show-search.js).
execFileSync(process.execPath, ['build-show-index.mjs'], { stdio: 'inherit' });
console.log('\nBuild complete: public/index.html written.');
