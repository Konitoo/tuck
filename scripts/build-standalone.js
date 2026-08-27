/**
 * Baut aus site/index.html eine einzelne, in sich geschlossene HTML-Datei:
 * alle Bilder als data:-URIs eingebettet, keine relativen Pfade mehr.
 *
 *   node scripts/build-standalone.js
 *
 * Ergebnis: build/tuck-standalone.html — läuft per Doppelklick, per Mail-Anhang,
 * auf jedem Host, und auch dort wo nur eine einzelne Datei erlaubt ist.
 */

const fs = require("fs");
const path = require("path");

const SITE = path.join(__dirname, "..", "site");
const OUT_DIR = path.join(__dirname, "..", "build");
const OUT = path.join(OUT_DIR, "tuck-standalone.html");

const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml" };

function dataUri(rel) {
  const file = path.join(SITE, rel);
  const buf = fs.readFileSync(file);
  const mime = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

let html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");

// The standalone file is one page; the dashboard needs a real host to reach a
// wallet, so point those links at the mechanism section instead of a dead file.
html = html.replace(/href="app\.html"/g, 'href="#raid"');
html = html.replace(/>Open the Strongbox</g, ">See the mechanism<");

const seen = new Map();
let inlined = 0;

// src="art/…" and url("art/…") in CSS
html = html.replace(/(src=")(art\/[^"]+)(")/g, (m, a, rel, c) => {
  if (!seen.has(rel)) seen.set(rel, dataUri(rel));
  inlined++;
  return a + seen.get(rel) + c;
});
html = html.replace(/url\(["']?(art\/[^"')]+)["']?\)/g, (m, rel) => {
  if (!seen.has(rel)) seen.set(rel, dataUri(rel));
  inlined++;
  return `url("${seen.get(rel)}")`;
});
// The tab title carries the ticker on the hosted site; standalone it is just
// the name of the thing.
html = html.replace(/<title>[^<]*<\/title>/, "<title>Friar Tuck's Strongbox</title>");

// og:image / favicon can't be data-URIs usefully in a standalone file
html = html.replace(/<link rel="icon"[^>]*>/g, "");
html = html.replace(/<meta property="og:image"[^>]*>\s*/g, "");
html = html.replace(/<meta name="twitter:image"[^>]*>\s*/g, "");

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, "utf8");

const kb = Math.round(fs.statSync(OUT).size / 1024);
console.log(`build/tuck-standalone.html  ${kb} KB  (${inlined} Bildverweise eingebettet, ${seen.size} Dateien)`);
