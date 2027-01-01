import fs from 'node:fs';

// Wording and trust fixes from the UX review of 10 Dec 2026 ("batch A", Yuval 13 Dec 2026: "do A").
// Runs last, so it sees the planner's final text:
//  - the planner header's jargon pill ("Live date-specific schedules · duplicate musicals require
//    confirmation") goes;
//  - the show filter says what it does ("Hide shows you don't want · 25 of 25 shown", not "Filter
//    musicals · 25 of 25 kept");
//  - "Your plan is ready" no longer says "No rush to book everything now", and its note names every
//    seller whose links the files carry;
//  - the ticket disclaimer names London Theatre Direct with SeatPlan and Ticketmaster (all three are
//    Impact affiliate links);
//  - saving the plan: one main "Save as PDF", then Add to calendar and Share link, and the Excel file
//    as a small link (on a phone it is the least useful of the four).

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('WORDING_PATCH')) { console.log('patch-wording: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-wording: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}

mustReplace('<div class="badge">Live date-specific schedules · duplicate musicals require confirmation</div>', '', 'header pill');

mustReplace('<span id="sidebarToggleLabel">Filter musicals</span>', '<span id="sidebarToggleLabel">Hide shows you don\'t want</span>', 'filter label');
mustReplace("$('sidebarToggleLabel').textContent=`Filter musicals · ${kept} of ${available.length} kept`",
  "$('sidebarToggleLabel').textContent=`Hide shows you don't want · ${kept} of ${available.length} shown`", 'filter label with count');
mustReplace("musicals'} available on this date kept`", "musicals'} available on this date shown`", 'filter count');

mustReplace('<p class="book-intro"><b>No rush to book everything now: <b>the PDF and Excel files include the ticket links (SeatPlan, Ticketmaster) for your shows, so you can book straight from them later.</b></b></p>',
  '<p class="book-intro">Book now, or save the PDF: it keeps a ticket link for every show (London Theatre Direct, SeatPlan or Ticketmaster), so you can book from it later.</p>',
  'save note');

mustReplace('Some ticket links (SeatPlan, Ticketmaster) are affiliate links',
  'Some ticket links (London Theatre Direct, SeatPlan, Ticketmaster) and the hotel links are affiliate links', 'disclaimer');

mustReplace('<button id="excelBtn" class="primary">Export to Excel</button><button id="pdfBtn" class="primary">Export to PDF</button><button id="icsBtn" class="primary">Add to calendar</button><button id="shareBtn2">Share link</button><button id="returnBtn">Return to planner</button>',
  '<button id="pdfBtn" class="primary">Save as PDF</button><button id="icsBtn">Add to calendar</button><button id="shareBtn2">Share link</button><button id="excelBtn" class="link-btn">Excel file</button><button id="returnBtn">Return to planner</button>',
  'export buttons');

const css = '#exportPanel .actions{justify-content:flex-start}'
  + '#exportPanel .link-btn{background:none;border:0;box-shadow:none;padding:10px 6px;min-height:44px;color:var(--muted,#6b6157);text-decoration:underline;font-weight:500}';
mustReplace('</head>', `<style id="wording-css">/* WORDING_PATCH */\n${css}</style>\n</head>`, 'head');

fs.writeFileSync(file, s);
console.log('patch-wording: plain planner wording, seller notes, save buttons.');
