# Art-Briefing — $TUCK

Generiere die Bilder, leg sie unter `site/art/` mit **exakt** diesen Dateinamen ab und sag mir
Bescheid — ich baue sie dann ein (die Slots sind in `site/index.html` schon vorbereitet).

## Wichtig vorweg: ein Stil für alles

Alle Bilder müssen wie eine Familie aussehen. Deshalb steht in jedem Prompt derselbe
**Stil-Anker** — den bitte nie ändern, nur den Motiv-Teil davor:

> `--- STIL-ANKER ---`
> *dark medieval woodcut aesthetic fused with modern flat vector design, deep forest-green
> and near-black background (#0a0f0a), antique gold (#e8b84b) as the only accent metal,
> muted moss green (#5f9c4e) secondary, subtle aged-parchment grain, dramatic single light
> source from upper left, no text, no lettering, no watermark, clean sharp edges, high contrast*

Kein Robinhood-Logo, keine Marken-Farben von Robinhood, kein echtes Firmen-Branding — nur
Robin-Hood-Folklore. Sonst gibt's Ärger mit dem Markenrecht.

---

## 1. Logo — `site/art/logo-512.png` (WICHTIGSTES ASSET)

**Format:** 512×512 px, quadratisch, transparenter Hintergrund (PNG), Motiv randfüllend.
Muss auf 32 px noch erkennbar sein → wenige, dicke Formen, keine feinen Linien.

```
A minimalist emblem of a stout monk's hooded head in profile, tonsured crown, seen as a
bold silhouette inside a circular gold coin frame; a tiny crossed arrow and key beneath
the chin; extremely simplified, thick shapes, readable at 32 pixels, centered, symmetrical,
transparent background, icon design, app icon
--- STIL-ANKER ---
```

**Test danach:** Bild auf 32×32 verkleinern. Wenn der Mönch dann ein Fleck ist → neu
generieren, noch simpler. Lieber nur die Kapuze + Münzring als zu viele Details.

---

## 2. Social-Banner — `site/art/og-banner.png`

**Format:** 1200×630 px. Wird beim Teilen auf X/Telegram angezeigt. **Linke 55 % müssen ruhig
bleiben** — da liegt später der Text drüber.

```
A heavy iron-banded oak strongbox standing open in a dark forest clearing at dusk, warm
gold light pouring upward out of it and catching the mist and the leaves above; the chest
sits right of center, the left third is empty dark forest with room for text; wide
cinematic composition, atmospheric depth, volumetric light
--- STIL-ANKER ---
```

---

## 3. Hero-Illustration — `site/art/hero.png` (ersetzt die SVG-Truhe)

**Format:** 1000×1000 px, transparenter Hintergrund bevorzugt.

```
A stout, cheerful hooded monk with a rope belt sitting cross-legged on top of a massive
iron-banded strongbox, cradling it protectively with one arm while gold coins rain down
from above into a slot in the lid; he holds a longbow loosely in the other hand; heroic
but warm and slightly comic, three-quarter view, full figure, centered
--- STIL-ANKER ---
```

---

## 4. Rang-Abzeichen — `site/art/rank-veteran.png`, `rank-merryman.png`, `rank-stranger.png`

**Format:** je 256×256 px, transparent. Kommen in die drei Zeilen neben dem Raid-Dial.
Müssen als **Set** funktionieren: gleicher Rahmen, gleiche Größe, nur Inhalt + Metall anders.

```
[VETERAN]  A circular heraldic badge: three crossed arrows over an oak leaf, thick antique
           gold rim, gold fill, deeply embossed
[MERRYMAN] The same circular heraldic badge design, but two crossed arrows, moss-green
           fill with a thin gold rim
[STRANGER] The same circular heraldic badge design, but a single plain arrow, dull grey
           iron fill, no gold
--- STIL-ANKER ---
(je einzeln generieren, den Satz "the same circular heraldic badge design" wörtlich stehen
lassen, damit die drei zusammenpassen)
```

---

## 5. Hintergrund-Textur — `site/art/texture.jpg` (optional)

**Format:** 1600×1600 px, **kachelbar** (seamless/tileable), sehr dunkel und sehr subtil.

```
Seamless tileable texture of aged dark parchment with faint woodgrain, extremely subtle,
almost black, no pattern that draws the eye, usable as a background overlay at 8% opacity
--- STIL-ANKER ---
```

---

---

# Stand: alle sieben eingebaut (27.08.2026)

Deine Bilder sind umbenannt, fürs Web verkleinert und in der Seite verdrahtet.
Von 15 MB auf **1,7 MB** runter, ohne sichtbaren Qualitätsverlust.

| Datei | war | Größe | wo sie erscheint |
|---|---|---|---|
| `logo-512.png` | `…(1).png` | 512² · 427 KB | Favicon + Nav-Siegel |
| `og-banner.jpg` | `…(2).png` | 1200×630 · 111 KB | Social-Vorschau (X/Telegram) |
| `hero.png` | `…(3).png` | 700² · 710 KB | Hero, mit Goldschein + Schwebe-Animation |
| `rank-veteran.png` | `…(4).png` | 256² · 136 KB | Raid-Dial, Zeile „Veterans" |
| `rank-merryman.png` | `…(5).png` | 256² · 132 KB | Raid-Dial, Zeile „Merry Men" |
| `rank-stranger.png` | `…(6).png` | 256² · 112 KB | Raid-Dial, Zeile „Anyone at all" |
| `texture.jpg` | `…(7).png` | 800² · 66 KB | Kachel-Overlay über der ganzen Seite |

Die Originale in voller Auflösung liegen unverändert in `site/art/originals/`.

**Ein Detail, das gut aussieht:** Die Rang-Abzeichen sind standardmäßig entsättigt und
abgedunkelt; nur das Abzeichen des Fensters, das gerade aktiv ist, leuchtet in Farbe auf und
wird leicht größer. Zieh den Stunden-Regler und schau zu, wie der Rang durchwandert.

## Seite anschauen

```bash
node scripts/serve.js
```

Dann `http://localhost:4173` öffnen. (Direkt per Doppelklick auf `index.html` laden geht
auch, aber manche Browser blockieren dabei lokale Dateizugriffe.)

## Wenn etwas nicht passt

Sag welches Bild und was stört — meist reicht es, im Prompt ein, zwei Motiv-Wörter zu
tauschen und den Stil-Anker unangetastet zu lassen. Neue Datei einfach in `site/art/`
legen, ich verkleinere und tausche sie aus.
