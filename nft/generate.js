/**
 * $TUCK — The Merry Men. Generator für eine geschichtete NFT-Collection.
 *
 *   node nft/generate.js [anzahl]      Default 10
 *
 * Alles wird prozedural als SVG gezeichnet: gleiche Leinwand, gleiche
 * Ankerpunkte, gleiche Palette. Deshalb passen die Ebenen zwangsläufig
 * zusammen — es gibt keine zwei getrennt erzeugten Bilder, die man in
 * Deckung bringen müsste.
 *
 * Ausgabe in nft/out/:
 *   svg/<id>.svg          das fertige Bild
 *   metadata/<id>.json    OpenSea-kompatible Attribute
 *   index.html            Galerie mit Rarity-Auswertung
 */

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "out");
const COUNT = parseInt(process.argv[2] || "10", 10);
const SEED = 1190; // fest, damit derselbe Lauf dieselbe Collection ergibt

// ── Palette (identisch zur Website) ──────────────────────────────────
const C = {
  night: "#0a0f0a",
  forest: "#16240f",
  ember: "#2a1c0d",
  gold: "#e8b84b",
  goldDeep: "#9a7c2e",
  goldPale: "#f6d989",
  moss: "#5f9c4e",
  mossDeep: "#2f5226",
  char: "#141a13",
  charDeep: "#0c100b",
  iron: "#8d9490",
  ironDeep: "#4a514d",
  skin: "#e8c9a0",
  skinShade: "#c9a479",
  hair: "#5a4a35",
};

// ── Traits: 7 Kategorien, je 2 Varianten, mit Gewichten ──────────────
const TRAITS = {
  Field: [
    { name: "Forest", weight: 65 },
    { name: "Ember", weight: 35 },
  ],
  Rim: [
    { name: "Gold", weight: 70 },
    { name: "Iron", weight: 30 },
  ],
  Cowl: [
    { name: "Moss", weight: 60 },
    { name: "Char", weight: 40 },
  ],
  Visage: [
    { name: "Content", weight: 55 },
    { name: "Stern", weight: 45 },
  ],
  Crown: [
    { name: "Shorn", weight: 75 },
    { name: "Laurel", weight: 25 },
  ],
  Sigil: [
    { name: "Arrows", weight: 70 },
    { name: "Key", weight: 30 },
  ],
  Aura: [
    { name: "Plain", weight: 80 },
    { name: "Halo", weight: 20 },
  ],
};

const CATEGORIES = Object.keys(TRAITS);

// ── Deterministischer Zufall (mulberry32) ────────────────────────────
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rand, options) {
  const total = options.reduce((s, o) => s + o.weight, 0);
  let r = rand() * total;
  for (const o of options) {
    r -= o.weight;
    if (r <= 0) return o.name;
  }
  return options[options.length - 1].name;
}

// ── Zeichnen ─────────────────────────────────────────────────────────
// Alles im 512er Raster. Kopfmitte liegt immer auf (256, 250),
// Schulterlinie auf y=460 — daran hängt jede Ebene.

function defs(t, id) {
  const field =
    t.Field === "Forest"
      ? `<radialGradient id="f${id}" cx="42%" cy="34%" r="78%">
           <stop offset="0%" stop-color="${C.forest}"/>
           <stop offset="100%" stop-color="${C.night}"/>
         </radialGradient>`
      : `<radialGradient id="f${id}" cx="42%" cy="34%" r="78%">
           <stop offset="0%" stop-color="${C.ember}"/>
           <stop offset="100%" stop-color="${C.night}"/>
         </radialGradient>`;

  const rim =
    t.Rim === "Gold"
      ? `<linearGradient id="r${id}" x1="18%" y1="0%" x2="82%" y2="100%">
           <stop offset="0%" stop-color="${C.goldPale}"/>
           <stop offset="45%" stop-color="${C.gold}"/>
           <stop offset="100%" stop-color="${C.goldDeep}"/>
         </linearGradient>`
      : `<linearGradient id="r${id}" x1="18%" y1="0%" x2="82%" y2="100%">
           <stop offset="0%" stop-color="${C.iron}"/>
           <stop offset="50%" stop-color="#6b726e"/>
           <stop offset="100%" stop-color="${C.ironDeep}"/>
         </linearGradient>`;

  const cowlTop = t.Cowl === "Moss" ? C.moss : C.char;
  const cowlBot = t.Cowl === "Moss" ? C.mossDeep : C.charDeep;
  const cowl = `<linearGradient id="c${id}" x1="30%" y1="0%" x2="70%" y2="100%">
      <stop offset="0%" stop-color="${cowlTop}"/>
      <stop offset="100%" stop-color="${cowlBot}"/>
    </linearGradient>`;

  const halo = `<radialGradient id="h${id}" cx="50%" cy="50%" r="50%">
      <stop offset="55%" stop-color="${C.gold}" stop-opacity="0"/>
      <stop offset="78%" stop-color="${C.gold}" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="${C.gold}" stop-opacity="0"/>
    </radialGradient>`;

  const skin = `<linearGradient id="s${id}" x1="20%" y1="0%" x2="90%" y2="100%">
      <stop offset="0%" stop-color="${C.skin}"/>
      <stop offset="100%" stop-color="${C.skinShade}"/>
    </linearGradient>`;

  return `<defs>${field}${rim}${cowl}${halo}${skin}</defs>`;
}

function aura(t, id) {
  if (t.Aura !== "Halo") return "";
  return `<circle cx="256" cy="238" r="132" fill="url(#h${id})"/>`;
}

/** Kopfsilhouette im Profil, nach rechts. Ein Pfad, überall wiederverwendet. */
const HEAD = [
  "M 190 268",
  "C 188 200, 226 152, 274 152", // Hinterkopf über die Schädeldecke
  "C 314 152, 338 182, 340 218", // Stirn
  "C 341 230, 338 238, 336 244", // Brauenwulst
  "L 346 274", // Nasenrücken
  "C 352 284, 354 292, 346 296", // Nasenspitze
  "L 326 302", // Nasenflügel
  "C 321 304, 320 308, 323 311", // Philtrum
  "L 332 314",
  "C 336 316, 336 320, 330 323", // Oberlippe
  "C 324 325, 322 329, 326 333", // Unterlippe
  "L 318 342",
  "C 324 352, 320 366, 304 372", // Kinn
  "C 284 380, 254 378, 234 366", // Kieferlinie zurück
  "C 214 352, 196 322, 190 290", // hoch zum Ohr
  "Z",
].join(" ");

/** Kapuze und Schultern. Liegt hinter dem Kopf, Vorderkante läuft am Ohr vorbei. */
function cowl(t, id) {
  // Rechte Seite läuft dicht am Schädel und bleibt hinter Wange und Kinn —
  // sonst sieht die Kapuze aus wie ein Schleier.
  const d = [
    "M 110 474",
    "C 110 398, 128 324, 160 270",
    "C 166 190, 214 132, 280 132",
    "C 332 132, 364 170, 366 216",
    "C 368 252, 350 296, 316 316",
    "C 352 350, 386 412, 392 474",
    "Z",
  ].join(" ");
  const edge = t.Cowl === "Moss" ? C.gold : C.goldDeep;
  return `
    <path d="${d}" fill="url(#c${id})"/>
    <path d="${d}" fill="none" stroke="${edge}" stroke-width="4.5" stroke-linejoin="round" opacity="0.9"/>
    <path d="M 172 300 C 214 268, 262 258, 300 262"
          fill="none" stroke="${edge}" stroke-width="3" opacity="0.35"/>
    <path d="M 150 400 C 200 366, 300 362, 366 392"
          fill="none" stroke="${edge}" stroke-width="3" opacity="0.28"/>`;
}

/** Hals — hinter dem Kopf, vor der Kapuze. */
function neck() {
  return `<path d="M 242 344 L 302 344 L 306 412 L 238 412 Z"
    fill="${C.skinShade}" opacity="0.95"/>`;
}

/** Das Gesicht selbst. */
function face(t, id) {
  const stern = t.Visage === "Stern";
  const brow = stern
    ? `<path d="M 306 226 L 338 236" stroke="${C.skinShade}" stroke-width="8" stroke-linecap="round" fill="none"/>`
    : `<path d="M 308 230 C 320 226, 330 228, 337 233" stroke="${C.skinShade}" stroke-width="6" stroke-linecap="round" fill="none"/>`;
  const mouth = stern
    ? `<path d="M 316 322 L 331 320" stroke="${C.skinShade}" stroke-width="4.5" stroke-linecap="round" fill="none"/>`
    : `<path d="M 314 320 C 322 328, 330 326, 334 319" stroke="${C.skinShade}" stroke-width="4.5" stroke-linecap="round" fill="none"/>`;
  const cheek = stern
    ? ""
    : `<circle cx="286" cy="308" r="17" fill="${C.skinShade}" opacity="0.28"/>`;

  return `
    <path d="${HEAD}" fill="url(#s${id})"/>
    ${cheek}
    ${brow}
    <circle cx="320" cy="248" r="6" fill="${C.night}"/>
    <path d="M 300 356 C 312 360, 322 358, 328 352"
          stroke="${C.skinShade}" stroke-width="3" opacity="0.45" fill="none"/>
    ${mouth}
    <path d="${HEAD}" fill="none" stroke="${C.goldDeep}" stroke-width="2.5" opacity="0.55"/>`;
}

/** Tonsur: Haarkranz tief am Schädel, Scheitel bleibt kahl. Auf den Kopf geclippt. */
function crown(t, id) {
  // Haarkranz sitzt tief am Schädel; darüber bleibt die Platte kahl.
  const ring = "M 336 222 C 310 198, 256 196, 220 224 C 202 238, 193 262, 192 286";
  const tonsure = `
    <clipPath id="hd${id}"><path d="${HEAD}"/></clipPath>
    <g clip-path="url(#hd${id})">
      <path d="${ring}" fill="none" stroke="${C.hair}" stroke-width="20" stroke-linecap="round"/>
      <path d="${ring}" fill="none" stroke="${C.night}" stroke-width="20"
            stroke-linecap="round" opacity="0.18"/>
    </g>`;

  if (t.Crown === "Shorn") return tonsure;

  // Lorbeerkranz über der kahlen Schädeldecke
  let leaves = "";
  for (let i = 0; i < 9; i++) {
    const a = -1.05 + (i / 8) * 1.9;
    const cx = 268 + Math.sin(a) * 92;
    const cy = 236 - Math.cos(a) * 92;
    const rot = (a * 180) / Math.PI;
    leaves += `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="8" ry="17"
        transform="rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"
        fill="${C.gold}" stroke="${C.goldDeep}" stroke-width="1.8"/>`;
  }
  return `${tonsure}<g>${leaves}</g>`;
}

/** Wappen unten links auf der Kapuze, weg vom Hals. */
function sigil(t) {
  const g = C.gold;
  const at = `translate(186 404) scale(1.05)`;
  if (t.Sigil === "Arrows") {
    return `<g transform="${at}" stroke="${g}" stroke-width="7" stroke-linecap="round" fill="none">
        <path d="M -28 24 L 28 -24"/><path d="M 28 24 L -28 -24"/>
        <path d="M 28 -24 l -14 2 l 4 13 Z" fill="${g}" stroke="none"/>
        <path d="M -28 -24 l 14 2 l -4 13 Z" fill="${g}" stroke="none"/>
        <path d="M -28 24 l 11 -8"/><path d="M 28 24 l -11 -8"/>
      </g>`;
  }
  return `<g transform="${at}" stroke="${g}" stroke-width="7" stroke-linecap="round" fill="none">
      <path d="M -26 26 L 20 -20"/>
      <path d="M 20 -20 l -13 1 l 3 12 Z" fill="${g}" stroke="none"/>
      <circle cx="-18" cy="-18" r="12"/>
      <path d="M -10 -10 L 24 24"/>
      <path d="M 12 12 l 10 -7"/><path d="M 21 21 l 10 -7"/>
    </g>`;
}

function rim(t, id) {
  return `
    <circle cx="256" cy="256" r="234" fill="none" stroke="url(#r${id})" stroke-width="22"/>
    <circle cx="256" cy="256" r="219" fill="none" stroke="${C.night}" stroke-width="3" opacity="0.5"/>`;
}

function render(t, id) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
${defs(t, id)}
  <circle cx="256" cy="256" r="245" fill="${C.night}"/>
  <clipPath id="disc${id}"><circle cx="256" cy="256" r="245"/></clipPath>
  <g clip-path="url(#disc${id})">
    <circle cx="256" cy="256" r="245" fill="url(#f${id})"/>
${aura(t, id)}
${cowl(t, id)}
${neck()}
${face(t, id)}
${crown(t, id)}
${sigil(t)}
  </g>
${rim(t, id)}
</svg>`;
}

// ── Erzeugen ─────────────────────────────────────────────────────────
const rand = rng(SEED);
const seen = new Set();
const items = [];

let guard = 0;
while (items.length < COUNT && guard++ < 5000) {
  const t = {};
  for (const cat of CATEGORIES) t[cat] = pick(rand, TRAITS[cat]);
  const key = CATEGORIES.map((c) => t[c]).join("|");
  if (seen.has(key)) continue; // keine zwei identischen Stücke
  seen.add(key);
  items.push(t);
}

if (items.length < COUNT) {
  console.error(`Nur ${items.length} eindeutige Kombinationen gefunden.`);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "svg"), { recursive: true });
fs.mkdirSync(path.join(OUT, "metadata"), { recursive: true });

/** Seltenheit eines Stücks: Produkt der Einzelwahrscheinlichkeiten. */
function rarityOf(t) {
  let p = 1;
  for (const cat of CATEGORIES) {
    const opts = TRAITS[cat];
    const total = opts.reduce((s, o) => s + o.weight, 0);
    p *= opts.find((o) => o.name === t[cat]).weight / total;
  }
  return p;
}

const counts = {};
for (const cat of CATEGORIES) counts[cat] = {};

items.forEach((t, i) => {
  const id = i + 1;
  fs.writeFileSync(path.join(OUT, "svg", `${id}.svg`), render(t, id), "utf8");

  fs.writeFileSync(
    path.join(OUT, "metadata", `${id}.json`),
    JSON.stringify(
      {
        name: `Merry Man #${id}`,
        description:
          "One of Friar Tuck's Merry Men. Holds the loot, splits it with nobody, " +
          "and waits for 2066.",
        image: `ipfs://<CID>/${id}.svg`,
        external_url: "https://tuck-smoky.vercel.app",
        attributes: CATEGORIES.map((c) => ({ trait_type: c, value: t[c] })),
      },
      null,
      2
    ),
    "utf8"
  );

  for (const cat of CATEGORIES) counts[cat][t[cat]] = (counts[cat][t[cat]] || 0) + 1;
});

// ── Galerie ──────────────────────────────────────────────────────────
const ranked = items
  .map((t, i) => ({ id: i + 1, t, r: rarityOf(t) }))
  .sort((a, b) => a.r - b.r);
const rankById = {};
ranked.forEach((x, i) => (rankById[x.id] = i + 1));

const cards = items
  .map((t, i) => {
    const id = i + 1;
    const rows = CATEGORIES.map(
      (c) =>
        `<div class="attr"><span>${c}</span><b>${t[c]}</b>` +
        `<i>${((counts[c][t[c]] / items.length) * 100).toFixed(0)}%</i></div>`
    ).join("");
    return `<figure>
      <img src="svg/${id}.svg" alt="Merry Man #${id}" width="512" height="512" loading="lazy">
      <figcaption>
        <h3>Merry Man #${id}<em>Rang ${rankById[id]} / ${items.length}</em></h3>
        <div class="attrs">${rows}</div>
      </figcaption>
    </figure>`;
  })
  .join("\n");

const distro = CATEGORIES.map((c) => {
  const rows = TRAITS[c]
    .map((o) => {
      const n = counts[c][o.name] || 0;
      const pct = (n / items.length) * 100;
      return `<div class="drow"><span>${o.name}</span>
        <span class="bar"><i style="width:${pct}%"></i></span>
        <b>${n}<small>/${items.length}</small></b>
        <em>Ziel ${((o.weight / TRAITS[c].reduce((s, x) => s + x.weight, 0)) * 100).toFixed(0)}%</em></div>`;
    })
    .join("");
  return `<div class="dcat"><h4>${c}</h4>${rows}</div>`;
}).join("");

fs.writeFileSync(
  path.join(OUT, "index.html"),
  `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The Merry Men — Vorschau</title>
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#0a0f0a;--panel:#121b10;--ink:#eef4e6;--dim:#93a68e;--faint:#5d6b58;
  --gold:#e8b84b;--gold-dim:#9a7c2e;--line:#26331f}
*{margin:0;padding:0;box-sizing:border-box}
body{background:radial-gradient(1100px 620px at 78% -14%,#1b2a10,transparent 58%),var(--bg);
  color:var(--ink);font-family:Inter,system-ui,sans-serif;line-height:1.6;padding:0 1.5rem 5rem}
.wrap{max-width:1180px;margin:0 auto}
header{padding:3.5rem 0 2rem}
h1{font-family:Cinzel,serif;font-size:clamp(2rem,5vw,3rem);line-height:1.1}
h1 small{display:block;font-family:Inter,sans-serif;font-size:.8rem;font-weight:600;
  letter-spacing:.22em;text-transform:uppercase;color:var(--gold-dim);margin-bottom:.7rem}
.lede{color:var(--dim);max-width:62ch;margin-top:.8rem}
h2{font-family:Cinzel,serif;font-size:1.4rem;margin:3rem 0 1.2rem;color:var(--gold)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:1.3rem}
figure{background:linear-gradient(165deg,var(--panel),#0c130b);border:1px solid var(--line);
  border-radius:16px;overflow:hidden}
figure img{display:block;width:100%;height:auto;background:#0a0f0a}
figcaption{padding:1rem 1.1rem 1.2rem;border-top:1px solid var(--line)}
figcaption h3{font-family:Cinzel,serif;font-size:1.05rem;display:flex;justify-content:space-between;
  align-items:baseline;gap:.6rem;margin-bottom:.7rem}
figcaption h3 em{font-style:normal;font-family:Inter,sans-serif;font-size:.72rem;
  font-weight:600;color:var(--gold-dim);letter-spacing:.06em}
.attrs{display:flex;flex-direction:column;gap:.28rem}
.attr{display:grid;grid-template-columns:1fr auto auto;gap:.6rem;align-items:baseline;font-size:.8rem}
.attr span{color:var(--faint)}
.attr b{color:var(--ink);font-weight:600}
.attr i{font-style:normal;color:var(--gold-dim);font-size:.72rem;min-width:2.4em;text-align:right}
.dist{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:1.1rem}
.dcat{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:1.1rem 1.2rem}
.dcat h4{font-family:Cinzel,serif;color:var(--gold);font-size:1rem;margin-bottom:.7rem}
.drow{display:grid;grid-template-columns:5.5em 1fr auto auto;gap:.6rem;align-items:center;
  font-size:.82rem;margin:.35rem 0}
.drow span:first-child{color:var(--dim)}
.bar{height:7px;border-radius:99px;background:#0a0f0a;border:1px solid var(--line);overflow:hidden}
.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--gold),var(--gold-dim))}
.drow b{font-weight:600;font-variant-numeric:tabular-nums}
.drow b small{color:var(--faint);font-weight:400}
.drow em{font-style:normal;font-size:.7rem;color:var(--faint);min-width:5em;text-align:right}
footer{margin-top:3.5rem;padding-top:1.5rem;border-top:1px solid var(--line);
  color:var(--faint);font-size:.82rem;max-width:70ch}
</style></head><body><div class="wrap">
<header>
  <h1><small>$TUCK · Collection-Test</small>The Merry Men</h1>
  <p class="lede">${items.length} Stück, ${CATEGORIES.length} Trait-Kategorien mit je zwei Varianten
  (${Math.pow(2, CATEGORIES.length)} mögliche Kombinationen). Vollständig prozedural gezeichnet:
  gleiche Leinwand, gleiche Ankerpunkte, gleiche Palette — deshalb sitzt jede Ebene exakt auf
  der nächsten. Die Prozentzahl neben jedem Trait ist sein tatsächlicher Anteil in dieser Serie.</p>
</header>
<h2>Die Stücke</h2>
<div class="grid">
${cards}
</div>
<h2>Trait-Verteilung</h2>
<div class="dist">${distro}</div>
<footer>Bei nur ${items.length} Stück weicht die tatsächliche Verteilung stark vom Zielgewicht ab —
das ist normale Streuung und glättet sich ab ein paar hundert Stück. Die Seltenheits-Rangfolge
ergibt sich aus dem Produkt der Einzelwahrscheinlichkeiten, nicht aus einem Punktesystem.</footer>
</div></body></html>`,
  "utf8"
);

console.log(`${items.length} Stück erzeugt in nft/out/`);
console.log(`  svg/       ${items.length} Dateien`);
console.log(`  metadata/  ${items.length} Dateien`);
console.log(`  index.html Galerie mit Rarity-Auswertung`);
console.log("");
console.log("Seltenste Stücke:");
ranked.slice(0, 3).forEach((x, i) => {
  console.log(
    `  ${i + 1}. #${x.id}  ${CATEGORIES.map((c) => x.t[c]).join(", ")}`
  );
});
