/**
 * Erzeugt eine frische EVM-Wallet — lokal, offline, ohne Netzwerkzugriff.
 *
 *   node scripts/new-wallet.js            eine Wallet
 *   node scripts/new-wallet.js 3          drei Wallets
 *
 * WICHTIG: Führe das in DEINEM eigenen Terminal-Fenster aus, nicht über Claude.
 * Was hier ausgegeben wird, soll nur auf deinem Bildschirm landen und nirgends
 * sonst — nicht in einem Chat-Transkript, nicht in einem Log, nicht in einer
 * Datei. Das Skript schreibt deshalb bewusst nichts auf die Platte.
 *
 * Schreib dir Mnemonic und Private Key mit der Hand auf Papier ab. Danach
 * Terminal-Fenster schließen (Verlauf weg).
 *
 * Für die Deployer-Wallet ist eine Hardware-Wallet die bessere Wahl als das
 * hier — die Adresse steht für immer im Explorer und darf den Fee-Recipient
 * umstellen. Dieses Skript ist für Neben-Wallets gedacht.
 */

const { ethers } = require("ethers");

const count = Math.max(1, Math.min(20, parseInt(process.argv[2] || "1", 10) || 1));

console.log("");
console.log("  ┌─────────────────────────────────────────────────────────────┐");
console.log("  │  Abschreiben, dann Fenster schliessen. Nichts kopieren,     │");
console.log("  │  nichts einfuegen, nichts speichern.                        │");
console.log("  └─────────────────────────────────────────────────────────────┘");

for (let i = 0; i < count; i++) {
  const w = ethers.Wallet.createRandom();
  console.log("");
  console.log(`  Wallet ${i + 1}`);
  console.log(`  Adresse      ${w.address}`);
  console.log(`  Mnemonic     ${w.mnemonic.phrase}`);
  console.log(`  Private Key  ${w.privateKey}`);
}

console.log("");
console.log("  Nur die Adressen sind unbedenklich weiterzugeben. Alles andere nicht.");
console.log("");
