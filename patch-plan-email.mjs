import fs from 'node:fs';

// "Email me my plan" at the top of "Your plan is ready" (2 Jan 2027). See plan-email.js and lib/plan-email.js.
// Runs after patch-booking-checklist.mjs, which writes that panel.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('PLAN_EMAIL_PATCH')) { console.log('patch-plan-email: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-plan-email: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}

const box = `<section id="mailPlan" aria-label="Email me my plan"><div class="mail-top"><span>Not booking yet?</span><button type="button" class="mail-open" aria-expanded="false" aria-controls="mailForm">Email me my plan</button></div><form id="mailForm" class="hidden" novalidate><label class="mail-address">Your email<input type="email" name="email" autocomplete="email" inputmode="email" maxlength="254"></label><label class="mail-tick"><input type="checkbox" name="remind"><span>Also remind me once before my trip</span></label><label class="mail-tick"><input type="checkbox" name="news"><span>Be a member, free: updates about closing shows and new releases, once a week at most</span></label><label class="mail-city hidden">Updates for <select name="city"><option value="london">London</option><option value="broadway">New York</option><option value="both">London and New York</option></select></label><div class="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div><button type="submit" class="primary">Send my plan</button><p class="mail-note">With no box ticked, we send your plan once and don't keep your address. If you tick one, the email has a link that deletes your address. <a href="/privacy/#email" target="_blank" rel="noopener">Privacy</a></p></form><p class="mail-say" role="status" aria-live="polite"></p></section>`;
mustReplace('<h2>Your plan is ready</h2><h3>Book your tickets</h3>', `<h2>Your plan is ready</h2>${box}<h3>Book your tickets</h3>`, 'export panel');
mustReplace('</head>', `<style id="plan-email-css">/* PLAN_EMAIL_PATCH */\n${fs.readFileSync('plan-email.css', 'utf8')}</style>\n</head>`, 'head');
mustReplace('</body>', `<script id="plan-email-script">\n${fs.readFileSync('plan-email.js', 'utf8')}\n</script>\n</body>`, 'body');

fs.writeFileSync(file, s);
console.log('patch-plan-email: Email me my plan in "Your plan is ready".');
