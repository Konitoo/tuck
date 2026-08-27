# $TUCK — Friar Tuck's Strongbox

> The monk who holds the loot. A 2% tax that buys tokenized stock, a strongbox nobody can
> open, and a raid you have to earn.

Launch über **Pons** (Robinhood Chain), gepaart gegen einen tokenisierten Aktien-Token.

## Warum dieses Konzept (Markt-Scan, Stand 27.08.2026)

Auf der Robinhood Chain laufen zwei Narrative:

1. **Robin-Hood-Lore-Memecoins** — CASHCAT (+2.158 %/Woche, $156M MCap), CASHDOG
   ($284M Vol. / $42M MCap), Little John, Robbin' Loot. Die Folklore wird durchgespielt;
   **Friar Tuck war frei** (Web-Scan 27.08.).
2. **Stock Tokens** — 78 % des RWA-Tagesrekords ($85,1M am 25.08.); Uniswap v4 hält ~73 %
   der Liquidität; Memecoin-vs-Stock-Pools sind das Meta.

Dazu kommt: „Fees kaufen Aktien und werden an Holder ausgeschüttet" ist auf der Chain
bereits **Standard-Ware** (Ponks, Flap). Damit allein ist man einer von hunderten pro Tag.
$TUCK unterscheidet sich nicht dadurch, *dass* Aktien reinkommen, sondern **was mit ihnen
passiert**: sie bleiben in einem Tresor mit Zeitschloss, und der Ausstieg vor 2066 kostet.

## Die Mechanik

| | |
|---|---|
| **Supply** | 1.000.000.000, fixed — Pons mintet immer exakt 1 Mrd., nicht wählbar |
| **Tax** | 2 % pro Trade, komplett in den Vault — dort **80 % Tresor / 20 % Lohn** |
| **Team** | 0 % |
| **Paar** | tokenisierter Aktien-Token (SPY o. ä.) → die Tax kommt **als Aktie** rein |
| **Vault** | kein Owner, kein Admin, kein Pause, kein Upgrade, keine Rescue-Funktion |

- **`raid()`** holt die aufgelaufenen Creator-Fees von Pons in den Vault. Pons zahlt
  **pull-basiert** (Fees müssen abgeholt werden), deshalb braucht es diesen Call — und
  wer ihn bezahlt, bekommt einen Scout's Share.
- **`sweep()`** dasselbe, nur aus einer Wallet statt von Pons — der Fallback, falls Pons
  keinen Contract als Fee-Empfänger akzeptiert. Siehe unten.
- **`splitLoot(amount)`** sperrt TUCK für immer im Vault und zahlt den pro-rata Anteil
  an der Aktien-Beute aus. Vor dem 01.01.2066: 10 % Sheriff's Cut, der im Vault bleibt.
- **`muster()`** setzt dich auf die Rolle und startet deine Dienstzeit (siehe unten).
- **`claimWages()`** zahlt deinen Lohn aus — **ohne zu burnen**, dein Stack bleibt unberührt.
- **`discharge(addr)`** streicht einen Deserteur von der Rolle. Darf jeder aufrufen; der
  Anteil aller Verbliebenen am künftigen Lohn steigt dadurch.

### Zwei Ströme: Lohn heute, Rente 2066

Jeder Haul wird dreigeteilt: Scout's Share → Lohntopf (20 %) → Tresor (80 %).

| | Wer bekommt es | Burn nötig? | Wofür |
|---|---|---|---|
| **Lohn** (20 %) | die Muster-Rolle, anteilig nach Bestand | **nein** | der Grund, *heute* zu halten |
| **Tresor** (80 %) | jeder Holder, pro-rata bei `splitLoot` | ja | der Grund, zu *bleiben* |

Warum 80/20 und nicht andersherum: Der Tresor **ist** das Unterscheidungsmerkmal. Coins, die
den Großteil sofort ausschütten, gibt es auf der Chain im Dutzend (Ponks, Flap). Der Lohn muss
nur groß genug sein, dass Holder etwas ankommen *sehen* — der Rest baut den Floor.

**Warum der Lohn an die Rolle geht und nicht an alle Holder:** Das ist kein Geschmack, das ist
das Sicherheitsmodell. Ohne Rolle könnte jemand kurz vor der Ausschüttung dick kaufen,
kassieren und wieder raus. Muster + Haltezeit macht das unmöglich, und die Steuer selbst
verteidigt zusätzlich: rein und raus kostet 4 %, mehr als jede realistische Ausschüttung.

**Deserteure füttern das Lager.** Wer unter seinen gemusterten Bestand verkauft, verliert
seinen aufgelaufenen, noch nicht abgeholten Lohn — und der ist dann nicht mehr als Lohn
reserviert, fällt also in den Tresor. Genau wie der Sheriff's Cut.

### Fees über die Dev-Wallet weiterleiten (der gewählte Weg)

W bleibt Fee-Empfänger und ein Bot schiebt die Beute laufend in den Vault:
`node scripts/forwarder.js`, konfiguriert über Umgebungsvariablen. Vorschlag für die
Kadenz: beim Launch alle 60 Sekunden, später alle 30 Minuten — und **immer mit einer
Betragsuntergrenze** (`MIN_FORWARD`), sonst verbrennst du Gas für Staub.

**Der Bot muss `deposit()` aufrufen, nicht `transfer()`.** Ein simpler ERC20-Transfer an
die Vault-Adresse landet zu 100 % im Tresor und **der Lohntopf bekommt nie etwas** — das
Lohn-Feature wäre damit still tot. `deposit()` wendet den 20/80-Split korrekt an. Beides
ist als Test festgehalten („shows why a plain transfer is the wrong way to forward").
`deposit()` hat keinen Cooldown und zahlt keine Belohnung, kann also beliebig oft laufen,
und rührt das tägliche Raid-Fenster nicht an.

**Der Preis dieses Wegs, damit du ihn kennst:** Der Bot braucht den Key von W, und W darf
`transferCreatorFeeRecipient` aufrufen. Wer den Server kompromittiert, kann also nicht nur
die gerade aufgelaufenen Fees mitnehmen, sondern den Fee-Empfänger dauerhaft umbiegen und
damit alle künftigen Einnahmen. Das ist der teuerste Key im Aufbau — eigener, abgesicherter
Server, sonst nichts drauf.

Wenn Pons einen Contract als Empfänger akzeptiert, ist der direkte Weg strikt besser: keine
laufenden Kosten, kein Key auf einem Server, und `raid()` kann von jedem aufgerufen werden.

### Falls Pons keinen Contract als Fee-Empfänger akzeptiert

Dann muss die Tax zuerst in einer Wallet landen. Der naheliegende Weg — „die Dev-Wallet
schickt die Fees halt immer weiter" — ist technisch trivial, **kostet aber genau die
Eigenschaft, mit der wir werben**. Aus „Creator-Fees zeigen auf den Contract, nicht auf eine
Wallet" würde „vertrau uns, wir überweisen schon". Das ist bei einem Memecoin die erste
Frage, die gestellt wird.

Deshalb `sweep()`: Die Collector-Wallet erteilt dem Vault **einmalig** eine ERC20-Approval,
danach kann **jeder** `sweep()` aufrufen und die Beute hereinziehen. Gleiches Tagesfenster,
gleiche Rangordnung, gleicher Scout's Share wie beim Raid — nur die Quelle ist eine andere.

Was das ändert:

- Die Collector-Adresse ist **immutable**, im Contract festgeschrieben, nicht änderbar.
- Der Collector muss nie online sein und kann das Ziel nicht wählen.
- `raid()` und `sweep()` teilen sich denselben Cooldown, keiner umgeht den anderen.
- Die einzige verbleibende Diskretion ist, die Approval zu **widerrufen** — und das ist ein
  öffentliches On-Chain-Ereignis. `sweepable()` fällt dann sichtbar auf 0.

Aus „vertrau der Sorgfalt des Devs" wird damit „beobachte eine einzige, öffentliche
Berechtigung". Nicht so gut wie der direkte Weg, aber der beste verfügbare Ersatz.

**Setz `collector` auf `address(0)`, wenn Pons direkt an den Contract zahlt** — dann ist
`sweep()` komplett deaktiviert und der Angriffspfad existiert gar nicht erst.

### Zwei Schwellen, die nichts miteinander zu tun haben

| | Mindestbestand? | Warum |
|---|---|---|
| **Beute abholen** (`splitLoot`) | **keiner** | Der Anteil am Tresor ist Eigentum. Wer 0,0001 % hält, holt 0,0001 % ab. |
| **Lohn + Raid** (`muster`) | `musterMinimum` | Hier braucht es eine Hürde, sonst farmt jemand Lohn und Scout's Share mit Wallet-Schwärmen. |

Die einzige Untergrenze beim Claim ist arithmetisch: Rundet der Anteil auf 0 Wei ab,
revertet der Call — und behält deine Tokens, statt sie für nichts zu schlucken. Praktisch
liegt diese Grenze bei etwa einem Billionstel TUCK, also weit unter allem, was jemand hält.
Die reale Untergrenze ist Gas: Lohnt sich der Claim nicht gegenüber der Transaktionsgebühr,
wartet man eben, bis der Tresor voller ist.

`musterMinimum` ist ein Konstruktor-Argument, also eine Launch-Entscheidung. Vorschlag:
**119.000 TUCK** (0,0119 % der Supply). Der Sybil-Schutz kommt ohnehin hauptsächlich vom
globalen Cooldown — pro Tag wird genau ein Scout bezahlt — und eine niedrige Hürde macht die
Rolle für normale Holder erreichbar statt zur Whale-Bank. Die 119 ist der Rest der 1190:
Da Pons die Supply fixiert, lebt die Jahreszahl jetzt in der Muster-Schwelle weiter.

### Der Raid ist kein Rennen, sondern ein Rang

Wäre `raid()` frei für jeden, würde derselbe MEV-Bot ihn jeden Tag gewinnen und dauerhaft
0,5 % aller Einnahmen abgreifen. Deshalb öffnet das Tagesfenster nach Dienstalter:

| Fenster | Wer darf | Scout's Share |
|---|---|---|
| Stunde 0–8 | Veteranen (30+ Tage gemustert) | 0,50 % |
| Stunde 8–16 | Merry Men (7+ Tage) | 0,25 % |
| Stunde 16–24 | jeder | 0,10 % |

Die letzte Stufe verhindert, dass die Fees bei Pons stranden, wenn die Rolle mal leer ist.

**Warum kein Zufall / keine Wahrscheinlichkeit:** Eine Lotterie „dein Claim geht mit
Wahrscheinlichkeit p durch" ist on-chain keine Lotterie. Ein Bot simuliert den Call, sieht
ob er gewinnt, und zahlt nur dann Gas. Jede On-Chain-Entropie ist entweder vorhersagbar
oder vom Block-Builder manipulierbar. **Dienstzeit ist das Einzige, was ein Bot nicht
fälschen kann** — deshalb Rang statt Würfel.

**Warum 10 Wallets nichts bringen:** Der Cooldown ist global — pro Tag wird genau *ein*
Scout bezahlt, egal wie viele es versuchen. Und jede Wallet muss das Muster-Minimum
**einzeln** halten und ihre Zeit **einzeln** absitzen. Wer einen Stack auf zehn Wallets
aufteilt, hat zehn Strangers statt einen Veteranen. Verkauft man auch nur ein Wei unter
den gemusterten Bestand, ist der Rang sofort weg und die Uhr startet bei null.

## Projektstruktur

```
contracts/TuckVault.sol      — Vault: muster/raid/splitLoot, kein Owner
contracts/IPons.sol          — Pons-Schnittstelle (VOR MAINNET VERIFIZIEREN)
contracts/test/Mocks.sol     — Mock-Pons, Mock-ERC20, lügender Pons, Reentrancy-Angreifer
test/TuckVault.test.js       — 23 Tests, alle grün
site/index.html              — Landing Page (interaktiv, keine Abhängigkeiten)
site/app.html + app.js       — Vault-Dashboard + Claim-Interface (Wallet-Anbindung)
site/art/                    — Grafiken, fürs Web optimiert (Originale in art/originals/)
scripts/serve.js             — statischer Server: `node scripts/serve.js` → localhost:4173
scripts/new-wallet.js        — Wallets lokal erzeugen (selbst im eigenen Terminal starten)
scripts/forwarder.js         — Bot: Fees von Pons holen und per deposit() in den Vault
scripts/build-standalone.js  — Einzeldatei-Version der Seite mit eingebetteten Bildern
ART.md                       — Bild-Prompts + was wo eingebaut ist
```

## Tests

```bash
npm install
npx hardhat test
```

36 Tests, alle grün. Abgedeckt: Rang-Auf/Abstieg, Verkauf zerstört Standing, Sybil-Angriff
mit 10 Wallets, alle drei Raid-Fenster, Share-Staffelung, globaler Cooldown, ein Launchpad
das den Haul überstellt, die Dreiteilung jedes Hauls, Lohn ohne Burn, Lohn nach Gewicht
statt nach Kopfzahl, kein rückwirkender Lohn für Spätankömmlinge, Deserteur-Verfall in den
Tresor, `discharge` nur für tatsächliche Deserteure, dass `splitLoot` niemals in den
Lohntopf greift, pro-rata Mathematik, Sheriff's Cut vor/nach 2066, dass der Cut den
Verbleibenden zugutekommt, Claim für 0,0001-%-Holder, leerer Tresor frisst keine Tokens,
Reentrancy, und dass der Vault keinerlei Owner-/Rescue-Funktion exponiert.

Die Tests laufen über `loadFixture`-Snapshots. Das ist kein Detail: Vorher teilten sie sich
die Blockzeit, wodurch der 2066-Test die Uhr für alle nachfolgenden vorgestellt und drei
Tests still etwas anderes geprüft haben, als draufstand.

## Launch-Runbook

### Vorher zu klären (blockiert den Launch)

1. **`IPons.sol` gegen den echten Pons-Contract prüfen.** Funktionsnamen und Signaturen
   sind aus der Doku abgeleitet, **nicht verifiziert**. Falscher Selector → `raid()`
   revertet. Kein Sicherheitsrisiko (Holder-Claims hängen nicht daran), aber die
   Automatik wäre tot.
2. **Kann der Fee-Recipient ein Contract sein?** Die Doku begründet das Pull-Modell damit,
   dass ein blockierender Empfänger sonst alle Auszahlungen aufhält — das deutet auf EOAs
   hin. Falls Pons Contracts ablehnt: Fees auf eine EOA claimen und die Aktien-Token von
   Hand in den Vault schicken. Der Vault bewertet seinen Bestand über
   `loot.balanceOf(this)`, also zählt beides identisch.
3. **`maxCreatorTaxBps()` auslesen** — sind 2 % überhaupt erlaubt?
4. **Adresse des Aktien-Tokens** verifizieren (nur aus offizieller Quelle).

### Die Creator-Wallet

Pons verlangt beim Launch eine Empfängeradresse — eine normale Wallet, kein Contract, denn
den Vault gibt es zu dem Zeitpunkt noch gar nicht. **Nenn sie W.** Sie ist unvermeidbar,
aber nur eine Durchgangsstation.

Nimm **eine einzige Wallet** für alles: Pons-Launch, Vault-Deploy, Fee-Empfänger bis zum
Umbiegen, und als `collector` für den Fallback. Mehrere Adressen bringen hier nichts —
der Vault hat ohnehin keinen Owner, die Deployer-Adresse behält also keinerlei Macht.
Hardware-Wallet, weil W dauerhaft als Creator im Explorer steht und den Fee-Empfänger
umstellen darf.

**Reihenfolge ist zwingend** — der Vault braucht die Token-Adresse, die es erst nach dem
Launch gibt:

### Ablauf

1. **Wallet W** anlegen (`node scripts/new-wallet.js` im eigenen Terminal, oder Rabby)
   und mit Gas füllen.
2. **Auf Pons launchen** mit W: Name „Friar Tuck", Ticker TUCK, Quote-Asset = der
   Aktien-Token, Creator-Tax 2 %. Bilder/Links aus `ART.md`.
   → Ab hier laufen die Fees auf W auf.
3. **Vault deployen** mit W — Konstruktor: `(tuck, loot, pons, collector, musterMinimum)`.
   - `tuck` = die Token-Adresse aus Schritt 2.
   - `collector` = **W**. Nicht `address(0)`: Ob Pons einen Contract als Empfänger
     akzeptiert, weißt du erst in Schritt 4, und der Vault ist danach unveränderlich.
     W als collector kostet nichts und hält den Fallback offen.
   - `musterMinimum`: 119.000 TUCK = 0,0119 % der Supply.
4. **Fee-Recipient auf den Vault umbiegen**: `transferCreatorFeeRecipient(token, vault)`.
   - **Klappt es** → Pons zahlt ab sofort direkt in den Tresor. Fertig, der beste Fall.
     W erteilt dann nie eine Approval, `sweep()` bleibt tot, `sweepable()` steht auf 0.
   - **Klappt es nicht** (Pons will nur EOAs) → W bleibt Empfänger und gibt dem Vault
     **einmalig** eine unbefristete Approval auf den Aktien-Token. Danach kann jeder
     `sweep()` callen. Erklärung dazu weiter oben.
5. **Die bereits aufgelaufenen Fees nachreichen.** `transferCreatorFeeRecipient` verschiebt
   laut Doku nur *künftige* Einnahmen — was zwischen Schritt 2 und 4 aufgelaufen ist, hängt
   noch an W. Von W claimen und die Aktien-Token **per normalem Transfer an die
   Vault-Adresse** schicken. Das zählt eins zu eins als Tresor-Bestand (getestet:
   „counts hand-delivered loot exactly like a raid").
6. **Erster Raid**, sobald etwas aufgelaufen ist. Der Screenshot davon ist der Launch-Post.
6. **Adressen eintragen** — an genau zwei Stellen:
   - `site/app.js`, `CONFIG` ganz oben: `vault`, `tuck`, `loot`, `chainId`, `lootSymbol`
     **und `rpc`**. Sobald `vault` und `rpc` gesetzt sind, verlässt das Dashboard den
     Preview-Modus und liest echten Chain-State. Sonst ändert sich nichts.
     `rpc` ist wichtig: Ohne öffentlichen RPC-Endpunkt kann die Seite nur über eine
     verbundene Wallet lesen, und dann ist die Nachschlage-Funktion praktisch tot.
   - `site/index.html`, Abschnitt `.addr`: die Adressen für die Anzeige.
7. **Landing Page + App hosten**, DexScreener/CoinGecko einreichen.

### Wo Holder claimen

`site/app.html` — Dashboard und Claim-Interface in einem.

**Nachschlagen geht ohne Wallet.** Beliebige Adresse ins Feld, Enter — Rang, Dienstzeit,
abholbarer Lohn und Tresor-Anteil erscheinen, ohne dass irgendetwas verbunden oder
freigegeben wird (gelesen wird über `CONFIG.rpc`). Die Adresse landet als `?a=0x…` in der URL,
ist also teilbar, und wird lokal gemerkt. Die vier Aktions-Buttons bleiben dabei gesperrt und
wirken **immer nur auf die verbundene Wallet**, nie auf eine nachgeschlagene Adresse.

Zum Handeln dann Wallet verbinden:

| Aktion | was sie tut | Burn? |
|---|---|---|
| **Claim wages** | zahlt den verdienten Aktien-Lohn aus | nein |
| **Muster** | auf die Rolle setzen, Uhr startet | nein |
| **Raid** | Fees von Pons holen, Scout's Share behalten | nein |
| **Split** | TUCK für immer sperren, Tresor-Anteil kassieren | ja, endgültig |

Die Seite spricht direkt mit `window.ethereum` (Rabby/MetaMask), ohne Bibliothek — die
Funktions-Selektoren sind aus dem Contract generiert (`ethers.id(sig).slice(0,10)`) und in
`app.js` fest hinterlegt. **Wenn du die Contracts änderst, ändern sich die Selektoren** und
müssen dort nachgezogen werden.

Ohne diese Seite müssten Holder die Funktionen über den Block-Explorer aufrufen. Das
funktioniert zwar, aber bei einem Memecoin verlierst du damit die allermeisten.

### Wallets

Zwei Wege, beide ohne dass ein Key durch eine Agent-Session läuft:

```bash
node scripts/new-wallet.js 2
```

Das erzeugt die Wallets lokal und offline — **in deinem eigenen Terminal ausführen**, nicht
über Claude, sonst steht die Ausgabe im Transkript. Abschreiben, Fenster schließen.

Oder in Rabby/MetaMask anlegen, Seed auf Papier. Für den Deployer ist eine Hardware-Wallet
die richtige Wahl: Diese Adresse darf den Fee-Recipient umstellen, kann die 2 % also vom
Tresor weg auf eine beliebige Wallet umbiegen. Wer den Key hat, kann dem Projekt die
Einnahmen abdrehen — unabhängig davon, wie wenig auf der Wallet selbst liegt.

| Wallet | Wofür | Empfehlung |
|---|---|---|
| **W** (eine reicht) | Pons-Launch, Vault-Deploy, Fee-Empfänger bis Schritt 4, `collector` | Hardware-Wallet. Steht für immer als Creator im Explorer. |
| **Dev-Buy** (optional) | früher Kauf auf der Curve | Dieselbe Wallet W. **Nicht** verstecken, nicht splitten. |

W verdient **nichts** an den Fees — nach Schritt 4 fließt alles in den Tresor. Wer eine
offengelegte Creator-Beteiligung will, braucht einen Splitter-Contract mit festem,
immutablem Prozentsatz; eine stille Entnahme über eine Admin-Funktion gibt es hier nicht
und soll es nicht geben (ein Test erzwingt das aktiv).

Zum Dev-Buy: Ein sichtbarer Kauf, der nachweislich in den Vault wandert, ist ein
Vertrauenssignal. Derselbe Kauf über fünf frische Wallets verteilt ist genau das Muster,
das Bubble-Maps als Sybil markieren — und dann ist der Launch tot. Einer, offen, in den
Tresor.

## Offene Risiken

- **Contracts sind ungeprüft.** 23 Tests sind kein Audit. Vor echtem Geld: Review + Fuzzing.
- **Pons-Integration unverifiziert** (siehe oben).
- **Regulatorik**: Der Vault hält tokenisierte Wertpapiere und gibt sie heraus. Je nach
  Jurisdiktion heikel; die Stock Tokens haben eigene Geo-Restrictions. Keine Rechtsberatung.
- **Marke**: Robin-Hood-Folklore ja, Robinhood-Firmen-CI/Logo nein.
- **Memecoin-Realität**: Die allermeisten sterben in Tagen. Der Tresor gibt einen Grund zu
  bleiben, keine Garantie.
