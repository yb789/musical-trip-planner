// Stairs, lifts and step-free seats, theatre by theatre (30 Dec 2026, Yuval's "do it").
// Read by /london/step-free-seats/, by the "Theatre" box of each show page and by the planner
// (patch-step-free-seats.mjs). Broadway: lib/theatre-access-ny.js, same shape.
//
// RULES FOR THIS FILE: a mistake here can leave a disabled visitor stuck at a staircase.
// - Every fact comes from the theatre's OWN access page (`url`), read twice. Never from a ticket
//   seller, a seat-review site or memory. Phone numbers and emails missing there come from the
//   Official London Theatre access guide (DIRECTORY below).
// - What the page does not say is left out or said to be missing. "No lift" only where the theatre
//   itself says so.
// - `copy` is set when only a saved copy of the page could be read: its date, or "undated".
// - After changing an entry, set its `checked` date.
//
// levels: [name, steps, note]. steps = the theatre's own count (from the foyer or the street, as it
// counts them); null = the page gives no number. way: "level" = step-free seats with no lift needed,
// "lift" = step-free seats by a lift or stair climber, "ask" = the page is not clear enough.
import { NY_THEATRES } from "./theatre-access-ny.js";
export const DIRECTORY = "https://officiallondontheatre.com/app/uploads/2026/09/Access-Venue-Information-Guide-April-2026-VERSION-2.pdf";
const ATG = { phone: "0333 009 5399", hours: "Mon to Sat, 9am to 6pm" };
const NIMAX = { phone: "0330 333 4815", hours: "Mon to Sat, 10am to 7:30pm", email: "access@nimaxtheatres.com" };
const DMT = { phone: "0344 482 5137", email: "access@delfontmackintosh.co.uk" };
const LW = { phone: "020 7087 7966", email: "access@lwtheatres.co.uk" };
const atg = slug => `https://www.atgtickets.com/venues/${slug}/access/`;
const dmt = slug => `https://www.delfontmackintosh.co.uk/theatres/${slug}`;
const lw = slug => `https://lwtheatres.co.uk/access/${slug}/`;
const nimax = slug => `https://nimaxtheatres.com/accessibility/#${slug}`;
const checked = "2026-12-30";

export const THEATRES = [
  { id: "adelphi", name: "Adelphi Theatre", way: "level", stepFree: "Stalls", ...LW, email: "access@adelphitheatre.co.uk", url: lw("adelphi-theatre"), copy: "undated", checked,
    levels: [["Stalls", 0, "level access, by a ramp at the front doors"], ["Dress Circle", 41], ["Upper Circle", 71]],
    wheelchair: "Two spaces in Stalls row X. Any Stalls aisle seat can be used to transfer." , toilet: "Ground level, near the Stalls entrance." },
  { id: "aldwych", name: "Aldwych Theatre", way: "level", stepFree: "Dress Circle, row C", phone: "020 7836 5537", email: "aldwych.access@nederlander.co.uk", url: "https://nederlander.co.uk/aldwych/accessibility/", checked,
    levels: [["Stalls", 25, "down, in three flights, after 5 steps up to the foyer"], ["Dress Circle", 0, "row C is step-free from the Drury Lane side door; the back of the level is 15 steps up from the foyer"], ["Grand Circle", 24, "then 3 steps for every row inside"]],
    wheelchair: "Dress Circle row C, seats 1 and 25. Boxes D and E also take a wheelchair, with a restricted view.", toilet: "In the foyer, reached from street level.",
    tip: "The theatre lists full legroom at Stalls C1, C21, J1 to J5 and J19 to J23. It does not recommend the Grand Circle if stairs are hard for you." },
  { id: "ambassadors", name: "Ambassadors Theatre", way: "lift", stepFree: "Stalls", ...ATG, url: atg("ambassadors-theatre"), checked,
    levels: [["Stalls", null, "step-free by platform lift from the foyer"], ["Circle", 5, "to row F; the page gives no count for other rows"]],
    wheelchair: "Two spaces, in Stalls rows E and G. The lift takes chairs up to 85cm wide, 120cm long and 400kg.", toilet: "In the Stalls bar area." },
  { id: "apollo", name: "Apollo Theatre", way: "lift", stepFree: "Stalls", ...NIMAX, url: nimax("apollo-theatre"), checked,
    levels: [["Stalls", 22, "down, or by platform stair lift"], ["Dress Circle", 12], ["Grand Circle", 41], ["Balcony", 92]],
    wheelchair: "In the Stalls. The stair lift is 100cm by 80cm and takes up to 300kg. The front door has 1 step, with a ramp on request.", toilet: "In the Stalls." },
  { id: "apollo-victoria", name: "Apollo Victoria Theatre", way: "lift", stepFree: "Dress Circle, row F", ...ATG, email: "apollovictoriaaccess@atgentertainment.com", url: atg("apollo-victoria-theatre"), checked,
    levels: [["Stalls", 33, "down; there is no lift to the Stalls"], ["Dress Circle", 17, "to row F, or step-free by two platform lifts"]],
    wheelchair: "Four spaces, at the ends of Circle row F. The lifts take chairs up to 72cm wide, 93cm long and 150kg with the person in it.", toilet: "In the main foyer.",
    tip: "Book the lifts in advance and come 30 to 45 minutes early. They cannot run during the show." },
  { id: "barbican", name: "Barbican Theatre", match: ["Barbican Centre"], way: "lift", stepFree: "back of the Stalls, and Upper Circle row B", phone: "020 7101 1188", hours: "every day, 10am to 5:30pm", email: "access@barbican.org.uk", url: "https://www.barbican.org.uk/sites/default/files/documents/2024-06/Access%20Guide%20Feb%202024%20update%20v3.pdf", copy: "guide of February 2024", checked,
    levels: [["Stalls", null, "lifts go to every floor; the back row suits people who walk only a little"], ["Upper Circle", null, "row B by platform lift, with staff help"]],
    wheelchair: "Four spaces at the back of the Stalls and four in row B of the Upper Circle.", toilet: "Two, reached by lift, open during performances." },
  { id: "bridge", name: "Bridge Theatre", way: "level", stepFree: "Gallery 1, and the Stalls by lift", phone: "0333 320 0051", email: "access@bridgetheatre.co.uk", url: "https://bridgetheatre.co.uk/accessibility/physical-access", copy: "undated", checked,
    levels: [["Stalls", 21, "down, or by platform lift"], ["Gallery 1", 0, "level access to the wheelchair spaces"], ["Gallery 2", 12, "up; no lift"]],
    wheelchair: "Gallery 1, row C.", toilet: "Two: ground floor and lower foyer.",
    tip: "The seating is rebuilt for each show, so use the plan for your own show. In an evacuation the Stalls can mean up to 22 steps." },
  { id: "cambridge", name: "Cambridge Theatre", way: "level", stepFree: "Stalls", ...LW, url: lw("cambridge-theatre"), copy: "undated", checked,
    levels: [["Stalls", 3, "down from the foyer, or step-free with a staff escort through Earlham Street"], ["Dress Circle", 31, "no lift"], ["Upper Circle", 67, "no lift"]],
    wheelchair: "Two spaces, at the ends of Stalls row N. Aisle seats in rows L to S can be used to transfer.", toilet: "Beside the Stalls entrance." },
  { id: "coliseum", name: "London Coliseum", way: "level", stepFree: "Stalls, and Dress Circle and Balcony row K by lift", phone: "020 7845 9300", email: "access@eno.org", url: "https://londoncoliseum.org/plan-your-visit/access/", checked,
    levels: [["Stalls", 0, "level from the street; row O is step-free"], ["Dress Circle", 0, "row K is step-free by lift; other rows have 2 steps each"], ["Upper Circle", 11, "up from the nearest lift; no step-free seats"], ["Balcony", 0, "row K is step-free by lift"]],
    wheelchair: "In the Stalls, the Stalls boxes and the Dress Circle.", toilet: "On all five levels." },
  { id: "criterion", name: "Criterion Theatre", way: "level", stepFree: "Upper Circle, row C", phone: "020 7839 8811", email: "boxoffice@criterion-theatre.co.uk", url: "https://www.criterion-theatre.co.uk/access-information", checked,
    levels: [["Upper Circle", 23, "down from Piccadilly Circus; row C has a step-free entrance"], ["Dress Circle", 32, "down; no lift"], ["Stalls", 54, "down; no lift"]],
    wheelchair: "Upper Circle row C. Moving into a theatre seat there takes at least 2 steps.", toilet: "Upper Circle, step-free from Jermyn Street.",
    tip: "This theatre is underground, so the top level is the easy one and the Stalls are the deepest. Ask about the Jermyn Street route, which has fewer steps." },
  { id: "dominion", name: "Dominion Theatre", way: "level", stepFree: "the Nederlander Box, and two Stalls spaces by lift", phone: "020 7927 0929", email: "dominion.access@nederlander.co.uk", url: "https://nederlander.co.uk/dominion/accessibility/", checked,
    levels: [["Stalls", null, "by wheelchair lift from the foyer; the page gives no step count"], ["Circle", 32, "to the entrance, then 21 down to the front or 28 up to the back; no lift"]],
    wheelchair: "Two in the Nederlander Box, reached from the street. Stalls ZZ50 and XX50 can be removed for one manual or light electric chair.", toilet: "In the Nederlander Box and in the Stalls (RADAR key; staff can help)." },
  { id: "drury-lane", name: "Theatre Royal Drury Lane", way: "level", stepFree: "Stalls, and Royal Circle and Grand Circle by lift", phone: "020 3925 2998", email: "access@lwtheatres.co.uk", url: lw("theatre-royal-drury-lane"), copy: "undated", checked,
    levels: [["Stalls", 0, "by ramps to row M"], ["Royal Circle", 39, "or by lift to row L"], ["Grand Circle", 66, "or by lift to row E"], ["Balcony", 112, "or by lift, then 2 steps to row B; no step-free seats"]],
    wheelchair: "Stalls row M, Royal Circle row K and Grand Circle row E. Stalls row C and other Stalls aisle seats suit people who transfer.", toilet: "On three of the four levels.",
    tip: "Use the Russell Street entrance for step-free access." },
  { id: "duchess", name: "Duchess Theatre", way: "lift", stepFree: "Stalls", ...NIMAX, url: nimax("duchess-theatre"), checked,
    levels: [["Stalls", 20, "down, or by stair climber"], ["Dress Circle", 11]],
    wheelchair: "In the Stalls. The stair climber is 87.5cm by 96.5cm and takes up to 400kg; some people have to move to the theatre's own manual chair. The front door has 1 step, with a ramp on request.", toilet: "In the Stalls." },
  { id: "fortune", name: "Fortune Theatre", way: "lift", stepFree: "back of the Dress Circle", ...ATG, url: atg("fortune-theatre"), copy: "undated", checked,
    levels: [["Stalls", 21, "down; no lift"], ["Dress Circle", 7, "or by platform lift from Crown Court"], ["Upper Circle", 40]],
    wheelchair: "Dress Circle F16. The lift takes chairs up to 74cm wide, 93cm long and 170kg, and no scooters or large electric chairs.", toilet: "Ground floor, beside the lift." },
  { id: "garrick", name: "Garrick Theatre", way: "level", stepFree: "Dress Circle", ...NIMAX, url: nimax("garrick-theatre"), checked,
    levels: [["Stalls", 24, "down"], ["Dress Circle", 0, "level from the foyer; 2 steps at the front door, with a ramp on request"], ["Grand Circle", 33, "25 up to the bar, then 8 down"]],
    wheelchair: "In the Dress Circle. The door ramp is 75cm wide.", toilet: "At foyer level." },
  { id: "gielgud", name: "Gielgud Theatre", way: "level", stepFree: "front of the Dress Circle, by the Rupert Street door", ...DMT, url: dmt("gielgud-theatre"), checked,
    levels: [["Stalls", 15], ["Dress Circle", 23, "or through the Rupert Street door, with a ramp over one 12cm step"], ["Grand Circle", 45]],
    wheelchair: "Up to two, in Dress Circle row A. Row B aisle seats are step-free for people who transfer.", toilet: "In the foyer." },
  { id: "gillian-lynne", name: "Gillian Lynne Theatre", way: "lift", stepFree: "Stalls, rows P and S", ...LW, url: lw("gillian-lynne-theatre"), copy: "undated", checked,
    levels: [["Stalls", null, "three floors up, by lift; the page gives no step count"], ["Dress Circle", 114, "or 24 after the lifts"]],
    wheelchair: "Two spaces in Stalls row P; S20 for people who transfer. The lift takes chairs up to 73cm wide and 123cm long.", toilet: "Two: bar level, and by the Stalls access entrance." },
  { id: "pinter", name: "Harold Pinter Theatre", way: "level", stepFree: "Dress Circle", ...ATG, url: atg("harold-pinter-theatre"), copy: "2026-10-05", checked,
    levels: [["Dress Circle", 0, "level access at the back; 8 to 10 steps down to the front rows, with no handrail"], ["Other levels", null, "the page gives no step counts"]],
    wheelchair: "Two spaces in the Dress Circle; rows E and F for people who transfer.", toilet: "In the foyer." },
  { id: "haymarket", name: "Theatre Royal Haymarket", way: "level", stepFree: "Stalls", phone: "020 7930 8800", email: "boxoffice@trh.co.uk", url: "https://trh.co.uk/access-for-all/", checked,
    levels: [["Stalls", 30, "down, or with no steps by another entrance: ask the security team"], ["Royal Circle", 24], ["Upper Circle and Gallery", 57]],
    wheelchair: "Two spaces at the back of the Stalls.", toilet: "At the back of the Stalls.",
    tip: "The step-free entrance opens 30 minutes before the show. The theatre advises Stalls seats if stairs are hard for you." },
  { id: "his-majestys", name: "His Majesty’s Theatre", way: "level", stepFree: "Stalls", ...LW, url: lw("his-majestys-theatre"), copy: "undated", checked,
    levels: [["Stalls", 0, "level access from Charles II Street"], ["Royal Circle", 32], ["Grand Circle", 63], ["Balcony", 90]],
    wheelchair: "Three places, at the aisle ends of Stalls rows E, J and M.", toilet: "At the back of the Stalls." },
  { id: "lyceum", name: "Lyceum Theatre", way: "level", stepFree: "Stalls", ...ATG, url: atg("lyceum-theatre"), checked,
    levels: [["Stalls", 12, "down, after 3 steps at the front, or level from the side door on Wellington Street"], ["Royal Circle", 12, "up to the landing, or by lift to row H; more steps to other rows"], ["Grand Circle", 83, "or by lift near row B, then at least 3 steps"]],
    wheelchair: "Six spaces in the Stalls.", toilet: "Two, on the step-free way to the Stalls.",
    tip: "The lift is reached from Exeter Street. Only the Stalls are free of steps inside." },
  { id: "lyric", name: "Lyric Theatre", way: "level", stepFree: "Dress Circle boxes, by the access entrance", ...NIMAX, url: nimax("lyric-theatre"), checked,
    levels: [["Stalls", 24, "down, after 4 steps at the front door"], ["Dress Circle", 2, "1 or 2 from the foyer, or step-free by the access entrance on Shaftesbury Avenue"], ["Grand Circle", 25], ["Balcony", 60]],
    wheelchair: "In the Dress Circle boxes on the left. The box doors are 73cm wide.", toilet: "In the Dress Circle." },
  { id: "noel-coward", name: "Noël Coward Theatre", way: "level", stepFree: "Boxes L and M", ...DMT, url: dmt("noel-coward-theatre"), checked,
    levels: [["Stalls", 31], ["Royal Circle", 6, "row G is the easiest once inside"], ["Grand Circle", 31], ["Balcony", 58]],
    wheelchair: "One, in Box M, by a ramp. Box L is for people who transfer.", toilet: "Near the foyer." },
  { id: "novello", name: "Novello Theatre", way: "lift", stepFree: "front of the Dress Circle", ...DMT, url: dmt("novello-theatre"), checked,
    levels: [["Stalls", 32], ["Dress Circle", 14, "or by wheelchair lift from Catherine Street"], ["Grand Circle", 39], ["Balcony", 61]],
    wheelchair: "Dress Circle AA11; A24 for people who transfer. The lift takes chairs up to 79cm by 120cm and 300kg.", toilet: "Dress Circle, step-free from row A." },
  { id: "palace", name: "Palace Theatre", way: "level", stepFree: "Stalls", ...NIMAX, url: nimax("palace-theatre"), checked,
    levels: [["Stalls", 20, "down, or by the access entrance on Shaftesbury Avenue (one 3cm step, ramp on request)"], ["Dress Circle", 30], ["Grand Circle", 56], ["Balcony", 77]],
    wheelchair: "In the Stalls.", toilet: "In the Stalls.",
    tip: "Harry Potter and the Cursed Child has its own access line: 0330 333 4410." },
  { id: "peacock", name: "Peacock Theatre", way: "level", stepFree: "Dress Circle row J, and Stalls row Y by lift", phone: "020 7863 8222", email: "access@sadlerswells.com", url: "https://www.sadlerswells.com/your-visit/accessibility/peacock-theatre/", checked,
    levels: [["Stalls", null, "two flights down, or by two lifts to row Y"], ["Dress Circle", null, "a few steps, or step-free to row J by the accessible entrance"]],
    wheelchair: "Two spaces in the Dress Circle and one in the Stalls.", toilet: "Yes; ask staff on arrival." },
  { id: "phoenix", name: "Phoenix Theatre", way: "lift", stepFree: "Dress Circle, row K", ...ATG, url: atg("phoenix-theatre"), copy: "2026-10-03", checked,
    levels: [["Stalls", 13, "down from Phoenix Street; no lift"], ["Dress Circle", 21, "or by lift from Charing Cross Road to the back row"], ["Grand Circle", 51, "no lift"]],
    wheelchair: "Dress Circle row K. The lift takes chairs up to 90cm wide, 140cm long and 400kg.", toilet: "Charing Cross Road foyer, and at the back of the Dress Circle.",
    tip: "The theatre says legroom is best in the Stalls and tightest in row A of both circles, and that the Grand Circle is not suitable if you have vertigo." },
  { id: "piccadilly", name: "Piccadilly Theatre", way: "lift", stepFree: "Stalls, and Royal Circle row A", ...ATG, url: atg("piccadilly-theatre"), checked,
    levels: [["Stalls", null, "step-free by platform lift from Sherwood Street"], ["Royal Circle", null, "row A (high numbers) is step-free; a few steps to rows B, C and D"], ["Other levels", null, "the page gives no step counts"]],
    wheelchair: "Three, in Stalls rows D, K and N. The lift takes up to 400kg.", toilet: "Ask staff for the nearest one to your seat." },
  { id: "playhouse", name: "Kit Kat Club at the Playhouse Theatre", way: "level", stepFree: "Stalls", ...ATG, url: atg("kit-kat-club-at-the-playhouse"), copy: "2026-10-11", checked,
    levels: [["Stalls", 0, "by the side door"], ["Dress Circle", 32, "to the front; no lift"], ["Upper Circle", 85, "no lift"]],
    wheelchair: "One space, and one more for a person who transfers. Contact the theatre first.", toilet: "Main foyer; step-free only from the Stalls." },
  { id: "prince-edward", name: "Prince Edward Theatre", way: "lift", stepFree: "Stalls, at the back and in the boxes", ...DMT, url: dmt("prince-edward-theatre"), checked,
    levels: [["Stalls", 24, "or by the lift in the main foyer"], ["Dress Circle", 13], ["Grand Circle", 58]],
    wheelchair: "Up to three in Stalls Box 1 (chairs up to 78cm wide). Stalls V12, X12 and Z12 are for people who transfer.", toilet: "At the back of the Stalls, by lift." },
  { id: "prince-of-wales", name: "Prince of Wales Theatre", way: "level", stepFree: "back of the Stalls", ...DMT, url: dmt("prince-of-wales-theatre"), checked,
    levels: [["Stalls", 0, "by Door B; Door A has 7 steps and Door C has 49"], ["Circle", 48, "to Door D; 61 to Door E"]],
    wheelchair: "On the aisle in Stalls rows T and U.", toilet: "In the Delfont Bar, by lift.",
    tip: "Look at the door letter before you book: in these Stalls it is the difference between no steps and 49." },
  { id: "sadlers-wells", name: "Sadler’s Wells Theatre", match: ["Sadler’s Wells"], way: "level", stepFree: "Stalls row J, and First Circle row M by lift", phone: "020 7863 8000", email: "access@sadlerswells.com", url: "https://www.sadlerswells.com/your-visit/accessibility/sadlers-wells-theatre/", checked,
    levels: [["Stalls", 0, "row J and side gallery seats 1 to 6 are step-free"], ["First Circle", 0, "row M by lift; row A by the Mezzanine, with staff"], ["Second Circle", null, "the lift reaches this level, but there are 2 steps to row F and 3 for each row after"]],
    wheelchair: "Three in Stalls row K and one in First Circle row M.", toilet: "Yes; ask staff on arrival.",
    tip: "First Circle row M has a partly restricted view, because of the level above it." },
  { id: "savoy", name: "Savoy Theatre", way: "level", stepFree: "the wheelchair space in the Dress Circle", ...ATG, url: atg("savoy-theatre"), checked,
    levels: [["Dress Circle", 32, "down from the foyer, or from street level in Carting Lane"], ["Stalls", 75, "down; no lift"], ["Grand Circle", null, "the page gives no step count"]],
    wheelchair: "One person with a companion, or two without, in the Dress Circle. Seats at the ends of row F (2 steps) and G (3 steps) are the easiest others.", toilet: "Dress Circle level.",
    tip: "The Stalls are the hardest seats to reach here, not the easiest. To use Carting Lane, someone must first tell the Stage Door in that street." },
  { id: "shaftesbury", name: "Shaftesbury Theatre", match: ["Judi Dench Theatre"], also: "being renamed the Judi Dench Theatre", way: "lift", stepFree: "Stalls", phone: "020 7379 5399", hours: "Mon to Sat, 10am to 6pm", url: "https://www.shaftesburytheatre.com/your-visit/accessibility/", checked,
    levels: [["Stalls", null, "by lift from the ground floor"], ["Royal Circle", null, "a small number of steps to the front, low-numbered seats"], ["Other levels", null, "no lift; the page gives no step counts"]],
    wheelchair: "In the Stalls. Stalls aisle seats can be used to transfer." },
  { id: "sondheim", name: "Sondheim Theatre", way: "level", stepFree: "the Schönberg Loge (a box)", ...DMT, url: dmt("sondheim-theatre"), checked,
    levels: [["Stalls", 20], ["Dress Circle", 19], ["Grand Circle", 35]],
    wheelchair: "Up to two in the Schönberg Loge, by the fourth side door on Wardour Street (chairs up to 80cm wide and 1m long). Dress Circle D2 is for people who transfer.", toilet: "In the foyer." },
  { id: "st-martins", name: "St Martin’s Theatre", way: "ask", stepFree: "", phone: "020 7836 1443", email: "access@stmartinstheatre.co.uk", url: "https://themousetrap.com/access/", checked,
    levels: [["Dress Circle", 5, "to the back, after 3 shallow steps at the front door; then 2 for each row"], ["Stalls and Upper Circle", null, "the theatre says these are not suitable if walking is hard for you"]],
    wheelchair: "One space in Box C and one in the Dress Circle, by a removable ramp at the main entrance.", toilet: "Dress Circle level, by the Tower Court entrance." },
  { id: "tom-stoppard", name: "Tom Stoppard Theatre", also: "formerly the Duke of York’s", way: "level", stepFree: "Royal Circle", ...ATG, url: atg("duke-of-yorks-theatre"), checked,
    levels: [["Royal Circle", 0, "level access from the foyer"], ["Other levels", null, "the page gives no step counts"]],
    wheelchair: "Two spaces in Royal Circle row C, with a restricted view. Moving to a seat in row D gives a clear view.", toilet: "In the main foyer." },
  { id: "trafalgar", name: "Trafalgar Theatre", way: "lift", stepFree: "Stalls", ...ATG, url: "https://trafalgartheatre.com/access/", checked,
    levels: [["Stalls", 25, "down, or by lift from the foyer"], ["Dress Circle", 14, "to row G, 21 or 25 to row M; then 3 for each row; no lift"]],
    wheelchair: "On the aisle in Stalls rows B and H. The lift only takes small chairs: 65cm wide, 110cm long and 225kg.", toilet: "In the Stalls bar.",
    tip: "The theatre calls its Stalls gently sloped and its Dress Circle steep." },
  { id: "vaudeville", name: "Vaudeville Theatre", way: "lift", stepFree: "Stalls", ...NIMAX, url: nimax("vaudeville-theatre"), checked,
    levels: [["Stalls", 6, "down, or by stair climber"], ["Dress Circle", 22], ["Grand Circle", 54]],
    wheelchair: "In the Stalls. The stair climber is 87.5cm by 96.5cm and takes up to 400kg; some people have to move to the theatre's own manual chair.", toilet: "Not in the building: staff go with you to the Strand Palace Hotel or the Adelphi Theatre." },
  { id: "victoria-palace", name: "Victoria Palace Theatre", way: "level", stepFree: "Stalls", ...DMT, url: dmt("victoria-palace-theatre"), checked,
    levels: [["Stalls", 4, "or step-free by Allington Street"], ["Royal Circle", 15], ["Grand Circle", 75]],
    wheelchair: "Stalls Boxes A and F, up to two chairs each (doors 80cm wide). Stalls aisle seats can be used to transfer.", toilet: "At the back of the Stalls." },
  { id: "wyndhams", name: "Wyndham’s Theatre", way: "lift", stepFree: "Stalls Box A only", ...DMT, url: dmt("wyndhams-theatre"), checked,
    levels: [["Stalls", 18], ["Royal Circle", 18], ["Grand Circle", 40, "to rows A to D; 56 to rows E to H"]],
    wheelchair: "In Stalls Box A, by a lift of 46 by 31 inches (about 117cm by 79cm) that takes up to 500kg.", toilet: "At the back of the Stalls, through Box A." }
];

export const THEATRES_BY_CITY = { london: THEATRES, "new-york": NY_THEATRES };
// The planner has its own copy of this line (patch-step-free-seats.mjs); keep the two the same.
export const theatreKey = v => String(v || "").replace(/\s*·\s*Off-Broadway$/, "").toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "");
// { "<city>": { "<name as a key>": "<id>" } }, every name a theatre is known by.
export const THEATRE_IDS = Object.fromEntries(Object.entries(THEATRES_BY_CITY).map(([city, list]) => [city, Object.fromEntries(list.flatMap(t => [t.name, ...(t.match || [])].map(n => [theatreKey(n), t.id])))]));
// The entry for a guide venue such as "Lyceum Theatre", or null. Several names exist in both cities.
export const theatreFor = (venue, citySlug = "london") => {
  const id = (THEATRE_IDS[citySlug] || {})[theatreKey(venue)];
  return id ? THEATRES_BY_CITY[citySlug].find(t => t.id === id) : null;
};
