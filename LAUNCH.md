# Launch-Plan $TUCK

Was du selbst machen musst, was ich übernehmen kann, und die fertigen Texte.

---

## Wer macht was

| | ich | du |
|---|---|---|
| Seite bauen, Bilder, Contracts, Tests | ✔ fertig | |
| Standalone-Seite als teilbaren Link | ✔ fertig (siehe unten) | |
| Deploy auf echten Host vorbereitet | ✔ Dateien + Anleitung | Account + Klick |
| Twitter-Texte schreiben | ✔ unten, fertig | posten |
| Token auf Pons launchen | | nur du (Wallet) |
| Vault deployen, Fee-Recipient umbiegen | | nur du (Wallet) |
| Domain kaufen | | nur du (Zahlung) |

Ich unterschreibe keine Transaktionen und poste nichts in deinem Namen — beides braucht
deine Wallet bzw. deinen Account. Alles davor ist erledigt.

---

## 1. Hosting

### Sofort: der teilbare Link

`build/tuck-standalone.html` (2,1 MB, alle Bilder eingebettet) ist als privates Artifact
veröffentlicht. Link ist im Chat. Standardmäßig privat, du entscheidest, ob du ihn teilst.
Zum Herumzeigen und für Feedback gedacht — **nicht** als Produktions-Host, weil dort das
Dashboard keine Wallet erreicht und die URL für ein Token-Projekt falsch aussieht.

Neu bauen nach Änderungen:

```bash
node scripts/build-standalone.js
```

### Richtig: GitHub + Vercel (der entspannteste Weg)

Das Repo ist **fertig vorbereitet** — `git init` gemacht, `.gitignore` gesetzt,
`vercel.json` konfiguriert, erster Commit liegt. 26 Dateien, 2,1 MB, ohne node_modules
und ohne die 15 MB Originalbilder. Ein Secret-Scan lief vorher, es sind keine Keys drin.

Dir fehlen genau drei Schritte:

```bash
# 1. Leeres Repo auf github.com/new anlegen (Name z.B. "tuck"), dann:
git remote add origin https://github.com/DEINNAME/tuck.git
git push -u origin main
```

2. Auf [vercel.com/new](https://vercel.com/new) → **Import Git Repository** → das Repo
   auswählen → Deploy. Die `vercel.json` sagt Vercel schon alles: keine Dependencies
   installieren, nicht bauen, `site/` ausliefern. Nach ~20 Sekunden hast du eine
   `*.vercel.app`-URL.
3. In Vercel → Project → Settings → **Domains** deine Domain eintragen, dann beim
   Registrar die zwei DNS-Einträge setzen, die Vercel dir anzeigt. HTTPS macht Vercel selbst.

Ab dann deployt jeder `git push` automatisch neu — Adressen eintragen, pushen, fertig.

**Öffentlich oder privat?** Nimm öffentlich. Bei einem Memecoin ist der lesbare Contract
das ganze Vertrauensargument, und du kannst im Anti-Rug-Thread direkt aufs Repo verlinken.
Im Repo liegt allerdings auch diese Datei mit den fertigen Twitter-Texten — wenn dich das
stört, verschieb `LAUNCH.md` vor dem Push aus dem Ordner.

### Alternative: Cloudflare Pages

Falls du lieber alles bei Cloudflare hast (Domain und Hosting an einem Ort):
**Build → Compute → Workers & Pages → Create application → Pages → Upload assets**,
dann den *Inhalt* von `site/` hochladen. Pages ist 2026 in Workers aufgegangen, deshalb
sitzt es unter „Compute" und nicht mehr als eigener Menüpunkt.

1. Domain kaufen — Verfügbarkeit geprüft am 27.08.2026 per RDAP:

   | frei | vergeben |
   |---|---|
   | **tuck.lol** ← kürzestmöglich, exakt der Ticker | tuck.com, tuck.xyz, tuck.fun |
   | **tuckvault.com** ← echtes .com | tuck.money, tuck.cash, tuck.wtf |
   | friartuck.money, tuckvault.xyz, tucks.xyz | friartuck.com / .xyz / .fun |
   | tucktoken.com, strongbox.fun, sheriffscut.com | gettuck.com, tuckcoin.com |

   **Empfehlung: `tuck.lol`**, mit `tuckvault.com` als Weiterleitung. Vier Buchstaben, exakt
   der Ticker, und `.lol` liest sich bei einem Memecoin als Selbstironie statt als Notlösung.
   Domains ohne „tuck" im Namen (strongbox.fun, sheriffscut.com) taugen nur als Redirect —
   Leute tippen den Ticker.

   **Achtung:** „frei" laut RDAP heißt nicht „billig". Kurze Domains in neuen TLDs sind oft
   Premium-Tier und kosten 100–500 €/Jahr statt 5 €. Erst an der Kasse des Registrars siehst
   du den echten Preis — dort gegenprüfen, bevor du dich festlegst.

   Nimm **keinen** Namen mit „robinhood" drin.
2. Auf [dash.cloudflare.com](https://dash.cloudflare.com) → Workers & Pages → Create →
   Pages → **Upload assets**.
3. Den **Inhalt** des Ordners `site/` hochladen (also `index.html`, `app.html`, `app.js`
   und den Ordner `art/` — nicht den `site`-Ordner selbst). `art/originals/` vorher
   rauswerfen, das sind 15 MB, die niemand braucht.
4. Custom Domain verbinden, Cloudflare macht HTTPS von allein.
5. Nach dem Deploy: `https://deinedomain/app.html` aufrufen und prüfen, ob die Bilder laden.

Alternativen, falls du lieber etwas anderes nimmst: Netlify (genauso Drag-and-Drop),
Vercel, oder GitHub Pages wenn du das Repo ohnehin öffentlich machen willst.

### Nicht vergessen nach dem Deploy

In `site/app.js` ganz oben `CONFIG` ausfüllen: `vault`, `tuck`, `loot`, `chainId`, `rpc`,
`lootSymbol`. Ohne `rpc` funktioniert die Nachschlage-Funktion ohne Wallet nicht. Danach
neu hochladen — das Dashboard verlässt den Preview-Modus von selbst.

Und in `site/index.html` im Abschnitt `.addr` die echten Adressen eintragen.

---

## 2. Token launchen (nur du)

Reihenfolge ist wichtig — Punkt 1 blockiert alles andere.

1. **Vorher prüfen** (steht ausführlich im README):
   - `IPons.sol` gegen den echten Pons-Contract — Signaturen sind aus der Doku abgeleitet.
   - Akzeptiert Pons einen **Contract** als Fee-Recipient?
     Falls ja: `collector = address(0)` beim Deploy, fertig.
     Falls nein: Collector-Wallet setzen und ihr eine Approval auf den Aktien-Token geben —
     danach kann jeder `sweep()` callen. Details im README.
   - `maxCreatorTaxBps()` auslesen — sind 2 % erlaubt?
   - Adresse des Aktien-Tokens aus offizieller Quelle.
   - Name „Friar Tuck" und Ticker `TUCK` nochmal auf Verfügbarkeit prüfen.
2. **Eine Wallet W** anlegen (`node scripts/new-wallet.js` im eigenen Terminal, oder Rabby),
   möglichst Hardware. Sie macht alles: Launch, Deploy, Fee-Empfang, `collector`.
3. **Auf Pons launchen** mit W: Name, Ticker, Quote-Asset = Aktien-Token, Creator-Tax 2 %,
   Bilder aus `site/art/`. → Fees laufen ab jetzt auf W auf.
4. **Vault deployen** — `(tuck, loot, pons, collector = W, musterMinimum = 119.000 TUCK)`.
   `collector` auf W setzen, **nicht** auf 0 — der Vault ist danach unveränderlich und du
   weißt erst in Schritt 5, ob du den Fallback brauchst.
5. **Fee-Recipient auf den Vault umbiegen** (`transferCreatorFeeRecipient`).
   Klappt es → fertig. Klappt es nicht → W gibt dem Vault eine Approval auf den
   Aktien-Token, danach kann jeder `sweep()` callen.
6. **Aufgelaufene Fees nachreichen**: Was vor Schritt 5 auf W landete, von W claimen und
   per normalem Transfer an die Vault-Adresse schicken (zählt als Tresor-Bestand).
7. **Ersten Raid callen**, sobald etwas aufgelaufen ist.
8. **Adressen eintragen**, Seite neu deployen, DexScreener/CoinGecko einreichen.

---

## 3. Twitter / X

Alles fertig zum Kopieren. Adressen und Links einsetzen, wo `[…]` steht.

### Launch-Thread (der Haupt-Post)

> **1/**
> Every memecoin on this chain pays you a dividend.
>
> $TUCK pays you a wage — and then locks the rest in a box nobody can open. Not even us.
>
> A thousand-year plan for a coin that will probably die in a week. 🏹
> [Bild: og-banner.jpg]

> **2/**
> The mechanic:
>
> 2% tax on every trade, paid out in tokenized S&P 500 — because that's what we pair against.
>
> 20% of it → wages you can draw while holding
> 80% of it → a vault that only ever gets fuller
>
> No team allocation. No owner. No mint function.

> **3/**
> The vault has no key.
>
> No admin role. No pause. No upgrade path. No rescue function.
>
> The only way anything leaves is a holder burning their own $TUCK for their own share of
> the stock. We wrote it that way on purpose and you can read it: [Contract-Link]

> **4/**
> Want out? Fine.
>
> Burn your $TUCK, take your pro-rata slice of the S&P 500 sitting in the vault.
>
> But before Jan 1 2066, the Sheriff keeps 10% — and it stays in the box for everyone who
> didn't leave.
>
> Paper hands fund diamond hands. Literally, on-chain.

> **5/**
> Why 2066? A thousand years after Hastings.
>
> Why Friar Tuck? Cash Cat found the name. Little John brought the muscle.
>
> Tuck is the one who holds the gold.
>
> [Link zur Seite]

### Kurzform (Standalone-Post)

> A memecoin with a retirement plan.
>
> 2% of every trade buys tokenized S&P 500. A fifth goes to holders as wages, the rest into
> a vault with no owner and no key.
>
> Leave before 2066 and the Sheriff keeps 10%.
>
> $TUCK 🏹 [Link]

### Nach dem ersten Raid (der beste Post überhaupt)

> Friar Tuck just robbed Wall Street.
>
> First raid complete. The vault now holds [X] $SPY, bought entirely with trading tax.
>
> Nobody can withdraw it. Not us, not anyone. It only goes up from here.
>
> [Screenshot vom Explorer]

### Für den Anti-Rug-Thread (wenn Zweifel kommen)

> "How do we know you won't rug?"
>
> You don't have to trust us. Check:
> • LP is locked by Pons, permanently — not by us
> • Vault has zero owner functions. Read the code.
> • Creator fees point at the vault contract, not a wallet
> • Team allocation: 0
>
> Everything above is verifiable on-chain right now.

---

## 4. Was noch offen ist (ehrlich)

- **Contracts sind ungeprüft.** 36 Tests sind kein Audit. Bei echtem Geld gehört ein Review
  drüber, bevor du wirbst.
- **Pons-Integration unverifiziert.** Siehe Punkt 2.1.
- **Regulatorik.** Der Vault hält tokenisierte Wertpapiere und gibt sie heraus. Je nach
  Jurisdiktion heikel. Keine Rechtsberatung von mir.
- **Marke.** Robin-Hood-Folklore ja, Robinhood-Firmenlogo/CI nein. Auch nicht im Twitter-
  Header, auch nicht „inoffiziell".
- **Die Realität.** Die allermeisten dieser Coins sind in Tagen tot. Der Tresor gibt einen
  Grund zu bleiben, keine Garantie, dass jemand bleibt.
