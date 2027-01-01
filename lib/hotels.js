// Hotels near the theatres (1 Jan 2027, Yuval's choice "Box and show pages"): plain Stay22 links that open
// Booking.com's own search around a theatre, with the trip's dates filled in. No Stay22 script or map is used, and
// no hotel names, prices or ratings are shown: the site only says "near this theatre".
// Like the ticket links they go through /go (lib/go.js), which builds the address below itself from the few
// parts it knows, so a changed link can never carry another partner's id or open another site.
import { HOTEL_PLACES } from "./hotel-places.js";
export const STAY22_AID = "musicaltripplanner"; // our partner name at Stay22, public in every link
export const HOTEL_NAME = "Booking.com";
const PAGE = "https://www.stay22.com/allez/booking";

// The page for a theatre, without our partner id: "" when it is not in lib/hotel-places.js (never tried on the real
// link, or only "New York" as the live listings often say). Dates are optional and only go together.
// Also written into the planner as window.mhHotelPage (hotelPageScript), so it uses nothing but HOTEL_PLACES.
export function hotelPage(city, venue, checkin, checkout) {
  const place = String(venue || "").replace(/\s*·\s*Off-Broadway$/, "").replace(/\s*\(.*?\)/g, "").replace(/^Kit Kat Club at the /, "").replace(/’/g, "'").trim();
  if (!Object.hasOwn(HOTEL_PLACES[city === "london" ? "london" : "new-york"], place)) return "";
  const dates = /^\d{4}-\d\d-\d\d$/.test(checkin || "") && /^\d{4}-\d\d-\d\d$/.test(checkout || "") && checkin < checkout;
  return "https://www.stay22.com/allez/booking?address=" + encodeURIComponent(place + ", " + (city === "london" ? "London" : "New York"))
    + (dates ? "&checkin=" + checkin + "&checkout=" + checkout : "");
}

export const hotelPageScript = () => `window.mhHotelPage=(function(){const HOTEL_PLACES=${JSON.stringify(HOTEL_PLACES)};return ${hotelPage.toString()}})();`;

// What a hotel link may hold: { address, at, checkin, checkout }, or null for anything else.
export function readHotelPage(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.origin + u.pathname !== PAGE || u.username || u.password) return null;
  const address = (u.searchParams.get("address") || "").trim();
  const m = address.match(/^(.+), (London|New York)$/), places = m && HOTEL_PLACES[m[2] === "London" ? "london" : "new-york"];
  if (!places || !Object.hasOwn(places, m[1])) return null;
  const at = places[m[1]];
  const date = k => { const v = u.searchParams.get(k) || ""; return /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : ""; };
  const checkin = date("checkin"), checkout = date("checkout");
  return { address, at, ...(checkin && checkout && checkin < checkout ? { checkin, checkout } : { checkin: "", checkout: "" }) };
}

// The address the visitor is sent to. campaign tells Stay22's reports where the click came from; Stay22 splits
// a campaign at hyphens, so ours are written with underscores.
export function hotelAffiliateUrl(url, subId = "") {
  const h = readHotelPage(url);
  if (!h) return url;
  const [lat, lng] = h.at.split(","); // a position wins over the name at Stay22
  const q = [["aid", STAY22_AID], ["address", h.address], ["lat", lat], ["lng", lng], ["checkin", h.checkin], ["checkout", h.checkout], ["adults", "2"], ["campaign", subId.replace(/-/g, "_")]];
  return `${PAGE}?${q.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}
