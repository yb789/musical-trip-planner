// Pinterest website claim (28 Nov 2026): Pinterest reads the home page's raw HTML (it does not run
// scripts) and looks for its p:domain_verify meta tag inside <head>. If the tag goes missing, the
// claim lapses and pins stop showing the site's name and logo.
import { test, expect } from "./fixtures.js";

const TAG = /<meta name="p:domain_verify" content="28861891a15be993230a3d2ac98e80bd"\s*\/?>/;

test("home page HTML carries the Pinterest verification tag in <head>", async ({ request }) => {
  const res = await request.get("/");
  expect(res.status()).toBe(200);
  const html = await res.text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head).toMatch(TAG);
});
