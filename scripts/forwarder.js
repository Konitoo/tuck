/**
 * $TUCK Forwarder — holt die Creator-Fees von Pons ab und schiebt sie in den Vault.
 *
 *   node scripts/forwarder.js
 *
 * Konfiguration über Umgebungsvariablen (.env wird NICHT gelesen — setz sie im
 * Terminal oder im Dienst, damit der Key nirgends in einer Datei liegt):
 *
 *   RPC_URL       Pflicht. JSON-RPC der Robinhood Chain.
 *   PRIVATE_KEY   Pflicht. Key der Creator-Wallet W. Siehe Warnung unten.
 *   VAULT         Pflicht. TuckVault-Adresse.
 *   TOKEN         Pflicht. TUCK-Adresse (für den Pons-Claim).
 *   LOOT          Pflicht. Aktien-Token, in dem die Fees ankommen.
 *   PONS          Optional. Pons-Adresse. Ohne sie wird nur weitergeleitet,
 *                 nicht geclaimt (z.B. wenn der Fee-Recipient schon der Vault ist).
 *   INTERVAL_MS   Default 60000. Prüfintervall.
 *   MIN_FORWARD   Default 0.01. Untergrenze in ganzen Loot-Token; darunter wird
 *                 nichts gemacht, damit Gas nicht für Staub verbrannt wird.
 *
 * ── Warnung, bevor du das auf einen Server legst ──────────────────────────
 * Dieses Skript braucht den Key der Wallet, die bei Pons als Creator eingetragen
 * ist. Diese Wallet darf `transferCreatorFeeRecipient` aufrufen. Wer den Key
 * hat, kann also nicht nur die gerade aufgelaufenen Fees abgreifen, sondern
 * **den Fee-Empfänger dauerhaft umbiegen** und damit alle künftigen Einnahmen
 * des Projekts. Das ist der teuerste Key im ganzen Aufbau.
 *
 * Wenn Pons einen Contract als Fee-Empfänger akzeptiert, zeig lieber direkt auf
 * den Vault — dann brauchst du dieses Skript gar nicht, und `raid()` kann von
 * jedem ohne Key aufgerufen werden.
 * ──────────────────────────────────────────────────────────────────────────
 */

const { ethers } = require("ethers");

const need = (k) => {
  const v = process.env[k];
  if (!v) {
    console.error(`Fehlt: ${k}`);
    process.exit(1);
  }
  return v;
};

const RPC_URL = need("RPC_URL");
const PRIVATE_KEY = need("PRIVATE_KEY");
const VAULT = need("VAULT");
const TOKEN = need("TOKEN");
const LOOT = need("LOOT");
const PONS = process.env.PONS || null;
const INTERVAL_MS = parseInt(process.env.INTERVAL_MS || "60000", 10);
const MIN_FORWARD = process.env.MIN_FORWARD || "0.01";

const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
];
const VAULT_ABI = [
  "function deposit(uint256) returns (uint256)",
  "function strongbox() view returns (uint256)",
  "function wagePool() view returns (uint256)",
];
const PONS_ABI = [
  "function claimCreatorFees(address) returns (uint256)",
  "function claimableCreatorFees(address,address) view returns (uint256)",
];

const provider = new ethers.JsonRpcProvider(RPC_URL);
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
const loot = new ethers.Contract(LOOT, ERC20_ABI, wallet);
const vault = new ethers.Contract(VAULT, VAULT_ABI, wallet);
const pons = PONS ? new ethers.Contract(PONS, PONS_ABI, wallet) : null;

let decimals = 18;
let symbol = "LOOT";
let minWei = 0n;
let running = false;

const ts = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const log = (...a) => console.log(ts(), ...a);
const fmt = (wei) => ethers.formatUnits(wei, decimals);

/** Einmal claimen (falls Pons konfiguriert) und alles Vorhandene weiterleiten. */
async function tick() {
  if (running) return; // vorheriger Durchlauf hängt noch — überspringen
  running = true;
  try {
    // 1. Bei Pons abholen, falls dort etwas liegt.
    if (pons) {
      let claimable = 0n;
      try {
        claimable = await pons.claimableCreatorFees(TOKEN, wallet.address);
      } catch (e) {
        log("claimableCreatorFees nicht lesbar — Signatur gegen den echten Contract prüfen");
      }
      if (claimable >= minWei) {
        const tx = await pons.claimCreatorFees(TOKEN);
        await tx.wait();
        log(`claim  ${fmt(claimable)} ${symbol}  ${tx.hash}`);
      }
    }

    // 2. Alles was in der Wallet liegt in den Vault schieben.
    const bal = await loot.balanceOf(wallet.address);
    if (bal < minWei) {
      running = false;
      return;
    }

    const allowed = await loot.allowance(wallet.address, VAULT);
    if (allowed < bal) {
      const tx = await loot.approve(VAULT, ethers.MaxUint256);
      await tx.wait();
      log(`approve unbegrenzt  ${tx.hash}`);
    }

    const tx = await vault.deposit(bal);
    await tx.wait();
    const box = await vault.strongbox();
    const wages = await vault.wagePool();
    log(
      `deposit ${fmt(bal)} ${symbol}  ${tx.hash}  ` +
        `→ Tresor ${fmt(box)}, Lohn ${fmt(wages)}`
    );
  } catch (e) {
    log("FEHLER:", e.shortMessage || e.message || String(e));
  } finally {
    running = false;
  }
}

(async function main() {
  const net = await provider.getNetwork();
  decimals = Number(await loot.decimals());
  symbol = await loot.symbol();
  minWei = ethers.parseUnits(MIN_FORWARD, decimals);

  log(`Forwarder gestartet auf Chain ${net.chainId}`);
  log(`  Wallet    ${wallet.address}`);
  log(`  Vault     ${VAULT}`);
  log(`  Loot      ${symbol} (${decimals} Dezimalstellen)`);
  log(`  Pons      ${PONS || "aus — es wird nur weitergeleitet, nicht geclaimt"}`);
  log(`  Intervall ${INTERVAL_MS / 1000}s, Untergrenze ${MIN_FORWARD} ${symbol}`);
  log("");
  log("Hinweis: deposit() teilt automatisch 20 % Lohn / 80 % Tresor.");
  log("Ein blosser transfer() an den Vault wuerde 100 % in den Tresor legen");
  log("und die Loehne fuer immer leer lassen — deshalb geht es ueber deposit().");
  log("");

  await tick();
  setInterval(tick, INTERVAL_MS);
})();
