import fs from 'node:fs';
import { THEATRE_IDS } from './lib/theatre-access.js';

// "Stairs and step-free seats" links in the planner (30 Dec 2026, Yuval). Gives the page the theatres that
// /london/step-free-seats/ and /new-york/step-free-seats/ cover; booking-checklist.js draws the link on a
// chosen show and in "Your plan is ready". Only names and ids go into the page, not the facts.

const file = 'index.html';
let s = fs.readFileSync(file, 'utf8');
if (s.includes('STEP_FREE_PATCH')) { console.log('patch-step-free-seats: already applied.'); process.exit(0); }
if (s.split('</head>').length !== 2) { console.error('patch-step-free-seats: expected one </head>'); process.exit(1); }

const css = '.sit-link{display:inline-block;padding:5px 0;font-size:13px;color:#1f4b3f;text-decoration:underline;text-underline-offset:2px}.card-links .sit-link{flex-basis:100%}';
// The key is theatreKey() of lib/theatre-access.js, for the browser.
const js = `window.mhSeatInfo=(function(){const ids=${JSON.stringify(THEATRE_IDS)};const key=v=>String(v||'').replace(/\\s*·\\s*Off-Broadway$/,'').toLowerCase().normalize('NFKD').replace(/\\p{M}/gu,'').replace(/[^a-z0-9]+/g,'');return function(city,venue){const c=city==='london'?'london':'new-york',id=ids[c][key(venue)];return id?'/'+c+'/step-free-seats/#'+id:''}})();`;
s = s.replace('</head>', () => `<style>/* STEP_FREE_PATCH */${css}</style>\n<script>${js}</script>\n</head>`);
fs.writeFileSync(file, s);
console.log('patch-step-free-seats: theatre list added for the planner.');
