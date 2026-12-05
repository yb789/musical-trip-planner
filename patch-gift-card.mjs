import fs from 'node:fs';
import { GIFT_CARD_CSS } from './lib/gift-card-style.js';

// "Make it a gift" (2026-11-28, Christmas push #5): a section in the Finish planning panel that opens
// a dialog for printing a gift card for the trip. The site sells no tickets; the card tells the
// giver to buy them from the seller first and says on the card that it is not a ticket.
// Runs after patch-booking-checklist.mjs (it targets the panel that patch writes).
// Inlines gift-card.css and gift-card.js.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('GIFT_CARD_PATCH')) { console.log('patch-gift-card: already applied.'); process.exit(0); }

function mustReplace(search, replacement, label) {
  const n = s.split(search).length - 1;
  if (n !== 1) { console.error(`patch-gift-card: expected one match for "${label}", found ${n}`); process.exit(1); }
  s = s.replace(search, () => replacement);
}

mustReplace(
  '<div id="bookList"></div><h3>Save or share your plan</h3>',
  '<div id="bookList"></div><div class="gift-entry"><h3>Giving this trip as a gift? 🎁</h3><p class="book-intro">Make a card to wrap with the dates and the shows. Each show says whether it is booked and paid (book it above from the ticket seller: we don\'t sell tickets) or planned, to book together later. Haven\'t picked dates yet? Make a promise card instead.</p><button type="button" id="giftBtn">Make it a gift</button></div><h3>Save or share your plan</h3>',
  'export panel gift section'
);

const css = fs.readFileSync('gift-card.css', 'utf8');
const js = fs.readFileSync('gift-card.js', 'utf8');
// ?gift=1 (links from the gift guide and the Christmas posts) turns on gift mode. Caught in <head>,
// because the opening screen's own script rewrites the address before gift-card.js runs.
const catcher = `<script id="gift-mode-catcher">try{if(/[?&]gift=1(&|$)/.test(location.search))sessionStorage.setItem('mtpGiftMode','1')}catch(e){}</script>`;
mustReplace('</head>', `<style id="gift-card-css">/* GIFT_CARD_PATCH */\n${css}\n${GIFT_CARD_CSS}</style>\n${catcher}\n</head>`, 'head');
s = s.replace('</body>', `<script id="gift-card-script">\n${js}\n</script>\n</body>`);

fs.writeFileSync(file, s);
console.log('patch-gift-card: Make it a gift section and printable card.');
