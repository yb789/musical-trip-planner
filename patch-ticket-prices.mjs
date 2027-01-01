import fs from 'node:fs';

// "Sold out" under a start time on the day cards, where the listing site says so. The schedule APIs attach
// a third element to a performance tuple: [name, time, {from:"£30", url:"<per-performance booking link>",
// soldOut:true}]; older responses and the London calendar fallback have no third element.
// The "from £30" shown here too until 1 Jan 2027 was Broadway.com's or London Box Office's price, which
// have no button in the planner (Yuval: "we don't trust these numbers"; "Remove them there too").
// Runs after patch-show-kinds-2.mjs (anchors on the time cell it produces).
const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
function edit(from, to) {
  if (!s.includes(from)) { console.error('patch-ticket-prices: anchor not found: ' + from.slice(0, 80)); process.exit(1); }
  s = s.replace(from, to);
}
edit('function cards(items){',
  "const PRICE_SRC={london:'London Box Office',broadway:'Broadway.com'};" +
  "function perfMetaOf(name,time){const e=(current().schedule[state.active]||[]).find(x=>x[0]===name&&x[1]===time);return (e&&e[2])||null}" +
  "function soldOutHtml(name,t){const m=perfMetaOf(name,t);if(!m)return '';const src=PRICE_SRC[state.city]||'the seller';" +
  "if(m.soldOut)return `<span class=\"sold-out\" title=\"${src} lists this performance as sold out. Other sellers may still have seats.\">Sold out</span>`;return ''}" +
  'function cards(items){');
edit("(partLabel(name,t,state.active)?`<span class=\"part-label\">${partLabel(name,t,state.active)}</span>`:'')).join('<br>')",
     "(partLabel(name,t,state.active)?`<span class=\"part-label\">${partLabel(name,t,state.active)}</span>`:'')+soldOutHtml(name,t)).join('<br>')");
const css = '.sold-out{display:block;font:600 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.01em;cursor:help;color:#b4232c}';
if (!s.includes('.sold-out{')) s = s.replace('</style>', css + '</style>');
fs.writeFileSync(file, s);
console.log('patch-ticket-prices: "Sold out" under start times.');
